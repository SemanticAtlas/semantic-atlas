/**
 * Semantic index of the vault: model download (after the user agreed), embedding worker,
 * incremental indexing by content hash, in-memory search indexes, related notes and search.
 *
 * Nothing heavy happens at start-up: the service starts after the layout is ready, and only
 * if the index is turned on. Vectors are stored in IndexedDB, local to the device.
 */
import { Platform, normalizePath, TFile, getAllTags, parseFrontMatterAliases, requestUrl, type App } from 'obsidian';
import {
	DEFAULT_MODEL,
	EmbeddingClient,
	INDEX_FORMAT_VERSION,
	MODELS,
	TextIndex,
	VectorIndex,
	cleanMarkdown,
	deleteAllData,
	downloadAsset,
	openIndexStore,
	openModelStore,
	reciprocalRankFusion,
	sha256Hex,
	type ChunkRecord,
	type EmbeddedNote,
	type IndexStore,
	type ModelAsset,
	type ModelSpec,
	type ModelStore,
	type SessionConfig,
	type NoteInput,
	type NoteRecord,
	type RangeTransport,
	type WorkerLike,
} from '@semanticatlas/core';
import embedWasm from '@semanticatlas/engine/embed.wasm';
import embedWorkerCode from 'virtual:embed-worker';
import embedMtWasm from 'virtual:embed-mt-wasm';
import { gunzipBase64 } from './threads';
import { performanceDefaults } from '../settings/performance';
import { toNoteInput } from '../adapter/note-input';
import type { Logger } from '../log';
import { readSnapshot, writeSnapshotV2 } from './snapshot-io';
import { LanguageCentring, detectLanguage, type Lang } from '@semanticatlas/core';
import type { IndexSettings } from '../settings/schema';
import { isExcluded, planWork, settingsHash } from './plan';
import { discoverIndexVariants, openCompatibleIndex, readIndexVariants } from './index-variants';
import { passageResults } from './passage-results';
import { bestPassage, closestPassages } from './passage-matching';
import { CHUNK_SEPARATOR, rankHybrid } from './hybrid-ranking';
import { IndexRate } from './rate';
import { IndexHistory, type IndexRun } from './history';
import { CLIPSTRAL_ID, CLIPSTRAL_SPEC, type IndexModelSpec } from './clipstral-model';
import type { DesktopProvider } from './desktop-provider';
import type { NoteHit, Passage } from './query-types';
import { ANALYSIS_FILE, analysisFingerprint } from '../analysis/share';
import { deleteAnalysisCache } from '../analysis/cache';
import { isSnapshotFile, progressSnapshotDue, reloadsSnapshot, snapshotInfo, type SnapshotInfo, type SnapshotStatus } from './snapshot-watch';

/** Time to wait after the last change of a shared snapshot's files before reading it. */
const SNAPSHOT_SETTLE_MS = 3000;
export type { NoteHit, Passage } from './query-types';

export type IndexPhase = 'off' | 'no-model' | 'downloading' | 'loading' | 'scanning' | 'indexing' | 'ready' | 'paused' | 'error' | 'snapshot';

export interface IndexState {
	phase: IndexPhase;
	/** Notes already up to date or processed / notes in the current pass. */
	done: number;
	total: number;
	/** Bytes downloaded / to download. */
	bytesDone: number;
	bytesTotal: number;
	message: string;
	indexedNotes: number;
	/** Successfully stored notes per second of active batch work, or null until measurable. */
	ratePerSecond: number | null;
	/** Results received from the worker in the current batch, not yet committed. */
	batch?: { processed: number; total: number } | null;
	/** Indicative remaining active time, or null until enough work has been measured. */
	etaSeconds?: number | null;
}

const VAULT_KEY = 'semantic-atlas-vault-key';
const CLIPSTRAL_KEY = 'semantic-atlas-clipstral';
const HISTORY_KEY = 'semantic-atlas-index-history';
const VARIANTS_KEY = 'semantic-atlas-index-variants';
const BATCH = 4;

/** Obsidian's requestUrl with an HTTP Range header (requestUrl follows redirects). */
const requestUrlTransport: RangeTransport = async (url, range) => {
	const res = await requestUrl({ url, headers: { Range: `bytes=${range.start}-${range.end}` }, throw: false });
	if (res.status !== 200 && res.status !== 206) throw new Error(`HTTP ${res.status} for ${url}`);
	return { status: res.status, bytes: res.arrayBuffer };
};

export class IndexingService {
	private state: IndexState = { phase: 'off', done: 0, total: 0, bytesDone: 0, bytesTotal: 0, message: '', indexedNotes: 0, ratePerSecond: null };
	private readonly rate = new IndexRate();
	private history: IndexHistory | null = null;
	private readonly listeners = new Set<(s: IndexState) => void>();
	private models: ModelStore | null = null;
	private store: IndexStore | null = null;
	private client: EmbeddingClient | null = null;
	private worker: WorkerLike | null = null;
	private desktopProvider: DesktopProvider | null = null;
	private workerUrl: string | null = null;
	/** Threads embedding now (the worker's own included), once the model is loaded. */
	threads = 1;
	/** The model in use: the one chosen in the settings (the default one on phones for a desktop-only model). */
	private spec: IndexModelSpec = MODELS[DEFAULT_MODEL];
	/** Centred vectors (per-language centring, decision D14), rebuilt from the raw ones when needed. */
	private noteIndex = new VectorIndex(this.spec.dims);
	private chunkIndex = new VectorIndex(this.spec.dims);
	private centredChunks = new Map<string, Float32Array[]>();
	private centredVersion = -1;
	private centredDirty = true;
	/** Raw note vectors, as stored. */
	private readonly raw = new Map<string, Float32Array>();
	/** Content hash of each note in memory (fingerprint of an analysis). */
	private readonly contentHashes = new Map<string, string>();
	/** Manifest of the snapshot last read (read again only when it changes). */
	private loadedManifest: string | null = null;
	/** Called when the shared analysis file changes while a snapshot is in use. */
	onSharedAnalysis: (() => void) | null = null;
	private centring = new LanguageCentring(this.spec.dims);
	/** Language of each note read (guessed from its common words). */
	private readonly langs = new Map<string, Lang | null>();
	private textIndex = new TextIndex();
	private readonly chunks = new Map<string, ChunkRecord[]>();
	private readonly pending = new Set<string>();
	/** Increases whenever a note vector is added or removed (the analysis is redone when it changed). */
	private revisionCount = 0;
	private running = false;
	private paused = false;
	private stopped = false;
	private generation = 0;
	private download: AbortController | null = null;
	private readOnly = false;
	private shareTimer: number | null = null;
	/** Last reading of a snapshot shared by another device. */
	private snapshotInfo: SnapshotStatus = { loaded: false, notes: 0, createdAt: null, error: null };
	private snapshotTimer: number | null = null;
	/** When the snapshot was last written, and whether a writing runs. */
	private snapshotWrittenAt: number | null = null;
	private snapshotWriting = false;
	private drainStartedAt = 0;
	private performanceRestartPending = false;
	private configurationRestartPending = false;
	private runSettings: IndexSettings | null = null;
	private performanceRestartTimer: number | null = null;

	constructor(
		private readonly app: App,
		private readonly settings: () => IndexSettings,
		private readonly log: Logger,
	) {}

	get model(): IndexModelSpec {
		return this.spec;
	}

	getState(): IndexState {
		return { ...this.state };
	}

	indexHistory(): IndexRun[] { return this.getHistory().list(); }

	private getHistory(): IndexHistory {
		if (!this.history) {
			let stored: unknown;
			try { stored = this.app.loadLocalStorage(HISTORY_KEY); } catch { stored = null; }
			this.history = new IndexHistory(stored, (runs) => {
				try { this.app.saveLocalStorage(HISTORY_KEY, runs); }
				catch (error) { this.log.warn('could not save indexing statistics', error); }
			});
		}
		return this.history;
	}

	onChange(listener: (s: IndexState) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private set(patch: Partial<IndexState>): void {
		this.state = { ...this.state, ...patch, indexedNotes: this.raw.size };
		for (const l of this.listeners) l(this.getState());
		if (this.state.phase === 'ready') this.schedulePerformanceRestart();
		if (this.configurationRestartPending && !this.running && ['off', 'no-model', 'snapshot', 'error', 'ready'].includes(this.state.phase)) {
			queueMicrotask(() => {
				if (!this.configurationRestartPending || this.running || this.stopped) return;
				this.configurationRestartPending = false;
				void this.start();
			});
		}
	}

	/** Apply a changed thread preset after the current pass, without interrupting an active batch. */
	restartForPerformance(): void {
		if (this.spec.id === CLIPSTRAL_ID) return;
		if (!this.allowedHere() || !['loading', 'scanning', 'indexing', 'paused', 'ready'].includes(this.state.phase)) return;
		this.performanceRestartPending = true;
		if (this.state.phase === 'ready') this.schedulePerformanceRestart();
	}

	private schedulePerformanceRestart(): void {
		if (!this.performanceRestartPending || this.performanceRestartTimer !== null) return;
		this.performanceRestartTimer = window.setTimeout(() => {
			this.performanceRestartTimer = null;
			if (!this.performanceRestartPending || !this.allowedHere() || this.state.phase !== 'ready') return;
			this.performanceRestartPending = false;
			void this.start();
		}, 0);
	}

	/** Apply a synced indexing configuration after the current batch finishes. */
	restartForConfiguration(): void {
		if (this.running || this.state.phase === 'loading' || this.state.phase === 'scanning') {
			this.configurationRestartPending = true;
			this.set({ etaSeconds: null });
			return;
		}
		void this.start();
	}

	private activeSettings(): IndexSettings { return this.runSettings ?? this.settings(); }

	/** True when this device should index (desktop, or mobile when allowed). */
	allowedHere(): boolean {
		const s = this.settings();
		return s.enabled && (!Platform.isMobile || s.onMobile);
	}

	isReady(): boolean {
		if (this.readOnly) return this.state.phase === 'snapshot';
		return this.client !== null && (this.state.phase === 'ready' || this.state.phase === 'indexing' || this.state.phase === 'paused');
	}

	/** Reading a snapshot written by another device: no model here, no indexing. */
	isReadOnly(): boolean {
		return this.readOnly;
	}

	private vaultKey(): string {
		const known = this.app.loadLocalStorage(VAULT_KEY) as unknown;
		if (typeof known === 'string' && known) return known;
		const key = crypto.randomUUID();
		this.app.saveLocalStorage(VAULT_KEY, key);
		return key;
	}

	// ---- life cycle -------------------------------------------------------------------------

	/** The model chosen in the settings, usable on this device. */
	private chosenSpec(): IndexModelSpec {
		const chosen = this.settings().model === CLIPSTRAL_ID ? CLIPSTRAL_SPEC : (MODELS as Record<string, ModelSpec>)[this.settings().model] ?? MODELS[DEFAULT_MODEL];
		return Platform.isMobile && chosen.desktopOnly ? MODELS[DEFAULT_MODEL] : chosen;
	}

	provider(): DesktopProvider | null {
		return this.desktopProvider;
	}

	registerProvider(provider: DesktopProvider): boolean {
		if (provider.id !== CLIPSTRAL_ID || (this.desktopProvider && this.desktopProvider !== provider)) return false;
		this.desktopProvider = provider;
		return true;
	}

	async withdrawProvider(provider: DesktopProvider): Promise<void> {
		if (this.desktopProvider !== provider) return;
		this.desktopProvider = null;
		if (this.spec.id !== CLIPSTRAL_ID || this.readOnly) return;
		const stopping = this.stop();
		if (this.allowedHere() && this.chosenSpec().id === CLIPSTRAL_ID) this.set({ phase: 'no-model', message: '' });
		await stopping;
	}

	/**
	 * Follows a change of model in the settings: stops the index built with the previous one, so
	 * that `hasModel`, the download and `start` concern the model now chosen.
	 */
	async useChosenModel(): Promise<void> {
		const chosen = this.chosenSpec();
		if (chosen.id === this.spec.id) return;
		await this.stop();
		this.spec = chosen;
		this.noteIndex = new VectorIndex(chosen.dims);
		this.chunkIndex = new VectorIndex(chosen.dims);
		this.centring = new LanguageCentring(chosen.dims);
		this.set({ phase: 'no-model', message: '' });
	}

	/** Starts (or restarts) the index according to the settings. */
	async start(): Promise<void> {
		this.spec = this.chosenSpec();
		const stopping = this.stop();
		const generation = this.generation;
		await stopping;
		if (generation !== this.generation) return;
		this.stopped = false;
		const settings = this.settings();
		this.runSettings = { ...settings, excludeFolders: [...settings.excludeFolders], excludeTags: [...settings.excludeTags] };
		if (!this.allowedHere()) {
			const loaded = await this.loadSnapshot(generation);
			if (generation === this.generation && !loaded) this.set({ phase: 'off', message: '' });
			return;
		}
		try {
			if (this.spec.id !== CLIPSTRAL_ID) {
				const models = await openModelStore();
				if (generation !== this.generation) {
					models.close();
					return;
				}
				this.models = models;
			}
			if (generation !== this.generation) return;
			if (!(await this.hasModel())) {
				if (generation !== this.generation) return;
				const loaded = await this.loadSnapshot(generation);
				if (generation === this.generation && !loaded) this.set({ phase: 'no-model', message: '' });
				return;
			}
			if (generation !== this.generation) return;
			await this.loadModel(generation);
			if (generation !== this.generation) return;
			await this.loadIndex(generation);
			if (generation !== this.generation) return;
			void this.reindexAll();
		} catch (error) {
			if (generation !== this.generation) return;
			this.stopWorker();
			this.fail(error);
		}
	}

	async stop(): Promise<void> {
		if (this.snapshotTimer !== null) window.clearTimeout(this.snapshotTimer);
		this.snapshotTimer = null;
		this.history?.finish('interrupted');
		this.generation++;
		this.stopped = true;
		this.performanceRestartPending = false;
		this.configurationRestartPending = false;
		this.running = false;
		this.runSettings = null;
		if (this.performanceRestartTimer !== null) window.clearTimeout(this.performanceRestartTimer);
		this.performanceRestartTimer = null;
		this.readOnly = false;
		if (this.shareTimer !== null) window.clearTimeout(this.shareTimer);
		this.shareTimer = null;
		this.download?.abort();
		this.download = null;
		this.stopWorker();
		this.store?.close();
		this.store = null;
		this.models?.close();
		this.models = null;
		this.noteIndex = new VectorIndex(this.spec.dims);
		this.chunkIndex = new VectorIndex(this.spec.dims);
		this.raw.clear();
		this.contentHashes.clear();
		this.loadedManifest = null;
		this.langs.clear();
		this.centring = new LanguageCentring(this.spec.dims);
		this.centredChunks.clear();
		this.centredDirty = true;
		this.textIndex = new TextIndex();
		this.chunks.clear();
		this.pending.clear();
		// Let a running pass notice it has to stop.
		await Promise.resolve();
	}

	pause(): void {
		this.paused = true;
		if (this.state.phase === 'indexing') this.set({ phase: 'paused', etaSeconds: null });
	}

	resume(): void {
		this.paused = false;
		if (this.state.phase === 'paused') this.set({ phase: 'indexing' });
		void this.drain();
	}

	/** Deletes the index of this vault and, if asked, the downloaded model. */
	async clearAll(models: boolean): Promise<void> {
		await this.stop();
		const vaultKey = this.vaultKey();
		const variants = await discoverIndexVariants(indexedDB, vaultKey, this.app.loadLocalStorage(VARIANTS_KEY));
		for (const variant of variants) await deleteAllData(`${vaultKey}/${variant}`, indexedDB, { models: false });
		await deleteAllData(vaultKey, indexedDB, { models });
		await deleteAnalysisCache(vaultKey);
		this.app.saveLocalStorage(VARIANTS_KEY, []);
		try { this.app.saveLocalStorage(HISTORY_KEY, null); this.history = null; }
		catch (error) { this.log.warn('could not clear indexing statistics', error); }
		if (models) this.app.saveLocalStorage(CLIPSTRAL_KEY, null);
		this.set({ phase: 'off', done: 0, total: 0, message: '' });
	}

	private fail(error: unknown): void {
		this.history?.finish('error');
		const message = error instanceof Error ? error.message : String(error);
		this.log.error('semantic index', error);
		this.set({ phase: 'error', message });
	}

	// ---- model ------------------------------------------------------------------------------

	private assets(): ModelAsset[] {
		return [this.spec.assets.weights, this.spec.assets.tokenizer, this.spec.assets.config];
	}

	async hasModel(): Promise<boolean> {
		if (this.spec.id === CLIPSTRAL_ID) return this.desktopProvider?.configured() ?? false;
		const store = this.models ?? (this.models = await openModelStore());
		const have = new Set((await store.listFiles()).map((f) => f.sha256));
		return this.assets().every((a) => have.has(a.sha256));
	}

	/** Downloads the model files; call it only after the user agreed. */
	async downloadModel(): Promise<void> {
		this.download?.abort();
		const controller = new AbortController();
		this.download = controller;
		try {
			const store = this.models ?? (this.models = await openModelStore());
			const total = this.spec.totalBytes;
			let before = 0;
			this.set({ phase: 'downloading', bytesDone: 0, bytesTotal: total, message: '' });
			for (const asset of this.assets()) {
				if (!(await store.getFile(asset.sha256))) {
					const bytes = await downloadAsset(asset, requestUrlTransport, {
						store,
						signal: controller.signal,
						onProgress: (done) => {
							this.set({ bytesDone: before + done });
						},
					});
					await store.putFile(asset.sha256, asset.name, bytes);
				}
				before += asset.size;
				this.set({ bytesDone: before });
			}
		} catch (error) {
			if (controller.signal.aborted) {
				this.set({ phase: 'no-model', message: '' });
				return;
			}
			this.fail(error);
			return;
		} finally {
			if (this.download === controller) this.download = null;
		}
		await this.start();
	}

	cancelDownload(): void {
		this.download?.abort();
	}

	/** Stores model files chosen by the user (offline install); returns the names not recognised. */
	async importModelFiles(files: { name: string; bytes: Uint8Array }[]): Promise<string[]> {
		const store = this.models ?? (this.models = await openModelStore());
		const bySha = new Map(this.assets().map((a) => [a.sha256, a]));
		const unknown: string[] = [];
		for (const f of files) {
			const asset = bySha.get(await sha256Hex(f.bytes));
			if (asset) await store.putFile(asset.sha256, asset.name, f.bytes);
			else unknown.push(f.name);
		}
		if (await this.hasModel()) await this.start();
		return unknown;
	}

	private async loadModel(generation: number): Promise<void> {
		this.set({ phase: 'loading', message: '' });
		const s = this.activeSettings();
		const config = {
			prefix: this.spec.prefix,
			chunk: { maxTokens: s.maxChunkTokens, overlapTokens: s.overlapTokens, minTokens: s.minTokens, excludeKinds: s.includeCode ? (['query'] as const) : (['code', 'query'] as const) },
			titleWeight: s.titleWeight,
			...(this.spec.outputDims !== undefined ? { outputDims: this.spec.outputDims } : {}),
		};
		if (this.spec.id === CLIPSTRAL_ID) {
			const provider = this.desktopProvider;
			if (!provider?.configured()) throw new Error('The Clipstral desktop provider is unavailable or not configured');
			const worker = await provider.start();
			if (generation !== this.generation) {
				worker.terminate();
				return;
			}
			this.worker = worker;
			this.client = new EmbeddingClient(this.worker);
			const ready = await this.client.init({ ...config, embedWasm: new Uint8Array(), weights: new Uint8Array(), tokenizerJson: '' });
			this.threads = ready.threads + 1;
			return;
		}
		// Kernel threads on computers (embed-mt.wasm, same vectors); one thread otherwise, or if
		// they cannot start here.
		const threads = performanceDefaults(s.performance, s.threads, { mobile: Platform.isMobile, cores: navigator.hardwareConcurrency, sharedMemory: typeof SharedArrayBuffer !== 'undefined' }).threads;
		if (threads > 1) {
			try {
				await this.startWorker({ ...config, embedWasm: await gunzipBase64(embedMtWasm), threads: { helpers: threads - 1, workerType: 'classic' } }, generation);
				return;
			} catch (e) {
				if (generation !== this.generation) return;
				this.log.debug('Embedding threads unavailable, using one thread', e);
				this.stopWorker();
			}
		}
		await this.startWorker({ ...config, embedWasm: embedWasm.slice() }, generation);
	}

	/** Starts the embedding worker with the model's files read from the store (they are handed over). */
	private async startWorker(config: Omit<SessionConfig, 'weights' | 'tokenizerJson'>, generation: number): Promise<void> {
		const store = this.models!;
		const [weights, tokenizer] = await Promise.all([store.getFile(this.spec.assets.weights.sha256), store.getFile(this.spec.assets.tokenizer.sha256)]);
		if (generation !== this.generation) return;
		if (!weights || !tokenizer) throw new Error('Model files are missing');
		// The worker's URL stays valid while it runs: kernel threads start copies of it.
		this.workerUrl = URL.createObjectURL(new Blob([embedWorkerCode], { type: 'text/javascript' }));
		this.worker = new Worker(this.workerUrl);
		this.client = new EmbeddingClient(this.worker);
		const wasm = config.embedWasm as Uint8Array;
		const ready = await this.client.init({ ...config, weights, tokenizerJson: new TextDecoder().decode(tokenizer) }, [weights.buffer, wasm.buffer]);
		this.threads = ready.threads + 1;
	}

	private stopWorker(): void {
		this.client?.terminate();
		this.client = null;
		this.worker = null;
		if (this.workerUrl) URL.revokeObjectURL(this.workerUrl);
		this.workerUrl = null;
	}

	private async loadIndex(generation: number): Promise<void> {
		const hash = settingsHash(this.activeSettings(), this.spec.assets.weights.sha256);
		const store = await openCompatibleIndex(this.vaultKey(), {
			formatVersion: INDEX_FORMAT_VERSION, modelId: this.spec.id,
			modelSha256: this.spec.assets.weights.sha256, settingsHash: hash,
		}, openIndexStore, (variant) => {
			const variants = readIndexVariants(this.app.loadLocalStorage(VARIANTS_KEY));
			if (!variants.includes(variant)) this.app.saveLocalStorage(VARIANTS_KEY, [...variants, variant]);
		}, () => generation !== this.generation);
		if (!store) return;
		this.store = store;
		const notes = await store.allNotes();
		if (generation !== this.generation) return;
		for (const r of notes) this.addToMemory(r);
		this.set({});
	}

	// ---- indexing ---------------------------------------------------------------------------

	private addToMemory(r: NoteRecord): void {
		this.removeFromMemory(r.id);
		this.revisionCount++;
		this.raw.set(r.id, r.vector);
		this.contentHashes.set(r.id, r.hash);
		this.chunks.set(r.id, r.chunks);
		this.centring.add(r.id, r.vector, this.langs.get(r.id) ?? r.lang ?? null);
		this.centredDirty = true;
	}

	private removeFromMemory(id: string): void {
		if (this.raw.has(id)) this.revisionCount++;
		this.raw.delete(id);
		this.contentHashes.delete(id);
		this.chunks.delete(id);
		this.centring.remove(id);
		this.textIndex.delete(id);
		this.centredDirty = true;
	}

	/**
	 * Records the language of a note from its text; its vector is centred on that language.
	 * Returns whether its vector changed; the revision changes too, unless `batch` (the caller
	 * then changes it once for all its notes).
	 */
	private setLang(id: string, title: string, text: string, batch = false): boolean {
		const lang = detectLanguage(`${title} ${text}`);
		this.langs.set(id, lang);
		const v = this.raw.get(id);
		if (!v || this.centring.langOf(id) === lang) return false;
		this.centring.add(id, v, lang);
		this.centredDirty = true;
		if (!batch) this.revisionCount++;
		return true;
	}

	/** Rebuilds the centred indexes when notes or language means changed since the last query. */
	private ensureCentred(): void {
		if (!this.centredDirty && this.centring.version === this.centredVersion) return;
		this.noteIndex = new VectorIndex(this.spec.dims);
		this.chunkIndex = new VectorIndex(this.spec.dims);
		this.centredChunks = new Map();
		for (const [id, v] of this.raw) {
			const lang = this.centring.langOf(id);
			this.noteIndex.set(id, this.centre(v, lang));
			const cs = (this.chunks.get(id) ?? []).map((c) => this.centre(c.vector, lang));
			cs.forEach((c, i) => {
				this.chunkIndex.set(`${id}${CHUNK_SEPARATOR}${i}`, c);
			});
			this.centredChunks.set(id, cs);
		}
		this.centredDirty = false;
		this.centredVersion = this.centring.version;
	}

	private centre(vector: Float32Array, lang: Lang | null): Float32Array {
		return this.settings().centring ? this.centring.centre(vector, lang) : vector;
	}

	/** Rebuild derived vectors and analyses without re-embedding stored notes. */
	centringChanged(): void {
		this.centredDirty = true;
		this.revisionCount++;
		this.set({});
	}

	private tagsOf(file: TFile): string[] {
		const cache = this.app.metadataCache.getFileCache(file);
		return (cache ? (getAllTags(cache) ?? []) : []).map((t) => t.replace(/^#/, ''));
	}

	private eligible(file: TFile): boolean {
		return file.extension === 'md' && !isExcluded(file.path, this.tagsOf(file), this.activeSettings(), this.app.vault.configDir);
	}

	private async readNote(file: TFile): Promise<{ input: NoteInput; hash: string; content: string }> {
		const content = await this.app.vault.cachedRead(file);
		const cache = this.app.metadataCache.getFileCache(file);
		const input = toNoteInput(
			{
				path: file.path,
				title: file.basename,
				folder: file.parent?.path ?? '',
				ctime: file.stat.ctime,
				mtime: file.stat.mtime,
				tags: this.tagsOf(file),
				aliases: parseFrontMatterAliases(cache?.frontmatter ?? null) ?? [],
			},
			content,
			cache,
			{ dateProperty: this.activeSettings().dateProperty },
		);
		const hash = await sha256Hex(new TextEncoder().encode(`${settingsHash(this.activeSettings(), this.spec.assets.weights.sha256)}\u0000${file.path}\u0000${content}`));
		return { input, hash, content };
	}

	/** Compares the vault with the index and embeds what changed. */
	async reindexAll(): Promise<void> {
		if (!this.store || !this.client) return;
		const generation = this.generation;
		const store = this.store;
		try {
			this.rate.reset();
			this.set({ phase: 'scanning', done: 0, total: 0, ratePerSecond: null, batch: null, etaSeconds: null });
			const files = this.app.vault.getMarkdownFiles().filter((f) => this.eligible(f));
			const facts: { id: string; hash: string; mtime: number }[] = [];
			for (const file of files) {
				if (this.stopped || generation !== this.generation) return;
				const { hash, content } = await this.readNote(file);
				if (generation !== this.generation) return;
				facts.push({ id: file.path, hash, mtime: file.stat.mtime });
				const text = cleanMarkdown(content);
				this.textIndex.set(file.path, file.basename, text);
				this.setLang(file.path, file.basename, text);
			}
			const hashes = await store.hashes();
			if (generation !== this.generation) return;
			const plan = planWork(hashes, facts, this.app.workspace.getActiveFile()?.path ?? null);
			if (plan.toDelete.length > 0) {
				await store.deleteNotes(plan.toDelete);
				if (generation !== this.generation) return;
				for (const id of plan.toDelete) this.removeFromMemory(id);
			}
			this.log.debug(`semantic index: ${plan.toEmbed.length} to embed, ${plan.unchanged} unchanged, ${plan.toDelete.length} removed`);
			for (const id of plan.toEmbed) this.pending.add(id);
			this.set({ done: plan.unchanged, total: plan.unchanged + this.pending.size });
			await this.drain();
		} catch (error) {
			if (generation === this.generation && !this.stopped) this.fail(error);
		}
	}

	/** Queues a note (created or modified). */
	enqueue(path: string): void {
		if (!this.isReady()) return;
		if (this.pending.has(path)) return;
		const newPass = !this.running && this.pending.size === 0 && this.state.phase !== 'paused';
		if (newPass) {
			this.rate.reset();
		}
		this.pending.add(path);
		this.set(newPass ? { done: 0, total: 1, ratePerSecond: null, etaSeconds: null } : { total: this.state.total + 1 });
		void this.drain();
	}

	/** Removes a note (deleted, renamed or now excluded). */
	async remove(path: string): Promise<void> {
		if (this.pending.delete(path)) this.set({ total: Math.max(this.state.done, this.state.total - 1) });
		this.removeFromMemory(path);
		await this.store?.deleteNotes([path]);
		this.set({});
	}

	private async drain(): Promise<void> {
		if (this.running || !this.client || !this.store) return;
		this.running = true;
		const generation = this.generation;
		const client = this.client;
		const store = this.store;
		this.drainStartedAt = Date.now();
		let activeBatchStart: number | null = null;
		const etaTimer = window.setInterval(() => {
			if (generation !== this.generation || this.stopped || this.state.phase !== 'indexing' || this.configurationRestartPending || activeBatchStart === null) return;
			const remaining = this.state.total - this.state.done;
			this.set({ etaSeconds: this.rate.estimateSeconds(remaining, performance.now() - activeBatchStart) });
		}, 10_000);
		try {
			while (this.pending.size > 0 && !this.paused && !this.stopped && generation === this.generation && !this.configurationRestartPending) {
				this.set({ phase: 'indexing' });
				const batchStartedAt = Date.now();
				const batchStart = performance.now();
				activeBatchStart = batchStart;
				const batch = [...this.pending].slice(0, BATCH);
				for (const id of batch) this.pending.delete(id);
				const inputs: { input: NoteInput; hash: string; content: string; title: string }[] = [];
				for (const id of batch) {
					const file = this.app.vault.getFileByPath(id);
					if (!(file instanceof TFile) || !this.eligible(file)) {
						await this.remove(id);
						if (generation !== this.generation) return;
						continue;
					}
					const read = await this.readNote(file);
					if (generation !== this.generation) return;
					inputs.push({ ...read, title: file.basename });
				}
				const records: NoteRecord[] = [];
				const byId = new Map(inputs.map((i) => [i.input.id, i]));
				const processed = new Set<string>();
				const noteProcessed = (id: string): void => {
					if (generation !== this.generation || !byId.has(id) || processed.has(id)) return;
					processed.add(id);
					this.set({ batch: { processed: processed.size, total: inputs.length } });
				};
				this.set({ batch: inputs.length ? { processed: 0, total: inputs.length } : null });
				await client.embedNotes(
					inputs.map((i) => i.input),
					(note: EmbeddedNote) => {
						const source = byId.get(note.id);
						if (generation !== this.generation || !source) return;
						records.push({ id: note.id, hash: source.hash, title: source.title, vector: note.vector, chunks: note.chunks, lang: detectLanguage(`${source.title} ${cleanMarkdown(source.content)}`) });
						if (note.truncatedChunks > 0) this.log.warn(`${note.id}: ${note.truncatedChunks} passage(s) cut to the model's limit`);
						noteProcessed(note.id);
					},
					(noteId, message) => {
						if (generation !== this.generation) return;
						this.log.error(`semantic index: ${noteId}: ${message}`);
						noteProcessed(noteId);
					},
				);
				if (this.stopped || generation !== this.generation) return;
				await store.putNotes(records);
				if (generation !== this.generation) return;
				for (const r of records) {
					this.langs.set(r.id, r.lang ?? null);
					this.addToMemory(r);
					const source = byId.get(r.id);
					if (source) this.textIndex.set(r.id, r.title, cleanMarkdown(source.content));
				}
				// A long first indexing shares the notes indexed so far every few minutes.
				if (progressSnapshotDue({ share: this.settings().share, readOnly: this.readOnly, lastWrite: this.snapshotWrittenAt, now: Date.now(), startedAt: this.drainStartedAt })) {
					void this.writeSnapshot({ complete: false }).catch((error: unknown) => {
						this.log.error(`semantic index: snapshot not written (${error instanceof Error ? error.message : String(error)})`);
					});
				}
				const activeMs = performance.now() - batchStart;
				this.rate.record(records.length, activeMs);
				this.getHistory().record(this.spec.id, records.length, Math.max(0, inputs.length - records.length), activeMs, this.raw.size, batchStartedAt);
				activeBatchStart = null;
				const done = this.state.done + batch.length;
				this.set({ done, ratePerSecond: this.rate.perSecond(), batch: null,
					etaSeconds: this.paused || this.configurationRestartPending ? null : this.rate.estimateSeconds(this.state.total - done) });
			}
			if (!this.stopped && generation === this.generation && !this.configurationRestartPending) {
				const phase = this.paused && this.pending.size > 0 ? 'paused' : 'ready';
				if (phase === 'ready') this.history?.finish('completed');
				this.set({ phase });
				if (phase === 'ready') this.scheduleShare();
			}
		} catch (error) {
			if (!this.stopped && generation === this.generation) this.fail(error);
		} finally {
			window.clearInterval(etaTimer);
			if (generation === this.generation) {
				this.running = false;
				if (this.configurationRestartPending && !this.stopped) {
					this.configurationRestartPending = false;
					void this.start();
				}
			}
		}
	}

	// ---- queries ----------------------------------------------------------------------------


	/** Notes closest to `id` by meaning. */
	related(id: string, k: number, keep?: (id: string) => boolean): NoteHit[] {
		this.ensureCentred();
		const v = this.noteIndex.get(id);
		if (!v) return [];
		return this.relatedFromVector(v, id, k, keep);
	}

	/** Notes closest to a query vector, excluding its originating note when specified. */
	relatedFromVector(vector: Float32Array, exclude: string | null, k: number, keep?: (id: string) => boolean): NoteHit[] {
		this.ensureCentred();
		return this.noteIndex.search(vector, k, (other) => other !== exclude && (!keep || keep(other))).map((h) => ({ ...h, passage: bestPassage(h.id, vector, this.chunks, this.centredChunks) }));
	}

	/** Similarity and matching passage for an explicitly selected pair of indexed notes. */
	relatedPair(id: string, target: string): NoteHit | null {
		const score = this.similarity(id, target);
		if (score === null) return null;
		const sourceVector = this.noteIndex.get(id);
		return sourceVector ? { id: target, score, passage: bestPassage(target, sourceVector, this.chunks, this.centredChunks) } : null;
	}

	/** Similarity between two indexed notes without loading their passage matches. */
	similarity(id: string, target: string): number | null {
		if (id === target) return null;
		this.ensureCentred();
		const sourceVector = this.noteIndex.get(id);
		const targetVector = this.noteIndex.get(target);
		if (!sourceVector || !targetVector) return null;
		let score = 0;
		for (let i = 0; i < sourceVector.length; i++) score += sourceVector[i]! * targetVector[i]!;
		return score;
	}

	/** The two most similar passages of two notes, and their similarity. */
	closestPassages(a: string, b: string): { a: Passage; b: Passage; similarity: number } | null {
		this.ensureCentred();
		return closestPassages(a, b, this.chunks, this.centredChunks);
	}

	/** Changes whenever the set of note vectors changes. */
	revision(): number {
		return this.revisionCount;
	}

	hasNote(id: string): boolean {
		return this.raw.has(id);
	}

	/** Ids and note vectors of every indexed note (n x dims, row by row). */
	noteVectors(): { ids: string[]; vectors: Float32Array; dims: number } {
		this.ensureCentred();
		const ids = [...this.chunks.keys()].filter((id) => this.noteIndex.has(id)).sort();
		const dims = this.spec.dims;
		const vectors = new Float32Array(ids.length * dims);
		ids.forEach((id, i) => {
			const v = this.noteIndex.get(id);
			if (v) vectors.set(v, i * dims);
		});
		return { ids, vectors, dims };
	}

	/** Embeds a free text (an interest axis, a query). */
	async embedText(text: string): Promise<Float32Array> {
		if (!this.client) throw new Error('The semantic index is not ready');
		return this.centre(await this.client.embedQuery(text), detectLanguage(text));
	}

	/** The index store of this vault (for the analysis snapshot), when open. */
	indexStore(): IndexStore | null {
		return this.store;
	}

	/** Hybrid search: passages by meaning and words (BM25), fused by rank. */
	async search(query: string, k: number, semanticQuery?: string): Promise<NoteHit[]> {
		if (!query.trim()) return [];
		if (!this.client) {
			if (semanticQuery !== undefined) throw new Error('Semantic query expansion requires a local embedding model');
			return this.readOnly ? this.searchWithoutModel(query, k) : [];
		}
		const embeddingQuery = semanticQuery ?? query;
		const q = this.centre(await this.client.embedQuery(embeddingQuery), detectLanguage(embeddingQuery));
		this.ensureCentred();
		const candidates = Math.max(50, k);
		const chunkHits = this.chunkIndex.search(q, candidates * 4);
		const noteHits = this.noteIndex.search(q, candidates);
		const words = this.textIndex.search(query, candidates).map((hit) => hit.id);
		return rankHybrid(chunkHits, noteHits, words, candidates, k)
			.map((hit) => ({ id: hit.id, score: hit.score, passage: bestPassage(hit.id, q, this.chunks, this.centredChunks) }));
	}

	/**
	 * Search without a model (snapshot on a phone): notes found by their words, then the notes
	 * closest in meaning to the best of them, merged by rank.
	 */
	private searchWithoutModel(query: string, k: number): NoteHit[] {
		const words = this.textIndex.search(query, Math.max(50, k)).map((h) => h.id);
		const near: string[] = [];
		for (const id of words.slice(0, 5)) for (const h of this.related(id, 10)) near.push(h.id);
		return reciprocalRankFusion([words, near])
			.slice(0, k)
			.map((h) => ({ id: h.id, score: h.score, passage: null }));
	}

	/** Passage search requires the local model and passage vectors, absent from shared snapshots. */
	canSearchPassages(): boolean {
		if (!this.client) return false;
		for (const chunks of this.chunks.values()) if (chunks.length > 0) return true;
		return false;
	}

	canEmbedQueries(): boolean {
		return this.isReady() && this.client !== null;
	}

	async searchPassages(query: string, k: number, semanticQuery = query): Promise<NoteHit[]> {
		if (!query.trim()) return [];
		if (!this.client) throw new Error('Passage search requires a local embedding model');
		const q = this.centre(await this.client.embedQuery(semanticQuery), detectLanguage(semanticQuery));
		this.ensureCentred();
		return passageResults(this.chunkIndex.search(q, k), this.chunks);
	}

	// ---- snapshot shared with other devices -----------------------------------------------

	private snapshotPath(name: string): string {
		return normalizePath(`${this.settings().shareFolder}/${name}`);
	}

	/** Loads the snapshot written by another device, if any; true when loaded. */
	private async loadSnapshot(generation: number): Promise<boolean> {
		try {
			const snapshot = await readSnapshot(this.app.vault.adapter, (name) => this.snapshotPath(name));
			if (!snapshot) {
				this.snapshotInfo = { loaded: false, notes: 0, createdAt: null, error: null };
				return false;
			}
			const { meta, notes } = snapshot;
			if (this.stopped || generation !== this.generation) return false;
			this.snapshotInfo = { loaded: true, notes: notes.length, createdAt: meta.createdAt, error: null, complete: !('complete' in meta) || meta.complete !== false };
			this.loadedManifest = await this.app.vault.adapter.read(this.snapshotPath('manifest.json')).catch(() => null);
			this.readOnly = true;
			// The vectors are those of the model that wrote the snapshot.
			const snapshotSpec = meta.modelId === CLIPSTRAL_ID ? CLIPSTRAL_SPEC : (MODELS as Record<string, ModelSpec>)[meta.modelId];
			if (snapshotSpec && snapshotSpec.dims === meta.dims) this.spec = snapshotSpec;
			this.centring = new LanguageCentring(meta.dims);
			for (const n of notes) {
				this.raw.set(n.id, n.vector);
				this.contentHashes.set(n.id, n.hash);
				this.chunks.set(n.id, []);
				this.centring.add(n.id, n.vector, null);
			}
			this.centredDirty = true;
			this.revisionCount++;
			this.set({ phase: 'snapshot', indexedNotes: notes.length, message: new Date(meta.createdAt).toLocaleString() });
			void this.buildTextIndex(generation);
			return true;
		} catch (error) {
			const reason = error instanceof Error ? error.message : String(error);
			this.snapshotInfo = { loaded: false, notes: 0, createdAt: null, error: reason };
			this.log.warn(`semantic index: snapshot not read (${reason})`);
			return false;
		}
	}

	/** What the last reading of a shared snapshot gave (for a phone that does not index). */
	snapshotStatus(): SnapshotStatus {
		return { ...this.snapshotInfo };
	}

	/**
	 * A file of the vault was created or changed: when it belongs to the shared snapshot and no
	 * index of this device runs, the snapshot is read again a few seconds after the last change
	 * (its files arrive one by one, often after Obsidian has started).
	 */
	onVaultFile(path: string): void {
		if (path === this.snapshotPath(ANALYSIS_FILE)) {
			if (this.readOnly) this.onSharedAnalysis?.();
			return;
		}
		if (!isSnapshotFile(path, this.settings().shareFolder) || !reloadsSnapshot(this.state.phase)) return;
		if (this.snapshotTimer !== null) window.clearTimeout(this.snapshotTimer);
		this.snapshotTimer = window.setTimeout(() => {
			this.snapshotTimer = null;
			void this.reloadSnapshotIfChanged();
		}, SNAPSHOT_SETTLE_MS);
	}

	/** Reads the snapshot again, unless its manifest is the one already in use. */
	private async reloadSnapshotIfChanged(): Promise<void> {
		if (!reloadsSnapshot(this.state.phase)) return;
		if (this.state.phase === 'snapshot' && this.loadedManifest !== null) {
			const manifest = await this.app.vault.adapter.read(this.snapshotPath('manifest.json')).catch(() => null);
			if (manifest === this.loadedManifest) return;
		}
		await this.start();
	}

	/** See `analysisFingerprint`. */
	contentFingerprint(ids: readonly string[]): Promise<string> {
		return analysisFingerprint(ids.map((id) => [id, this.contentHashes.get(id) ?? ''] as const));
	}

	/** A file of the shared snapshot folder, or null. */
	async readShared(name: string): Promise<Uint8Array | null> {
		const path = this.snapshotPath(name);
		if (!(await this.app.vault.adapter.exists(path))) return null;
		return new Uint8Array(await this.app.vault.adapter.readBinary(path));
	}

	/** Writes a file into the shared snapshot folder when sharing is on (computers only). */
	async writeShared(name: string, bytes: Uint8Array): Promise<boolean> {
		if (!this.settings().share || this.readOnly) return false;
		const folder = normalizePath(this.settings().shareFolder);
		if (!(await this.app.vault.adapter.exists(folder))) await this.app.vault.createFolder(folder);
		await this.app.vault.adapter.writeBinary(this.snapshotPath(name), bytes.slice().buffer);
		return true;
	}

	/** Key of this vault's data on the device. */
	dataKey(): string {
		return this.vaultKey();
	}

	modelId(): string {
		return this.spec.id;
	}

	/** Words of every note, for the search without a model. */
	private async buildTextIndex(generation: number): Promise<void> {
		// One revision at the end, not one per note: each revision restarts the analysis, and
		// reading 13,000 notes takes minutes on a phone.
		let changed = false;
		for (const file of this.app.vault.getMarkdownFiles()) {
			if (this.stopped || !this.readOnly || generation !== this.generation) return;
			if (!this.chunks.has(file.path)) continue;
			const text = cleanMarkdown(await this.app.vault.cachedRead(file));
			if (this.stopped || !this.readOnly || generation !== this.generation) return;
			this.textIndex.set(file.path, file.basename, text);
			if (this.setLang(file.path, file.basename, text, true)) changed = true;
		}
		if (this.stopped || !this.readOnly || generation !== this.generation) return;
		if (changed) this.revisionCount++;
		this.set({});
	}

	/** Writes the snapshot a minute after the index last changed, when sharing is on. */
	private scheduleShare(): void {
		if (!this.settings().share || this.readOnly || this.stopped) return;
		if (this.shareTimer !== null) window.clearTimeout(this.shareTimer);
		this.shareTimer = window.setTimeout(() => {
			this.shareTimer = null;
			void this.writeSnapshot().catch((error: unknown) => {
				this.log.error(`semantic index: snapshot not written (${error instanceof Error ? error.message : String(error)})`);
			});
		}, 60_000);
	}

	/**
	 * Writes the snapshot now (only the vault's snapshot folder is touched). `complete: false`
	 * marks the notes indexed so far, while indexing goes on.
	 */
	async writeSnapshot(options: { complete?: boolean } = {}): Promise<number> {
		if (!this.store || this.readOnly || this.snapshotWriting) return 0;
		this.snapshotWriting = true;
		try {
			return await this.writeSnapshotNow(options.complete ?? true);
		} finally {
			this.snapshotWriting = false;
		}
	}

	/** What the snapshot manifest of the vault says, if there is one. */
	async vaultSnapshotInfo(): Promise<SnapshotInfo | null> {
		const path = this.snapshotPath('manifest.json');
		if (!(await this.app.vault.adapter.exists(path))) return null;
		return snapshotInfo(await this.app.vault.adapter.read(path));
	}

	private async writeSnapshotNow(complete: boolean): Promise<number> {
		if (!this.store) return 0;
		const records = await this.store.allNotes();
		const folder = normalizePath(this.settings().shareFolder);
		// Format 2: only the buckets of the notes that changed are written again.
		const written = await writeSnapshotV2(
			this.app.vault.adapter,
			folder,
			(name) => this.snapshotPath(name),
			async () => {
				await this.app.vault.createFolder(folder);
			},
			{ modelId: this.spec.id, modelSha256: this.spec.assets.weights.sha256, settingsHash: settingsHash(this.activeSettings(), this.spec.assets.weights.sha256), dims: this.spec.dims, createdAt: Date.now(), complete },
			records.map((r) => ({ id: r.id, hash: r.hash, vector: r.vector })),
		);
		this.snapshotWrittenAt = Date.now();
		this.log.debug(`semantic index: snapshot of ${records.length} notes written (${written} files changed${complete ? '' : ', indexing goes on'})`);
		return records.length;
	}

	/** Reads the text of a passage (cleaned), for display. */
	async passageText(id: string, passage: Passage, maxChars = 280): Promise<string> {
		const file = this.app.vault.getFileByPath(id);
		if (!(file instanceof TFile)) return '';
		const content = await this.app.vault.cachedRead(file);
		const shift = this.app.metadataCache.getFileCache(file)?.frontmatterPosition?.end.offset ?? 0;
		const text = cleanMarkdown(content.slice(shift + passage.start, shift + passage.end)).replace(/\s+/g, ' ');
		return text.length > maxChars ? `${text.slice(0, maxChars - 1)}…` : text;
	}
}
