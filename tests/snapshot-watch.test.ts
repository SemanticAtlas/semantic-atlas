import { describe, expect, it } from 'vitest';
import { isSnapshotFile, mobileIndexNotice, reloadsSnapshot } from '../src/indexing/snapshot-watch';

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
