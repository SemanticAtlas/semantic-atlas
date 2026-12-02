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
import { MANIFEST, decodeSnapshot, encodeSnapshot, type SnapshotMeta } from './snapshot';
import { LanguageCentring, detectLanguage, type Lang } from '@semanticatlas/core';
import type { IndexSettings } from '../settings/schema';
import { isExcluded, planWork, settingsHash } from './plan';
import { passageResults } from './passage-results';
import { IndexRate } from './rate';
import { CLIPSTRAL_ID, CLIPSTRAL_SPEC, type IndexModelSpec } from './clipstral-model';
import type { DesktopProvider } from './desktop-provider';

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
}

export interface Passage {
	text: string;
	start: number;
	end: number;
	headings: string[];
}

export interface NoteHit {
	id: string;
	score: number;
	passage: Passage | null;
}

const VAULT_KEY = 'semantic-atlas-vault-key';
const CLIPSTRAL_KEY = 'semantic-atlas-clipstral';
const BATCH = 4;
const CHUNK_SEP = '\u0000';

/** Obsidian's requestUrl with an HTTP Range header (requestUrl follows redirects). */
const requestUrlTransport: RangeTransport = async (url, range) => {
	const res = await requestUrl({ url, headers: { Range: `bytes=${range.start}-${range.end}` }, throw: false });
	if (res.status !== 200 && res.status !== 206) throw new Error(`HTTP ${res.status} for ${url}`);
	return { status: res.status, bytes: res.arrayBuffer };
};

export class IndexingService {
	private state: IndexState = { phase: 'off', done: 0, total: 0, bytesDone: 0, bytesTotal: 0, message: '', indexedNotes: 0, ratePerSecond: null };
	private readonly rate = new IndexRate();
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
	private performanceRestartPending = false;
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

	onChange(listener: (s: IndexState) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private set(patch: Partial<IndexState>): void {
		this.state = { ...this.state, ...patch, indexedNotes: this.raw.size };
		for (const l of this.listeners) l(this.getState());
		if (this.state.phase === 'ready') this.schedulePerformanceRestart();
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
		this.generation++;
		this.stopped = true;
		this.performanceRestartPending = false;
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
		if (this.state.phase === 'indexing') this.set({ phase: 'paused' });
	}

	resume(): void {
		this.paused = false;
		if (this.state.phase === 'paused') this.set({ phase: 'indexing' });
		void this.drain();
	}

	/** Deletes the index of this vault and, if asked, the downloaded model. */
	async clearAll(models: boolean): Promise<void> {
		await this.stop();
		await deleteAllData(this.vaultKey(), indexedDB, { models });
		if (models) this.app.saveLocalStorage(CLIPSTRAL_KEY, null);
		this.set({ phase: 'off', done: 0, total: 0, message: '' });
	}

	private fail(error: unknown): void {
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
		const s = this.settings();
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
		const store = await openIndexStore(this.vaultKey());
		if (generation !== this.generation) {
			store.close();
			return;
		}
		this.store = store;
		const meta = await store.meta();
		if (generation !== this.generation) return;
		const hash = settingsHash(this.settings(), this.spec.assets.weights.sha256);
		if (!meta || meta.formatVersion !== INDEX_FORMAT_VERSION || meta.modelId !== this.spec.id || meta.settingsHash !== hash) {
			if (meta) this.log.debug('semantic index: format, model or settings changed, rebuilding');
			await store.clear();
			if (generation !== this.generation) return;
			await store.setMeta({ formatVersion: INDEX_FORMAT_VERSION, modelId: this.spec.id, modelSha256: this.spec.assets.weights.sha256, settingsHash: hash });
		}
		if (generation !== this.generation) return;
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
		this.chunks.set(r.id, r.chunks);
		this.centring.add(r.id, r.vector, this.langs.get(r.id) ?? r.lang ?? null);
		this.centredDirty = true;
	}

	private removeFromMemory(id: string): void {
		if (this.raw.has(id)) this.revisionCount++;
		this.raw.delete(id);
		this.chunks.delete(id);
		this.centring.remove(id);
		this.textIndex.delete(id);
		this.centredDirty = true;
	}

	/** Records the language of a note from its text; its vector is centred on that language. */
	private setLang(id: string, title: string, text: string): void {
		const lang = detectLanguage(`${title} ${text}`);
		this.langs.set(id, lang);
		const v = this.raw.get(id);
		if (v && this.centring.langOf(id) !== lang) {
			this.centring.add(id, v, lang);
			this.centredDirty = true;
			this.revisionCount++;
		}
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
				this.chunkIndex.set(`${id}${CHUNK_SEP}${i}`, c);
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
		return file.extension === 'md' && !isExcluded(file.path, this.tagsOf(file), this.settings(), this.app.vault.configDir);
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
			{ dateProperty: this.settings().dateProperty },
		);
		const hash = await sha256Hex(new TextEncoder().encode(`${settingsHash(this.settings(), this.spec.assets.weights.sha256)}\u0000${file.path}\u0000${content}`));
		return { input, hash, content };
	}

	/** Compares the vault with the index and embeds what changed. */
	async reindexAll(): Promise<void> {
		if (!this.store || !this.client) return;
		try {
			this.rate.reset();
			this.set({ phase: 'scanning', done: 0, total: 0, ratePerSecond: null });
			const files = this.app.vault.getMarkdownFiles().filter((f) => this.eligible(f));
			const facts: { id: string; hash: string; mtime: number }[] = [];
			for (const file of files) {
				if (this.stopped) return;
				const { hash, content } = await this.readNote(file);
				facts.push({ id: file.path, hash, mtime: file.stat.mtime });
				const text = cleanMarkdown(content);
				this.textIndex.set(file.path, file.basename, text);
				this.setLang(file.path, file.basename, text);
			}
			const plan = planWork(await this.store.hashes(), facts, this.app.workspace.getActiveFile()?.path ?? null);
			if (plan.toDelete.length > 0) {
				await this.store.deleteNotes(plan.toDelete);
				for (const id of plan.toDelete) this.removeFromMemory(id);
			}
			this.log.debug(`semantic index: ${plan.toEmbed.length} to embed, ${plan.unchanged} unchanged, ${plan.toDelete.length} removed`);
			for (const id of plan.toEmbed) this.pending.add(id);
			this.set({ done: plan.unchanged, total: plan.unchanged + this.pending.size });
			await this.drain();
		} catch (error) {
			this.fail(error);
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
		this.set(newPass ? { done: 0, total: 1, ratePerSecond: null } : { total: this.state.total + 1 });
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
		try {
			while (this.pending.size > 0 && !this.paused && !this.stopped) {
				this.set({ phase: 'indexing' });
				const batchStart = performance.now();
				const batch = [...this.pending].slice(0, BATCH);
				for (const id of batch) this.pending.delete(id);
				const inputs: { input: NoteInput; hash: string; content: string; title: string }[] = [];
				for (const id of batch) {
					const file = this.app.vault.getFileByPath(id);
					if (!(file instanceof TFile) || !this.eligible(file)) {
						await this.remove(id);
						continue;
					}
					const read = await this.readNote(file);
					inputs.push({ ...read, title: file.basename });
				}
				const records: NoteRecord[] = [];
				const byId = new Map(inputs.map((i) => [i.input.id, i]));
				await this.client.embedNotes(
					inputs.map((i) => i.input),
					(note: EmbeddedNote) => {
						const source = byId.get(note.id);
						if (!source) return;
						records.push({ id: note.id, hash: source.hash, title: source.title, vector: note.vector, chunks: note.chunks, lang: detectLanguage(`${source.title} ${cleanMarkdown(source.content)}`) });
						if (note.truncatedChunks > 0) this.log.warn(`${note.id}: ${note.truncatedChunks} passage(s) cut to the model's limit`);
					},
					(noteId, message) => {
						this.log.error(`semantic index: ${noteId}: ${message}`);
					},
				);
				if (this.stopped || !this.store) return;
				await this.store.putNotes(records);
				for (const r of records) {
					this.langs.set(r.id, r.lang ?? null);
					this.addToMemory(r);
					const source = byId.get(r.id);
					if (source) this.textIndex.set(r.id, r.title, cleanMarkdown(source.content));
				}
				this.rate.record(records.length, performance.now() - batchStart);
				this.set({ done: this.state.done + batch.length, ratePerSecond: this.rate.perSecond() });
			}
			if (!this.stopped) {
				this.set({ phase: this.paused && this.pending.size > 0 ? 'paused' : 'ready' });
				if (this.state.phase === 'ready') this.scheduleShare();
			}
		} catch (error) {
			if (!this.stopped) this.fail(error);
		} finally {
			this.running = false;
		}
	}

	// ---- queries ----------------------------------------------------------------------------

	private bestPassage(id: string, query: Float32Array): Passage | null {
		const chunks = this.chunks.get(id) ?? [];
		const vectors = this.centredChunks.get(id) ?? [];
		let best = -1;
		let bestScore = -Infinity;
		chunks.forEach((c, k) => {
			const v = vectors[k] ?? c.vector;
			let s = 0;
			for (let i = 0; i < query.length; i++) s += query[i]! * v[i]!;
			if (s > bestScore) {
				bestScore = s;
				best = k;
			}
		});
		const b = chunks[best];
		return b ? { text: '', start: b.start, end: b.end, headings: b.headings } : null;
	}

	/** Notes closest to `id` by meaning. */
	related(id: string, k: number): NoteHit[] {
		this.ensureCentred();
		const v = this.noteIndex.get(id);
		if (!v) return [];
		return this.relatedFromVector(v, id, k);
	}

	/** Notes closest to a query vector, excluding its originating note when specified. */
	relatedFromVector(vector: Float32Array, exclude: string | null, k: number): NoteHit[] {
		this.ensureCentred();
		return this.noteIndex.search(vector, k, (other) => other !== exclude).map((h) => ({ ...h, passage: this.bestPassage(h.id, vector) }));
	}

	/** Similarity and matching passage for an explicitly selected pair of indexed notes. */
	relatedPair(id: string, target: string): NoteHit | null {
		const score = this.similarity(id, target);
		if (score === null) return null;
		const sourceVector = this.noteIndex.get(id);
		return sourceVector ? { id: target, score, passage: this.bestPassage(target, sourceVector) } : null;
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
		const ca = this.chunks.get(a) ?? [];
		const cb = this.chunks.get(b) ?? [];
		const va = this.centredChunks.get(a) ?? [];
		const vb = this.centredChunks.get(b) ?? [];
		let best: { a: ChunkRecord; b: ChunkRecord; similarity: number } | null = null;
		for (let i = 0; i < ca.length; i++) {
			for (let j = 0; j < cb.length; j++) {
				const u = va[i] ?? ca[i]!.vector;
				const w = vb[j] ?? cb[j]!.vector;
				let s = 0;
				for (let d = 0; d < u.length; d++) s += u[d]! * w[d]!;
				if (!best || s > best.similarity) best = { a: ca[i]!, b: cb[j]!, similarity: s };
			}
		}
		if (!best) return null;
		const passage = (c: ChunkRecord): Passage => ({ text: '', start: c.start, end: c.end, headings: c.headings });
		return { a: passage(best.a), b: passage(best.b), similarity: best.similarity };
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
		const byNote = new Map<string, number>();
		for (const h of this.chunkIndex.search(q, candidates * 4)) {
			const id = h.id.split(CHUNK_SEP)[0]!;
			if (!byNote.has(id)) byNote.set(id, h.score);
		}
		for (const h of this.noteIndex.search(q, candidates)) if (!byNote.has(h.id)) byNote.set(h.id, h.score);
		const semantic = [...byNote.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id).slice(0, candidates);
		const words = this.textIndex.search(query, candidates).map((h) => h.id);
		return reciprocalRankFusion([semantic, words])
			.slice(0, k)
			.map((h) => ({ id: h.id, score: h.score, passage: this.bestPassage(h.id, q) }));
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
		const adapter = this.app.vault.adapter;
		const manifestPath = this.snapshotPath(MANIFEST);
		if (!(await adapter.exists(manifestPath))) return false;
		try {
			const manifest = await adapter.read(manifestPath);
			const meta = JSON.parse(manifest) as SnapshotMeta;
			const texts = new Map<string, string>();
			for (const name of meta.shards ?? []) {
				const path = this.snapshotPath(name);
				if (await adapter.exists(path)) texts.set(name, await adapter.read(path));
			}
			const { notes } = decodeSnapshot(manifest, (name) => texts.get(name) ?? null);
			if (this.stopped || generation !== this.generation) return false;
			this.readOnly = true;
			// The vectors are those of the model that wrote the snapshot.
			const snapshotSpec = meta.modelId === CLIPSTRAL_ID ? CLIPSTRAL_SPEC : (MODELS as Record<string, ModelSpec>)[meta.modelId];
			if (snapshotSpec && snapshotSpec.dims === meta.dims) this.spec = snapshotSpec;
			this.centring = new LanguageCentring(meta.dims);
			for (const n of notes) {
				this.raw.set(n.id, n.vector);
				this.chunks.set(n.id, []);
				this.centring.add(n.id, n.vector, null);
			}
			this.centredDirty = true;
			this.revisionCount++;
			this.set({ phase: 'snapshot', indexedNotes: notes.length, message: new Date(meta.createdAt).toLocaleString() });
			void this.buildTextIndex(generation);
			return true;
		} catch (error) {
			this.log.warn(`semantic index: snapshot not read (${error instanceof Error ? error.message : String(error)})`);
			return false;
		}
	}

	/** Words of every note, for the search without a model. */
	private async buildTextIndex(generation: number): Promise<void> {
		for (const file of this.app.vault.getMarkdownFiles()) {
			if (this.stopped || !this.readOnly || generation !== this.generation) return;
			if (!this.chunks.has(file.path)) continue;
			const text = cleanMarkdown(await this.app.vault.cachedRead(file));
			if (this.stopped || !this.readOnly || generation !== this.generation) return;
			this.textIndex.set(file.path, file.basename, text);
			this.setLang(file.path, file.basename, text);
		}
		if (!this.stopped && this.readOnly && generation === this.generation) this.set({});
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

	/** Writes the snapshot now (only the vault's snapshot folder is touched). */
	async writeSnapshot(): Promise<number> {
		if (!this.store || this.readOnly) return 0;
		const records = await this.store.allNotes();
		const files = encodeSnapshot(
			{ format: 1, modelId: this.spec.id, modelSha256: this.spec.assets.weights.sha256, settingsHash: settingsHash(this.settings(), this.spec.assets.weights.sha256), dims: this.spec.dims, createdAt: Date.now() },
			records.map((r) => ({ id: r.id, hash: r.hash, vector: r.vector })),
		);
		const adapter = this.app.vault.adapter;
		const folder = normalizePath(this.settings().shareFolder);
		if (!(await adapter.exists(folder))) await this.app.vault.createFolder(folder);
		// Shards first, the manifest last: a reader never sees a manifest without its shards.
		for (const f of files.filter((x) => x.name !== MANIFEST)) await adapter.write(this.snapshotPath(f.name), f.text);
		await adapter.write(this.snapshotPath(MANIFEST), files.find((x) => x.name === MANIFEST)!.text);
		const keep = new Set(files.map((f) => f.name));
		for (const path of (await adapter.list(folder)).files) {
			const name = path.slice(path.lastIndexOf('/') + 1);
			if (/^index-\d{3}\.json$/.test(name) && !keep.has(name)) await adapter.remove(path);
		}
		this.log.debug(`semantic index: snapshot of ${records.length} notes written`);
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
