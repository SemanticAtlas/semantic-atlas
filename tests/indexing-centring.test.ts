import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Platform, TFile, type App } from 'obsidian';
import type { EmbeddedNote, NoteInput, NoteRecord } from '@semanticatlas/core';
import { DEFAULT_SETTINGS } from '../src/settings/schema';
import { settingsHash } from '../src/indexing/plan';
import { encodeSnapshot } from '../src/indexing/snapshot';
import { IndexingService } from '../src/indexing/service';
import { AnalysisService, type AnalysisDeps } from '../src/analysis/service';
import { CLIPSTRAL_ID } from '../src/indexing/clipstral-model';
import type { DesktopProvider } from '../src/indexing/desktop-provider';
import type { WorkerLike } from '@semanticatlas/core';

beforeEach(() => { vi.stubGlobal('window', globalThis); });

const mocks = vi.hoisted(() => ({
	modelStore: vi.fn(),
	indexStore: vi.fn(),
	embedQuery: vi.fn(async () => {
		const result = new Float32Array(384);
		result[0] = 1;
		return result;
	}),
	embedNotes: vi.fn(),
}));
vi.mock('@semanticatlas/core', async (importOriginal) => ({
	...await importOriginal<typeof import('@semanticatlas/core')>(),
	openModelStore: mocks.modelStore,
	openIndexStore: mocks.indexStore,
	EmbeddingClient: class {
		init = async () => ({ threads: 0 });
		embedQuery = mocks.embedQuery;
		embedNotes = mocks.embedNotes;
		terminate = () => {};
	},
}));
vi.mock('@semanticatlas/engine/embed.wasm', () => ({ default: new Uint8Array() }));

const logger = { debug: vi.fn(), warn: vi.fn(), error: vi.fn() };
const vector = (a: number, b: number): Float32Array => {
	const result = new Float32Array(384);
	result[0] = a;
	result[1] = b;
	return result;
};

describe('related note filtering', () => {
	it('filters candidates before selecting the top results', async () => {
		const settings = { ...DEFAULT_SETTINGS.index, centring: false };
		const files = encodeSnapshot(
			{ format: 1, modelId: settings.model, modelSha256: 'x', settingsHash: 'x', dims: 384, createdAt: 1 },
			[{ id: 'source.md', hash: 'x', vector: vector(1, 0) }, { id: 'excluded.md', hash: 'x', vector: vector(0.99, 0.1) }, { id: 'allowed.md', hash: 'x', vector: vector(0.8, 0.6) }],
		);
		const texts = new Map(files.map((file) => [`${settings.shareFolder}/${file.name}`, file.text]));
		const app = { vault: { getMarkdownFiles: () => [], adapter: { exists: async (path: string) => texts.has(path), read: async (path: string) => texts.get(path)! } } } as unknown as App;
		const service = new IndexingService(app, () => settings, logger);
		await service.start();
		expect(service.related('source.md', 1, (id) => id !== 'excluded.md').map((hit) => hit.id)).toEqual(['allowed.md']);
		expect(service.relatedFromVector(vector(1, 0), 'source.md', 1, (id) => id !== 'excluded.md').map((hit) => hit.id)).toEqual(['allowed.md']);
		await service.stop();
	});
});

describe('centring in a shared index', () => {
	it('recognises a Clipstral snapshot on mobile without starting a local model', async () => {
		const settings = { ...DEFAULT_SETTINGS.index, model: CLIPSTRAL_ID };
		const vector = new Float32Array(1024);
		vector[0] = 1;
		const files = encodeSnapshot(
			{ format: 1, modelId: CLIPSTRAL_ID, modelSha256: 'x', settingsHash: 'x', dims: 1024, createdAt: 1 },
			[{ id: 'public.md', hash: 'x', vector }],
		);
		const texts = new Map(files.map((file) => [`${settings.shareFolder}/${file.name}`, file.text]));
		const app = { vault: { getMarkdownFiles: () => [], adapter: { exists: async (path: string) => texts.has(path), read: async (path: string) => texts.get(path)! } } } as unknown as App;
		const service = new IndexingService(app, () => settings, logger);
		await service.start();
		expect(service.isReadOnly()).toBe(true);
		expect(service.model.id).toBe(CLIPSTRAL_ID);
		expect(service.noteVectors().vectors).toHaveLength(1024);
		await service.stop();
	});

	it('rebuilds snapshot vectors from raw data without changing the indexing hash', async () => {
		const settings = { ...DEFAULT_SETTINGS.index };
		const source = [vector(0.8, 0.6), vector(0.6, 0.8)];
		const files = encodeSnapshot(
			{ format: 1, modelId: settings.model, modelSha256: 'x', settingsHash: 'x', dims: 384, createdAt: 1 },
			source.map((v, i) => ({ id: `${i}.md`, hash: 'x', vector: v })),
		);
		const texts = new Map(files.map((file) => [`${settings.shareFolder}/${file.name}`, file.text]));
		const app = { vault: { adapter: { exists: async (path: string) => texts.has(path), read: async (path: string) => texts.get(path)! }, getMarkdownFiles: () => [] } } as unknown as App;
		const service = new IndexingService(app, () => settings, logger);
		await service.start();
		expect(service.isReadOnly()).toBe(true);
		const centred = service.noteVectors().vectors.slice(0, 384);
		const revision = service.revision();
		const hash = settingsHash(settings, 'model');
		const changed = vi.fn();
		service.onChange(changed);
		settings.centring = false;
		service.centringChanged();
		const raw = service.noteVectors().vectors.slice(0, 384);
		expect(raw[0]).toBeCloseTo(source[0]![0]!, 2);
		expect(raw[1]).toBeCloseTo(source[0]![1]!, 2);
		expect(centred[1]).toBeLessThan(0);
		expect(service.revision()).toBeGreaterThan(revision);
		expect(settingsHash(settings, 'model')).toBe(hash);
		expect(changed).toHaveBeenCalled();
		settings.centring = true;
		service.centringChanged();
		expect(service.noteVectors().vectors.slice(0, 384)).toEqual(centred);
		await service.stop();
	});

	it('detects the languages of a shared index in the background with one revision, so the analysis is not restarted for each note', async () => {
		const settings = { ...DEFAULT_SETTINGS.index };
		const notes = [
			{ id: 'fr.md', text: 'Le chat est sur la table et il dort dans la maison avec les enfants.' },
			{ id: 'en.md', text: 'The cat is on the table and it sleeps in the house with the children.' },
			{ id: 'de.md', text: 'Die Katze ist auf dem Tisch und schläft im Haus mit den Kindern.' },
		];
		const files = encodeSnapshot(
			{ format: 1, modelId: settings.model, modelSha256: 'x', settingsHash: 'x', dims: 384, createdAt: 1 },
			notes.map((n, i) => ({ id: n.id, hash: 'x', vector: vector(1, i) })),
		);
		const texts = new Map(files.map((file) => [`${settings.shareFolder}/${file.name}`, file.text]));
		let open!: () => void;
		const gate = new Promise<void>((resolve) => { open = resolve; });
		const mdFiles = notes.map((n) => ({ path: n.id, basename: n.id.slice(0, -3) }));
		const app = {
			vault: {
				getMarkdownFiles: () => mdFiles,
				cachedRead: async (file: { path: string }) => { await gate; return notes.find((n) => n.id === file.path)!.text; },
				adapter: { exists: async (path: string) => texts.has(path), read: async (path: string) => texts.get(path)! },
			},
		} as unknown as App;
		const service = new IndexingService(app, () => settings, logger);
		await service.start();
		expect(service.isReadOnly()).toBe(true);
		const before = service.revision();
		const changed = vi.fn();
		service.onChange(changed);
		open();
		await vi.waitFor(() => expect(changed).toHaveBeenCalled());
		expect(service.revision()).toBe(before + 1);
		await service.stop();
	});

	describe('Clipstral setup', () => {
		it('terminates a provider worker that starts after cancellation', async () => {
			const wasMobile = Platform.isMobile;
			Platform.isMobile = false;
			const local = new Map<string, unknown>();
			const app = {
				loadLocalStorage: (key: string) => local.get(key) ?? null,
				saveLocalStorage: (key: string, value: unknown) => local.set(key, value),
				vault: { adapter: { exists: async () => false } },
			} as unknown as App;
			const settings = { ...DEFAULT_SETTINGS.index, enabled: true, model: CLIPSTRAL_ID };
			const service = new IndexingService(app, () => settings, logger);
			const terminate = vi.fn();
			const worker = { terminate } as unknown as WorkerLike;
			let release!: (worker: WorkerLike) => void;
			const start = vi.fn(() => new Promise<WorkerLike>((resolve) => { release = resolve; }));
			const provider: DesktopProvider = { version: 1, id: CLIPSTRAL_ID, configured: () => true, start, configure: () => {} };
			try {
				await service.useChosenModel();
				expect(await service.hasModel()).toBe(false);
				expect(service.registerProvider(provider)).toBe(true);
				expect(await service.hasModel()).toBe(true);
				const starting = service.start();
				await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
				await service.stop();
				release(worker);
				await starting;
				expect(terminate).toHaveBeenCalledOnce();
			} finally {
				Platform.isMobile = wasMobile;
				await service.stop();
			}
		});

		it('withdraws a starting provider without deleting the local index and accepts a replacement', async () => {
			const wasMobile = Platform.isMobile;
			Platform.isMobile = false;
			const app = { vault: { adapter: { exists: async () => false } } } as unknown as App;
			const settings = { ...DEFAULT_SETTINGS.index, enabled: true, model: CLIPSTRAL_ID };
			const service = new IndexingService(app, () => settings, logger);
			const terminate = vi.fn();
			let release!: (worker: WorkerLike) => void;
			const start = vi.fn(() => new Promise<WorkerLike>((resolve) => { release = resolve; }));
			const provider: DesktopProvider = { version: 1, id: CLIPSTRAL_ID, configured: () => true, start, configure: () => {} };
			try {
				await service.useChosenModel();
				service.registerProvider(provider);
				const starting = service.start();
				await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
				const withdrawing = service.withdrawProvider(provider);
				expect(service.getState().phase).toBe('no-model');
				expect(await service.hasModel()).toBe(false);
				expect(service.registerProvider(provider)).toBe(true);
				await withdrawing;
				expect(service.provider()).toBe(provider);
				release({ terminate } as unknown as WorkerLike);
				await starting;
				expect(terminate).toHaveBeenCalledOnce();
				expect(await service.hasModel()).toBe(true);
			} finally {
				Platform.isMobile = wasMobile;
				await service.stop();
			}
		});

		it('does not apply an old snapshot after a provider starts', async () => {
			const wasMobile = Platform.isMobile;
			Platform.isMobile = false;
			const settings = { ...DEFAULT_SETTINGS.index, enabled: true, model: CLIPSTRAL_ID };
			const vector = new Float32Array(1024);
			vector[0] = 1;
			const files = encodeSnapshot(
				{ format: 1, modelId: CLIPSTRAL_ID, modelSha256: 'x', settingsHash: 'x', dims: 1024, createdAt: 1 },
				[{ id: 'public.md', hash: 'x', vector }],
			);
			const texts = new Map(files.map((file) => [`${settings.shareFolder}/${file.name}`, file.text]));
			let releaseRead!: (value: string) => void;
			const read = vi.fn((path: string) => path.endsWith('manifest.json')
				? new Promise<string>((resolve) => { releaseRead = resolve; })
				: Promise.resolve(texts.get(path)!));
			const app = { vault: { adapter: { exists: async (path: string) => texts.has(path), read }, getMarkdownFiles: () => [] } } as unknown as App;
			const service = new IndexingService(app, () => settings, logger);
			let releaseWorker!: (worker: WorkerLike) => void;
			const start = vi.fn(() => new Promise<WorkerLike>((resolve) => { releaseWorker = resolve; }));
			const provider: DesktopProvider = { version: 1, id: CLIPSTRAL_ID, configured: () => true, start, configure: () => {} };
			try {
				const old = service.start();
				await vi.waitFor(() => expect(read).toHaveBeenCalled());
				service.registerProvider(provider);
				const current = service.start();
				await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
				const manifest = files.find((file) => file.name.endsWith('manifest.json'))!;
				releaseRead(manifest.text);
				await old;
				expect(service.isReadOnly()).toBe(false);
				expect(service.getState().phase).toBe('loading');
				await service.stop();
				releaseWorker({ terminate: vi.fn() } as unknown as WorkerLike);
				await current;
			} finally {
				Platform.isMobile = wasMobile;
				await service.stop();
			}
		});
	});
});

describe('centring with a local model', () => {
	it('uses the same mode for notes, passages and queries without embedding stored notes again', async () => {
		const { MODELS, INDEX_FORMAT_VERSION } = await import('@semanticatlas/core');
		const settings = { ...DEFAULT_SETTINGS.index, enabled: true, onMobile: true };
		const spec = MODELS[settings.model as keyof typeof MODELS];
		const records = [vector(0.8, 0.6), vector(0.6, 0.8)].map((v, i) => ({
			id: `${i}.md`, hash: 'x', title: `Note ${i}`, vector: v,
			chunks: [{ start: 0, end: 4, headings: [], tokens: 1, vector: v }], lang: null,
		}));
		const store = {
			meta: async () => ({ formatVersion: INDEX_FORMAT_VERSION, modelId: spec.id, settingsHash: settingsHash(settings, spec.assets.weights.sha256) }),
			allNotes: async () => records, hashes: async () => new Map(), clear: vi.fn(), close: vi.fn(),
		};
		mocks.indexStore.mockResolvedValue(store);
		mocks.modelStore.mockResolvedValue({
			listFiles: async () => Object.values(spec.assets).map((asset) => ({ sha256: asset.sha256 })),
			getFile: async () => new Uint8Array([0]), close: vi.fn(),
		});
		const app = {
			vault: { getMarkdownFiles: () => [], adapter: { exists: async () => false } },
			workspace: { getActiveFile: () => null }, loadLocalStorage: () => 'vault',
		} as unknown as App;
		vi.stubGlobal('Worker', class {});
		try {
			const index = new IndexingService(app, () => settings, logger);
			await index.start();
			await vi.waitFor(() => expect(index.getState()).toMatchObject({ phase: 'ready', message: '' }));
			const centredQuery = await index.embedText('query');
			const centredPassage = (await index.searchPassages('query', 2))[0]!;
			expect((await index.search('query', 2))[0]!.id).toBe('0.md');
			expect(centredQuery[1]).toBeLessThan(0);
			settings.centring = false;
			index.centringChanged();
			expect(await index.embedText('query')).toEqual(vector(1, 0));
			expect(index.noteVectors().vectors.slice(0, 384)).toEqual(records[0]!.vector);
			const rawPassage = (await index.searchPassages('query', 2))[0]!;
			expect(rawPassage.id).toBe('0.md');
			expect(rawPassage.score).toBeCloseTo(0.8, 5);
			expect(rawPassage.score).not.toBeCloseTo(centredPassage.score, 2);
			expect((await index.search('query', 2))[0]!.id).toBe('0.md');
			expect(mocks.embedNotes).not.toHaveBeenCalled();
			expect(store.clear).not.toHaveBeenCalled();
			await index.stop();
		} finally {
			vi.unstubAllGlobals();
		}
	});
});

describe('indexing progress and performance changes', () => {
	it('resumes saved batches after stopping and includes unchanged notes in progress', async () => {
		const { MODELS, INDEX_FORMAT_VERSION } = await import('@semanticatlas/core');
		const settings = { ...DEFAULT_SETTINGS.index, enabled: true, onMobile: true };
		const spec = MODELS[settings.model as keyof typeof MODELS];
		const files = Array.from({ length: 6 }, (_, i) => Object.assign(new TFile(), {
			path: `${i}.md`, basename: String(i), extension: 'md', parent: null, stat: { ctime: 1, mtime: 1 },
		}));
		const records = new Map<string, NoteRecord>();
		const store = {
			meta: async () => ({ formatVersion: INDEX_FORMAT_VERSION, modelId: spec.id, settingsHash: settingsHash(settings, spec.assets.weights.sha256) }),
			allNotes: async () => [...records.values()], hashes: async () => new Map([...records].map(([id, record]) => [id, record.hash])),
			putNotes: async (items: NoteRecord[]) => { for (const item of items) records.set(item.id, item); },
			deleteNotes: async (ids: string[]) => { for (const id of ids) records.delete(id); },
			clear: vi.fn(), close: vi.fn(),
		};
		mocks.indexStore.mockResolvedValue(store);
		mocks.modelStore.mockResolvedValue({
			listFiles: async () => Object.values(spec.assets).map((asset) => ({ sha256: asset.sha256 })),
			getFile: async () => new Uint8Array([0]), close: vi.fn(),
		});
		const local = new Map<string, unknown>([['semantic-atlas-vault-key', 'vault']]);
		const app = {
			vault: {
				configDir: '.obsidian', getMarkdownFiles: () => files, getFileByPath: (path: string) => files.find((file) => file.path === path) ?? null,
				cachedRead: async (file: TFile) => `Public note ${file.path}`, adapter: { exists: async () => false },
			},
			metadataCache: { getFileCache: () => null }, workspace: { getActiveFile: () => null },
			loadLocalStorage: (key: string) => local.get(key), saveLocalStorage: (key: string, value: unknown) => local.set(key, value),
		} as unknown as App;
		let release!: () => void;
		const gate = new Promise<void>((resolve) => { release = resolve; });
		let calls = 0;
		mocks.embedNotes.mockReset().mockImplementation(async (inputs: NoteInput[], onNote: (note: EmbeddedNote) => void) => {
			const secondBatch = ++calls === 2;
			for (let i = 0; i < inputs.length; i++) {
				onNote({ id: inputs[i]!.id, vector: vector(1, 0), chunks: [], truncatedChunks: 0 });
				if (secondBatch && i === 0) await gate;
			}
		});
		vi.stubGlobal('Worker', class {});
		const first = new IndexingService(app, () => settings, logger);
		const second = new IndexingService(app, () => settings, logger);
		try {
			await first.start();
			await vi.waitFor(() => expect(mocks.embedNotes).toHaveBeenCalledTimes(2));
			expect(records.size).toBe(4);
			expect(first.getState()).toMatchObject({ done: 4, total: 6, batch: { processed: 1, total: 2 } });
			await first.stop();
			expect(first.indexHistory()[0]).toMatchObject({ indexed: 4, failed: 0, indexedTotal: 4, status: 'interrupted' });
			release();
			await vi.waitFor(() => expect(first.getState().indexedNotes).toBe(4));
			mocks.embedNotes.mockClear();
			const seen: { done: number; total: number }[] = [];
			second.onChange((state) => { if (state.phase === 'indexing') seen.push({ done: state.done, total: state.total }); });
			await second.start();
			await vi.waitFor(() => expect(second.getState().phase).toBe('ready'));
			expect(mocks.embedNotes).toHaveBeenCalledTimes(1);
			const inputs = mocks.embedNotes.mock.calls[0]![0] as NoteInput[];
			expect(inputs.map((input) => input.id)).toEqual(['4.md', '5.md']);
			expect(seen).toContainEqual({ done: 4, total: 6 });
			expect(records.size).toBe(6);
			expect(second.indexHistory().map((run) => [run.indexed, run.indexedTotal, run.status])).toEqual([[2, 6, 'completed'], [4, 4, 'interrupted']]);
			expect(store.clear).not.toHaveBeenCalled();
		} finally {
			release();
			await first.stop();
			await second.stop();
			mocks.embedNotes.mockReset();
			vi.unstubAllGlobals();
		}
	});

	it('counts distinct queued notes and defers a preset restart until the active batch finishes', async () => {
		const { MODELS, INDEX_FORMAT_VERSION } = await import('@semanticatlas/core');
		const settings = { ...DEFAULT_SETTINGS.index, enabled: true, onMobile: true };
		const spec = MODELS[settings.model as keyof typeof MODELS];
		const note = (path: string) => Object.assign(new TFile(), {
			path, basename: path.replace('.md', ''), extension: 'md', parent: null, stat: { ctime: 1, mtime: 1 },
		});
		const a = note('a.md'), b = note('b.md');
		const records = new Map<string, NoteRecord>();
		const store = {
			meta: async () => ({ formatVersion: INDEX_FORMAT_VERSION, modelId: spec.id, settingsHash: settingsHash(settings, spec.assets.weights.sha256) }),
			allNotes: async () => [...records.values()], hashes: async () => new Map([...records].map(([id, r]) => [id, r.hash])),
			putNotes: async (items: NoteRecord[]) => { for (const item of items) records.set(item.id, item); },
			deleteNotes: async (ids: string[]) => { for (const id of ids) records.delete(id); },
			clear: vi.fn(), close: vi.fn(),
		};
		mocks.indexStore.mockResolvedValue(store);
		mocks.modelStore.mockResolvedValue({
			listFiles: async () => Object.values(spec.assets).map((asset) => ({ sha256: asset.sha256 })),
			getFile: async () => new Uint8Array([0]), close: vi.fn(),
		});
		let release!: () => void;
		const gate = new Promise<void>((resolve) => { release = resolve; });
		mocks.embedNotes.mockReset().mockImplementation(async (inputs: NoteInput[], onNote: (note: EmbeddedNote) => void) => {
			await gate;
			for (const input of inputs) onNote({ id: input.id, vector: vector(1, 0), chunks: [], truncatedChunks: 0 });
		});
		const app = {
			vault: {
				configDir: '.obsidian', getMarkdownFiles: () => [a], getFileByPath: (path: string) => path === a.path ? a : path === b.path ? b : null,
				cachedRead: async () => 'A note about plants.', adapter: { exists: async () => false },
			},
			metadataCache: { getFileCache: () => null }, workspace: { getActiveFile: () => null }, loadLocalStorage: () => 'vault',
		} as unknown as App;
		vi.stubGlobal('Worker', class {});
		vi.stubGlobal('window', globalThis);
		const index = new IndexingService(app, () => settings, logger);
		try {
			const phases: string[] = [];
			index.onChange((state) => phases.push(state.phase));
			await index.start();
			await vi.waitFor(() => expect(mocks.embedNotes).toHaveBeenCalledTimes(1));
			expect(phases).toContain('scanning');
			expect(index.getState()).toMatchObject({ phase: 'indexing', done: 0, total: 1 });
			index.enqueue(b.path);
			index.enqueue(b.path);
			expect(index.getState().total).toBe(2);
			await index.remove(b.path);
			expect(index.getState().total).toBe(1);
			const restart = vi.spyOn(index, 'start');
			index.restartForPerformance();
			await new Promise((resolve) => setTimeout(resolve, 20));
			expect(restart).not.toHaveBeenCalled();
			release();
			await vi.waitFor(() => expect(restart).toHaveBeenCalledTimes(1));
			await vi.waitFor(() => expect(index.getState().phase).toBe('ready'));
			expect(mocks.embedNotes).toHaveBeenCalledTimes(1);
			expect(store.clear).not.toHaveBeenCalled();
		} finally {
			release();
			await index.stop();
			mocks.embedNotes.mockReset();
			vi.unstubAllGlobals();
		}
	});
});

describe('interest axes', () => {
	it('invalidates cached axes when the vector revision changes', async () => {
		let revision = 1;
		const embedText = vi.fn(async () => vector(revision, 0));
		const index = { revision: () => revision, embedText };
		const analysis = new AnalysisService({ index, settings: () => ({ ...DEFAULT_SETTINGS.analysis, axes: [{ name: 'Plants', description: '' }] }) } as unknown as AnalysisDeps);
		expect((await analysis.axes())[0]!.vector[0]).toBe(1);
		await analysis.axes();
		expect(embedText).toHaveBeenCalledTimes(1);
		revision = 2;
		expect((await analysis.axes())[0]!.vector[0]).toBe(2);
		expect(embedText).toHaveBeenCalledTimes(2);
	});

	it('restarts all axes when a revision changes during embedding', async () => {
		let revision = 1;
		const embedText = vi.fn(async (text: string) => {
			if (text === 'B' && revision === 1) revision = 2;
			return vector(revision, 0);
		});
		const index = { revision: () => revision, embedText };
		const axes = [{ name: 'A', description: '' }, { name: 'B', description: '' }];
		const analysis = new AnalysisService({ index, settings: () => ({ ...DEFAULT_SETTINGS.analysis, axes }) } as unknown as AnalysisDeps);
		expect((await analysis.axes()).map((axis) => axis.vector[0])).toEqual([2, 2]);
		expect(embedText).toHaveBeenCalledTimes(4);
	});
});

describe('index generation safety', () => {
	it('finishes the current batch with its original settings, then switches indexes without clearing', async () => {
		const { MODELS, INDEX_FORMAT_VERSION } = await import('@semanticatlas/core');
		const settings = { ...DEFAULT_SETTINGS.index, enabled: true, onMobile: true };
		const spec = MODELS[settings.model as keyof typeof MODELS];
		const originalHash = settingsHash(settings, spec.assets.weights.sha256);
		const files = Array.from({ length: 5 }, (_, i) => Object.assign(new TFile(), {
			path: `${i}.md`, basename: String(i), extension: 'md', parent: null, stat: { ctime: 1, mtime: 1 },
		}));
		const databases = new Map<string, { meta: import('@semanticatlas/core').IndexMeta | null; notes: Map<string, NoteRecord> }>();
		databases.set('vault', { meta: { formatVersion: INDEX_FORMAT_VERSION, modelId: spec.id, modelSha256: spec.assets.weights.sha256, settingsHash: originalHash }, notes: new Map() });
		const clear = vi.fn();
		mocks.indexStore.mockReset().mockImplementation(async (key: string) => {
			let data = databases.get(key);
			if (!data) { data = { meta: null, notes: new Map() }; databases.set(key, data); }
			const db = data;
			return {
				meta: async () => db.meta, setMeta: async (meta: import('@semanticatlas/core').IndexMeta) => { db.meta = meta; },
				hashes: async () => new Map([...db.notes].map(([id, record]) => [id, record.hash])), analysis: async () => null,
				allNotes: async () => [...db.notes.values()], putNotes: async (records: NoteRecord[]) => { for (const record of records) db.notes.set(record.id, record); },
				deleteNotes: async (ids: string[]) => { for (const id of ids) db.notes.delete(id); }, close: vi.fn(), clear,
			};
		});
		mocks.modelStore.mockResolvedValue({ listFiles: async () => Object.values(spec.assets).map((asset) => ({ sha256: asset.sha256 })), getFile: async () => new Uint8Array([0]), close: vi.fn() });
		const local = new Map<string, unknown>([['semantic-atlas-vault-key', 'vault']]);
		const app = {
			vault: { configDir: '.obsidian', getMarkdownFiles: () => files, getFileByPath: (path: string) => files.find((f) => f.path === path), cachedRead: async () => 'A public note.', adapter: { exists: async () => false } },
			metadataCache: { getFileCache: () => null }, workspace: { getActiveFile: () => null },
			loadLocalStorage: (key: string) => local.get(key), saveLocalStorage: (key: string, value: unknown) => local.set(key, value),
		} as unknown as App;
		let release!: () => void;
		const gate = new Promise<void>((resolve) => { release = resolve; });
		let calls = 0;
		mocks.embedNotes.mockReset().mockImplementation(async (inputs: NoteInput[], onNote: (note: EmbeddedNote) => void) => {
			if (++calls === 1) await gate;
			for (const input of inputs) onNote({ id: input.id, vector: vector(1, 0), chunks: [], truncatedChunks: 0 });
		});
		vi.stubGlobal('Worker', class {});
		const index = new IndexingService(app, () => settings, logger);
		try {
			await index.start();
			await vi.waitFor(() => expect(mocks.embedNotes).toHaveBeenCalledTimes(1));
			settings.titleWeight = 0.7;
			index.restartForConfiguration();
			expect(databases.size).toBe(1);
			release();
			await vi.waitFor(() => expect([...databases.values()].some((db) => db.meta?.settingsHash === settingsHash(settings, spec.assets.weights.sha256) && db.notes.size === 5)).toBe(true));
			expect(databases.get('vault')?.notes.size).toBe(4);
			expect(databases.get('vault')?.meta?.settingsHash).toBe(originalHash);
			expect(clear).not.toHaveBeenCalled();
		} finally {
			release(); await index.stop(); mocks.embedNotes.mockReset(); vi.unstubAllGlobals();
		}
	});

	it('ignores a late result from an earlier run after a restart', async () => {
		const { MODELS, INDEX_FORMAT_VERSION } = await import('@semanticatlas/core');
		const settings = { ...DEFAULT_SETTINGS.index, enabled: true, onMobile: true };
		const spec = MODELS[settings.model as keyof typeof MODELS];
		const file = Object.assign(new TFile(), { path: 'a.md', basename: 'a', extension: 'md', parent: null, stat: { ctime: 1, mtime: 1 } });
		const records = new Map<string, NoteRecord>();
		const put = vi.fn(async (items: NoteRecord[]) => { for (const item of items) records.set(item.id, item); });
		const store = { meta: async () => ({ formatVersion: INDEX_FORMAT_VERSION, modelId: spec.id, settingsHash: settingsHash(settings, spec.assets.weights.sha256) }), hashes: async () => new Map([...records].map(([id, r]) => [id, r.hash])), allNotes: async () => [...records.values()], putNotes: put, deleteNotes: vi.fn(), close: vi.fn(), clear: vi.fn() };
		mocks.indexStore.mockReset().mockResolvedValue(store);
		mocks.modelStore.mockResolvedValue({ listFiles: async () => Object.values(spec.assets).map((asset) => ({ sha256: asset.sha256 })), getFile: async () => new Uint8Array([0]), close: vi.fn() });
		const app = { vault: { configDir: '.obsidian', getMarkdownFiles: () => [file], getFileByPath: () => file, cachedRead: async () => 'A public note.', adapter: { exists: async () => false } }, metadataCache: { getFileCache: () => null }, workspace: { getActiveFile: () => null }, loadLocalStorage: () => 'vault' } as unknown as App;
		let release!: () => void;
		const gate = new Promise<void>((resolve) => { release = resolve; });
		let calls = 0;
		mocks.embedNotes.mockReset().mockImplementation(async (inputs: NoteInput[], onNote: (note: EmbeddedNote) => void) => {
			const run = ++calls;
			if (run === 1) await gate;
			for (const input of inputs) onNote({ id: input.id, vector: vector(run, 0), chunks: [], truncatedChunks: 0 });
		});
		vi.stubGlobal('Worker', class {});
		const index = new IndexingService(app, () => settings, logger);
		try {
			await index.start();
			await vi.waitFor(() => expect(mocks.embedNotes).toHaveBeenCalledTimes(1));
			await index.start();
			await vi.waitFor(() => expect(index.getState().phase).toBe('ready'));
			expect(records.get('a.md')?.vector[0]).toBe(2);
			release();
			await new Promise((resolve) => setTimeout(resolve, 20));
			expect(put).toHaveBeenCalledTimes(1);
			expect(records.get('a.md')?.vector[0]).toBe(2);
			expect(index.getState().phase).toBe('ready');
		} finally {
			release(); await index.stop(); mocks.embedNotes.mockReset(); vi.unstubAllGlobals();
		}
	});
});
