/**
 * Runs the analysis of the vault (clusters, names, roles, map, quality) in a worker, after the
 * semantic index is ready and some time after it last changed. Keeps the result in memory and a
 * snapshot in the index database, so that identifiers, names and the map stay stable.
 */
import { TFile, getAllTags, requestUrl, type App } from 'obsidian';
import { namingPrompt, pairKey, parseNaming, scoreAxes, type NamingPrompt, type ParsedNaming } from '@semanticatlas/core';
import { AnalysisClient, type AnalysisResult, type Axis, type ProjectionMethod, type ProjectionResult, type StructureReport } from '@semanticatlas/core';
import engineWasm from '@semanticatlas/engine/engine.wasm';
import analysisWorkerCode from 'virtual:analysis-worker';
import type { AnalysisIndex } from './ports';
import type { Logger } from '../log';
import type { AnalysisSettings, DateSource, IndexSettings, Judgement, LlmSettings, ManualName, Verdict } from '../settings/schema';
import { answerText, llmRequest } from '../llm/client';
import { categoryValues, sharedWords, type NoteFacts } from '../explorer/variables';
import { collectRelations } from '../adapter/collect';
import { linkResolver, readNotes } from '../adapter/vault';
import { collectAnalysisDocuments } from './document-collection';
import { readAnalysisDocument } from '../adapter/analysis-documents';
import { applyNames, nameCluster, namedClusters, toPrevious, toSnapshot } from './snapshot';
import { dateFromSource } from './dates';
import { restoreProjection, selectVectors } from './projection-vectors';
import { ANALYSIS_FILE, decodeSharedAnalysis, encodeSharedAnalysis, sharedWriteDelay } from './share';
import { readAnalysisCache, writeAnalysisCache } from './cache';

export type AnalysisPhase = 'idle' | 'waiting' | 'running' | 'ready' | 'skipped' | 'error';

export interface AnalysisState {
	phase: AnalysisPhase;
	/** Reason when skipped, message when failed. */
	message: string;
	/** Duration of the last run (milliseconds). */
	ms: number;
	/** When the last run ended (epoch milliseconds). */
	at: number;
}

export interface AnalysisDeps {
	app: App;
	index: AnalysisIndex;
	settings: () => AnalysisSettings;
	indexSettings: () => IndexSettings;
	/** Saves the names given by hand (settings). */
	saveNames: (names: ManualName[]) => Promise<void>;
	/** Saves the judged suggestions (settings). */
	saveJudged: (judged: Judgement[]) => Promise<void>;
	/** The optional language model, and the interface language. */
	llm: () => LlmSettings;
	language: () => string;
	log: Logger;
}

/** First run after start-up, then after the index stopped changing for this long. */
const FIRST_DELAY = 3000;
const CHANGE_DELAY = 30_000;
const MAX_TEXT = 2000;

export class AnalysisService {
	private state: AnalysisState = { phase: 'idle', message: '', ms: 0, at: 0 };
	private current: AnalysisResult | null = null;
	private readonly listeners = new Set<(s: AnalysisState) => void>();
	private timer: number | null = null;
	private timerAutomatic = false;
	private running = false;
	private again = false;
	private manualRequested = false;
	private stopped = false;
	private analysedRevision = -1;
	private client: AnalysisClient | null = null;
	private workerUrl: string | null = null;
	private readonly axisCache = new Map<string, Float32Array>();
	private axisRevision = -1;
	/** Text of each analysed note (title and start of the body) and word document frequencies. */
	private texts = new Map<string, string>();
	private docFreq = new Map<string, number>();

	constructor(private readonly deps: AnalysisDeps) {}

	getState(): AnalysisState {
		return this.state;
	}

	result(): AnalysisResult | null {
		return this.current;
	}

	isCurrent(): boolean {
		return this.current !== null && this.deps.index.isReady() && this.analysedRevision === this.deps.index.revision();
	}

	onChange(listener: (s: AnalysisState) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private set(patch: Partial<AnalysisState>): void {
		this.state = { ...this.state, ...patch };
		for (const l of this.listeners) l(this.state);
	}

	private automaticAnalysisAllowed(): boolean {
		const { phase, batch } = this.deps.index.getState();
		return phase === 'ready' || phase === 'snapshot' || (phase === 'paused' && !batch);
	}

	/** Automatic analysis waits until the active indexing pass is no longer running. */
	indexChanged(): void {
		const { index } = this.deps;
		if (this.stopped || !index.isReady() || !this.automaticAnalysisAllowed()) {
			if (this.timer !== null && this.timerAutomatic) {
				window.clearTimeout(this.timer);
				this.timer = null;
			}
			return;
		}
		if (index.revision() === this.analysedRevision || (this.timer !== null && !this.timerAutomatic)) return;
		this.schedule(this.current ? CHANGE_DELAY : FIRST_DELAY, true);
	}

	/** Explicitly scheduled requests remain available while indexing. */
	schedule(delay: number, automatic = false): void {
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.timerAutomatic = automatic;
		if (this.state.phase !== 'running') this.set({ phase: 'waiting' });
		this.timer = window.setTimeout(() => {
			this.timer = null;
			if (automatic && !this.automaticAnalysisAllowed()) return;
			void this.run(automatic);
		}, delay);
	}

	/** Runs now (or right after the current run). */
	async run(automatic = false): Promise<void> {
		if (this.stopped) return;
		if (this.running) {
			this.again = true;
			if (!automatic) this.manualRequested = true;
			return;
		}
		const { index, log } = this.deps;
		if (!index.isReady()) return;
		this.running = true;
		this.set({ phase: 'running', message: '' });
		try {
			do {
				if (this.manualRequested) { automatic = false; this.manualRequested = false; }
				if (automatic && !this.automaticAnalysisAllowed()) { this.set({ phase: 'waiting' }); return; }
				this.again = false;
				const revision = index.revision();
				const { result, ms } = await this.analyse();
				if (this.stopped) return;
				if (revision !== index.revision()) {
					this.again = true;
					continue;
				}
				if (result.skipped) {
					this.current = result;
					this.analysedRevision = revision;
					this.set({ phase: 'skipped', message: result.skipped, ms, at: Date.now() });
				} else {
					const names = applyNames(result, this.deps.settings().names);
					await index.indexStore()?.setAnalysis(toSnapshot(result, Date.now()));
					if (!this.reused) await this.keep(result);
					if (revision !== index.revision()) {
						this.again = true;
						continue;
					}
					await this.saveNamesIfChanged(names);
					if (revision !== index.revision()) {
						this.again = true;
						continue;
					}
					this.current = result;
					this.analysedRevision = revision;
					log.debug(`analysis: ${result.notes.size} notes, ${result.clusters.length} clusters in ${Math.round(ms)} ms`);
					this.set({ phase: 'ready', message: '', ms, at: Date.now() });
				}
			} while (this.again && !this.stopped);
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			log.error(`analysis: ${message}`);
			this.set({ phase: 'error', message });
		} finally {
			this.running = false;
		}
	}

	private async saveNamesIfChanged(names: ManualName[]): Promise<void> {
		if (JSON.stringify(names) !== JSON.stringify(this.deps.settings().names)) await this.deps.saveNames(names);
	}

	private async engineClient(): Promise<AnalysisClient> {
		if (this.client) return this.client;
		this.workerUrl = URL.createObjectURL(new Blob([analysisWorkerCode], { type: 'text/javascript' }));
		const client = new AnalysisClient(new Worker(this.workerUrl));
		await client.init(engineWasm.slice());
		this.client = client;
		return client;
	}

	/**
	 * A t-SNE, UMAP or PaCMAP map of the given notes (in that order), started from `previous`
	 * positions when they cover most of them.
	 */
	async project(ids: readonly string[], method: ProjectionMethod, previous?: ReadonlyMap<string, readonly number[]>, dims: 2 | 3 = 2): Promise<ProjectionResult> {
		const selected = selectVectors(this.deps.index.noteVectors(), ids);
		const client = await this.engineClient();
		const { projection } = await client.project(selected, previous ? { method, seed: 1, previous, dims } : { method, seed: 1, dims });
		return restoreProjection(ids, selected.ids, projection, dims);
	}

	/**
	 * Analyses a part of the vault on its own (a sub-map): its own clusters, names, layout and
	 * suggested links. Nothing is saved.
	 */
	async analyseSubset(subset: readonly string[]): Promise<AnalysisResult> {
		const { result } = await this.analyse(new Set(subset));
		return result;
	}

	/** True when the last full analysis was taken from the computer or the cache, not computed. */
	private reused = false;
	/** Latest analysis waiting to be shared, the timer of its write and the last write. */
	private pendingShare: Uint8Array | null = null;
	private shareTimer: number | null = null;
	private sharedAt: number | null = null;

	/**
	 * On a device reading a shared snapshot: the analysis of the same notes, shared by the
	 * computer or computed earlier on this device, if there is one.
	 */
	private async reusable(ids: readonly string[]): Promise<AnalysisResult | null> {
		const { index, log } = this.deps;
		if (!index.isReadOnly?.() || !index.contentFingerprint) return null;
		const fingerprint = await index.contentFingerprint(ids);
		const sources: [string, () => Promise<Uint8Array | null>][] = [
			['computer', async () => (await index.readShared?.(ANALYSIS_FILE)) ?? null],
			['cache', async () => (index.dataKey ? await readAnalysisCache(index.dataKey()) : null)],
		];
		for (const [source, read] of sources) {
			try {
				const bytes = await read();
				if (!bytes) continue;
				const { result, meta } = decodeSharedAnalysis(bytes);
				if (meta.fingerprint === fingerprint && meta.ids.length === ids.length && meta.ids.every((id, i) => id === ids[i])) {
					log.debug(`analysis: taken from the ${source} (${ids.length} notes)`);
					return result;
				}
			} catch (error) {
				log.debug(`analysis: ${source} copy not used (${error instanceof Error ? error.message : String(error)})`);
			}
		}
		return null;
	}

	/** Shares a computed analysis (computer, sharing on), or keeps it on this device (snapshot reader). */
	private async keep(result: AnalysisResult): Promise<void> {
		const { index, log } = this.deps;
		if (!index.contentFingerprint || result.notes.size === 0) return;
		try {
			const ids = [...result.notes.keys()];
			const bytes = encodeSharedAnalysis(result, ids, { fingerprint: await index.contentFingerprint(ids), createdAt: Date.now(), modelId: index.modelId?.() ?? '' });
			if (index.isReadOnly?.()) {
				if (index.dataKey) await writeAnalysisCache(index.dataKey(), bytes);
				return;
			}
			// Shared at most every ten minutes: the latest analysis is written at the end of the window.
			this.pendingShare = bytes;
			if (this.shareTimer !== null) return;
			const write = async (): Promise<void> => {
				this.shareTimer = null;
				const latest = this.pendingShare;
				this.pendingShare = null;
				if (!latest || this.stopped) return;
				if (await index.writeShared?.(ANALYSIS_FILE, latest)) {
					this.sharedAt = Date.now();
					log.debug(`analysis: shared (${ids.length} notes)`);
				}
			};
			const delay = sharedWriteDelay(this.sharedAt, Date.now());
			if (delay === 0) await write();
			else this.shareTimer = window.setTimeout(() => void write(), delay);
		} catch (error) {
			log.warn(`analysis: not kept (${error instanceof Error ? error.message : String(error)})`);
		}
	}

	private async analyse(subset?: ReadonlySet<string>): Promise<{ result: AnalysisResult; ms: number }> {
		const { app, index } = this.deps;
		const all = index.noteVectors();
		const { ids, vectors, dims } = subset ? selectVectors(all, all.ids.filter((id) => subset.has(id))) : all;
		if (!subset) {
			const start = performance.now();
			const reused = await this.reusable(ids);
			this.reused = reused !== null;
			if (reused) {
				// The words of the notes (for the reasons of suggested links) come in the background.
				void collectAnalysisDocuments(ids, (id) => readAnalysisDocument(app, id), MAX_TEXT).then(({ texts, docFreq }) => {
					this.texts = texts;
					this.docFreq = docFreq;
				});
				return { result: reused, ms: performance.now() - start };
			}
		}
		const { docs, tags, texts, docFreq } = await collectAnalysisDocuments(ids, (id) => readAnalysisDocument(app, id), MAX_TEXT);
		if (!subset) {
			this.texts = texts;
			this.docFreq = docFreq;
		}
		const known = new Set(ids);
		const relations = collectRelations(
			readNotes(app).filter((n) => known.has(n.path)),
			linkResolver(app),
		);
		const settings = this.deps.settings();
		const previous = subset ? undefined : toPrevious((await index.indexStore()?.analysis()) ?? null);
		const client = await this.engineClient();
		return client.analyze(
			{ ids, vectors, dims, docs, links: relations.edges, tags },
			{ resolution: settings.resolution, seed: 1, suggestions: { exclude: settings.judged.map((j) => [j.a, j.b]) } },
			previous,
		);
	}

	/** Gives a cluster a name by hand, or gives it back its keyword name with an empty name. */
	async rename(clusterId: number, name: string, summary?: string): Promise<void> {
		if (!this.current) return;
		const names = nameCluster(this.current, clusterId, name, this.deps.settings().names, summary);
		await this.deps.index.indexStore()?.setAnalysis(toSnapshot(this.current, Date.now()));
		await this.deps.saveNames(names);
		this.set({});
	}

	/** One-sentence summaries of the clusters named with one. */
	summaries(): Map<number, string> {
		const out = new Map<number, string>();
		if (!this.current) return out;
		for (const [id, n] of namedClusters(this.current, this.deps.settings().names)) if (n.summary) out.set(id, n.summary);
		return out;
	}

	/** The request that would name the clusters with the language model (nothing is sent). */
	namingRequest(): { prompt: NamingPrompt; clusters: number } | null {
		const result = this.current;
		if (!result || result.skipped) return null;
		const title = (id: string): string => this.deps.app.vault.getFileByPath(id)?.basename ?? id;
		const prompt = namingPrompt(
			result.clusters.map((c) => ({ id: c.id, titles: c.members.map(title) })),
			{
				axes: this.deps.settings().axes.map((a) => a.name).filter(Boolean),
				taken: result.clusters.filter((c) => c.manual).map((c) => c.name),
				language: this.deps.language(),
			},
		);
		return { prompt, clusters: result.clusters.length };
	}

	/** Sends the naming request to the configured language model (only on the user's demand). */
	async askNames(prompt: NamingPrompt): Promise<ParsedNaming> {
		const settings = this.deps.llm();
		const key = settings.secretId ? this.deps.app.secretStorage.getSecret(settings.secretId) : null;
		const req = llmRequest(settings, key, prompt);
		const res = await requestUrl({ url: req.url, method: req.method, headers: req.headers, body: req.body, throw: false });
		if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`);
		const parsed = parseNaming(answerText(settings.provider, res.json), this.current?.clusters.map((c) => c.id) ?? []);
		for (const r of parsed.rejected) this.deps.log.debug(`language model: entry rejected (${r.reason})`);
		return parsed;
	}

	/** Records the user's decision on a suggested link; it is never suggested again. */
	async judge(a: string, b: string, verdict: Verdict): Promise<void> {
		const [x, y] = a <= b ? [a, b] : [b, a];
		const judged = this.deps.settings().judged.filter((j) => !(j.a === x && j.b === y));
		await this.deps.saveJudged([...judged, { a: x, b: y, verdict }]);
		if (this.current) {
			const key = pairKey(x, y);
			this.current.suggestions.items = this.current.suggestions.items.filter((s) => pairKey(s.a, s.b) !== key);
		}
		this.set({});
	}

	/** Links note `a` to note `b`: a link on a new line at the end of `a`, in the user's link format. */
	async link(a: string, b: string): Promise<void> {
		const { app } = this.deps;
		const from = app.vault.getFileByPath(a);
		const to = app.vault.getFileByPath(b);
		if (!(from instanceof TFile) || !(to instanceof TFile)) throw new Error('Note not found');
		const text = app.fileManager.generateMarkdownLink(to, from.path);
		await app.vault.process(from, (content) => `${content.replace(/\s*$/, '')}\n\n${text}\n`);
		await this.judge(a, b, 'linked');
	}

	/** Start of a note's text (as analysed), for its card. */
	excerpt(id: string, max = 280): string {
		const text = this.texts.get(id) ?? '';
		const body = text.slice(text.indexOf('\n') + 1).trim();
		return body.length > max ? `${body.slice(0, max).replace(/\s+\S*$/, '')}…` : body;
	}

	/** Relevance centile of each note on the interest axes (best axis). */
	async relevance(): Promise<Map<string, number>> {
		const axes = await this.axes();
		const scored = scoreAxes(this.vectors(), axes);
		return new Map([...scored.notes].map(([id, n]) => [id, n.relevanceCentile]));
	}

	private structureCache: { result: AnalysisResult; report: StructureReport } | null = null;

	/** Compares the clusters with links, folders and tags (computed once per analysis). */
	async structure(): Promise<StructureReport | null> {
		const result = this.current;
		if (!result || result.skipped) return null;
		if (this.structureCache?.result === result) return this.structureCache.report;
		const ids = [...result.notes.keys()];
		const index = new Map(ids.map((id, i) => [id, i]));
		const links: [number, number][] = [];
		for (const e of collectRelations(readNotes(this.deps.app).filter((n) => index.has(n.path)), linkResolver(this.deps.app)).edges) {
			if (e.kind === 'unresolved') continue;
			const a = index.get(e.from);
			const b = index.get(e.to);
			if (a !== undefined && b !== undefined && a !== b) links.push([a, b]);
		}
		const facts = this.facts();
		const client = await this.engineClient();
		const { report } = await client.structure(
			{
				ids,
				semantic: ids.map((id) => result.notes.get(id)!.cluster),
				links,
				folders: ids.map((id) => facts.get(id)?.folder ?? ''),
				tags: categoryValues('tag', ids, { result, facts, now: Date.now() }),
				knn: { k: result.knn.k, neighbours: result.knn.neighbours },
			},
			{ seed: 1 },
		);
		this.structureCache = { result, report };
		return report;
	}

	/** Words both notes contain, rarest first. */
	sharedWords(a: string, b: string, max = 6): string[] {
		return sharedWords(this.texts.get(a) ?? '', this.texts.get(b) ?? '', this.docFreq, this.texts.size, max);
	}

	/** Folder, tags, date, modification time and link degree of each analysed note. */
	facts(): Map<string, NoteFacts> {
		const { app } = this.deps;
		const dates = this.dates();
		const ids = [...(this.current?.notes.keys() ?? [])];
		const degree = new Map<string, Set<string>>(ids.map((id) => [id, new Set<string>()]));
		for (const [source, targets] of Object.entries(app.metadataCache.resolvedLinks)) {
			for (const target of Object.keys(targets)) {
				if (source === target) continue;
				degree.get(source)?.add(target);
				degree.get(target)?.add(source);
			}
		}
		const out = new Map<string, NoteFacts>();
		for (const id of ids) {
			const file = app.vault.getFileByPath(id);
			out.set(id, {
				folder: file?.parent?.path === '/' ? '' : (file?.parent?.path ?? ''),
				tags: this.tagsOf(id).map((t) => t.replace(/^#/, '')),
				date: dates.get(id),
				modified: file?.stat.mtime ?? Number.NaN,
				degree: degree.get(id)?.size ?? 0,
			});
		}
		return out;
	}

	/** Date of each analysed note, from the chosen source. */
	dates(source: DateSource = this.deps.settings().dateSource, property: string = this.deps.indexSettings().dateProperty): Map<string, number> {
		const { app } = this.deps;
		const out = new Map<string, number>();
		for (const id of this.current?.notes.keys() ?? []) {
			const file = app.vault.getFileByPath(id);
			if (!(file instanceof TFile)) continue;
			const t = dateFromSource(source, property, file.stat, source === 'property' && property ? app.metadataCache.getFileCache(file)?.frontmatter : undefined);
			if (t !== undefined) out.set(id, t);
		}
		return out;
	}

	/** Tags of a note (for the cluster lists). */
	tagsOf(id: string): string[] {
		const file = this.deps.app.vault.getFileByPath(id);
		const cache = file ? this.deps.app.metadataCache.getFileCache(file) : null;
		return cache ? (getAllTags(cache) ?? []) : [];
	}

	/** Note vectors by id. */
	vectors(): Map<string, Float32Array> {
		const { ids, vectors, dims } = this.deps.index.noteVectors();
		return new Map(ids.map((id, i) => [id, vectors.subarray(i * dims, (i + 1) * dims)]));
	}

	/** The interest axes, embedded by the model (each text once). */
	async axes(): Promise<Axis[]> {
		for (;;) {
			const revision = this.deps.index.revision();
			if (this.axisRevision !== revision) {
				this.axisCache.clear();
				this.axisRevision = revision;
			}
			const out: Axis[] = [];
			const seen = new Set<string>();
			for (const axis of this.deps.settings().axes) {
				// An axis without a name is being written; two axes with the same name are one.
				if (axis.name === '' || seen.has(axis.name)) continue;
				seen.add(axis.name);
				const text = axis.description.trim() === '' ? axis.name : `${axis.name}. ${axis.description}`;
				const vector = this.axisCache.get(text) ?? await this.deps.index.embedText(text);
				if (revision !== this.deps.index.revision()) break;
				this.axisCache.set(text, vector);
				out.push({ id: axis.name, vector });
			}
			if (revision === this.deps.index.revision()) return out;
		}
	}

	/** Forgets the result (after the data was cleared). */
	reset(): void {
		this.current = null;
		this.analysedRevision = -1;
		this.axisCache.clear();
		this.axisRevision = -1;
		this.set({ phase: 'idle', message: '', ms: 0, at: 0 });
	}

	stop(): void {
		this.stopped = true;
		if (this.shareTimer !== null) window.clearTimeout(this.shareTimer);
		this.shareTimer = null;
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.timer = null;
		this.client?.terminate();
		this.client = null;
		if (this.workerUrl) URL.revokeObjectURL(this.workerUrl);
		this.workerUrl = null;
	}
}
