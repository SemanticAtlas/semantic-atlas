import { describe, expect, it } from 'vitest';
import { isSnapshotFile, mobileIndexNotice, progressSnapshotDue, reloadsSnapshot, snapshotInfo, snapshotWarnings } from '../src/indexing/snapshot-watch';

describe('snapshot shared by another device', () => {
	it('recognises the files of the snapshot folder only', () => {
		expect(isSnapshotFile('Semantic Atlas/manifest.json', 'Semantic Atlas')).toBe(true);
		expect(isSnapshotFile('Semantic Atlas/index-002.json', 'Semantic Atlas/')).toBe(true);
		expect(isSnapshotFile('Semantic Atlas/index-3f.safetensors', 'Semantic Atlas')).toBe(true);
		expect(isSnapshotFile('Semantic Atlas/index-zz.safetensors', 'Semantic Atlas')).toBe(false);
		expect(isSnapshotFile('Semantic Atlas/notes.md', 'Semantic Atlas')).toBe(false);
		expect(isSnapshotFile('Other/manifest.json', 'Semantic Atlas')).toBe(false);
		expect(isSnapshotFile('Semantic Atlas/sub/index-001.json', 'Semantic Atlas')).toBe(false);
	});

	it('reads it again only when no index of this device is running', () => {
		expect(reloadsSnapshot('off')).toBe(true);
		expect(reloadsSnapshot('no-model')).toBe(true);
		expect(reloadsSnapshot('snapshot')).toBe(true);
		for (const phase of ['loading', 'scanning', 'indexing', 'paused', 'ready', 'downloading', 'error']) expect(reloadsSnapshot(phase)).toBe(false);
	});

	it('tells a phone what it uses, what it waits for, or how to get an index', () => {
		expect(mobileIndexNotice({ loaded: true, notes: 13496, createdAt: 1, error: null })).toEqual({ key: 'index.mobileSnapshot', params: { n: 13496, date: new Date(1).toLocaleString() } });
		expect(mobileIndexNotice({ loaded: false, notes: 0, createdAt: null, error: 'The snapshot is incomplete (sync in progress?)' })).toEqual({ key: 'index.mobileSnapshotWaiting', params: { reason: 'The snapshot is incomplete (sync in progress?)' } });
		expect(mobileIndexNotice({ loaded: false, notes: 0, createdAt: null, error: null })).toEqual({ key: 'index.offMobile', params: {} });
	});
});

describe('snapshot written while indexing, and its state in the settings', () => {
	it('is written every ten minutes while a long indexing runs, when sharing is on', () => {
		expect(progressSnapshotDue({ share: true, readOnly: false, lastWrite: null, now: 0, startedAt: 0 })).toBe(false);
		expect(progressSnapshotDue({ share: true, readOnly: false, lastWrite: null, now: 10 * 60_000, startedAt: 0 })).toBe(true);
		expect(progressSnapshotDue({ share: true, readOnly: false, lastWrite: 5 * 60_000, now: 10 * 60_000, startedAt: 0 })).toBe(false);
		expect(progressSnapshotDue({ share: true, readOnly: false, lastWrite: 5 * 60_000, now: 15 * 60_000, startedAt: 0 })).toBe(true);
		expect(progressSnapshotDue({ share: false, readOnly: false, lastWrite: null, now: 60 * 60_000, startedAt: 0 })).toBe(false);
		expect(progressSnapshotDue({ share: true, readOnly: true, lastWrite: null, now: 60 * 60_000, startedAt: 0 })).toBe(false);
	});

	it('reads what a manifest says, whatever its format', () => {
		expect(snapshotInfo(null)).toBeNull();
		expect(snapshotInfo('{"format":1,"modelId":"qwen3","dims":512,"createdAt":5,"notes":13496,"shards":[]}')).toEqual({ format: 1, modelId: 'qwen3', createdAt: 5, notes: 13496, complete: true });
		expect(snapshotInfo('{"format":2,"modelId":"granite","dims":384,"createdAt":6,"notes":40,"complete":false,"buckets":[]}')).toEqual({ format: 2, modelId: 'granite', createdAt: 6, notes: 40, complete: false });
		expect(snapshotInfo('not json')).toBeNull();
	});

	it('warns when the snapshot in the vault does not match this computer', () => {
		const info = { format: 1 as const, modelId: 'qwen3', createdAt: 5, notes: 13496, complete: true };
		expect(snapshotWarnings(info, { share: false, modelId: 'granite' })).toEqual(['settings.shareState.off', 'settings.shareState.model', 'settings.shareState.format']);
		expect(snapshotWarnings({ ...info, format: 2, modelId: 'granite', complete: false }, { share: true, modelId: 'granite' })).toEqual(['settings.shareState.partial']);
		expect(snapshotWarnings({ ...info, format: 2, modelId: 'granite' }, { share: true, modelId: 'granite' })).toEqual([]);
		expect(snapshotWarnings(null, { share: true, modelId: 'granite' })).toEqual([]);
	});

	it('tells a phone that the snapshot it uses is partial', () => {
		expect(mobileIndexNotice({ loaded: true, notes: 900, createdAt: 1, error: null, complete: false }).key).toBe('index.mobileSnapshotPartial');
	});
});
