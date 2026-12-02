import { describe, expect, it } from 'vitest';
import { encodeSnapshot, type SnapshotFile } from '../src/indexing/snapshot';
import { readSnapshot, writeSnapshotFiles } from '../src/indexing/snapshot-io';

const folder = 'shared';
const path = (name: string): string => `${folder}/${name}`;
const files = (): SnapshotFile[] => encodeSnapshot(
	{ format: 1, modelId: 'test', modelSha256: 'sha', settingsHash: 'settings', dims: 2, createdAt: 1 },
	[{ id: 'a.md', hash: 'hash', vector: Float32Array.of(1, 0) }],
);
function storage(initial: Record<string, string> = {}) {
	const data = new Map(Object.entries(initial));
	const operations: string[] = [];
	return {
		data, operations,
		exists: async (name: string) => name === folder || data.has(name),
		read: async (name: string) => { operations.push(`read:${name}`); return data.get(name)!; },
		write: async (name: string, value: string) => { operations.push(`write:${name}`); data.set(name, value); },
		list: async () => ({ files: [...data.keys()] }),
		remove: async (name: string) => { operations.push(`remove:${name}`); data.delete(name); },
	};
}

describe('snapshot storage', () => {
	it('returns null when no manifest is available', async () => {
		expect(await readSnapshot(storage(), path)).toBeNull();
	});
	it('writes shards before the manifest, then cleans only obsolete shards', async () => {
		const adapter = storage({ 'shared/index-002.json': 'old', 'shared/other.json': 'keep' });
		await writeSnapshotFiles(adapter, folder, path, async () => {}, files());
		expect(adapter.operations).toEqual(['write:shared/index-001.json', 'write:shared/manifest.json', 'remove:shared/index-002.json']);
		expect(adapter.data.get('shared/other.json')).toBe('keep');
		const result = await readSnapshot(adapter, path);
		expect(result?.notes[0]).toMatchObject({ id: 'a.md', hash: 'hash' });
		expect(result?.notes[0]?.vector[0]).toBeCloseTo(1);
	});
	it('rejects unsafe shard paths before reading them', async () => {
		const adapter = storage({ 'shared/manifest.json': JSON.stringify({ shards: ['../private.md'] }) });
		await expect(readSnapshot(adapter, path)).rejects.toThrow('Invalid snapshot shard names');
		expect(adapter.operations).toEqual(['read:shared/manifest.json']);
	});
	it('reports missing shards and leaves the manifest unchanged on write failure', async () => {
		const adapter = storage({ 'shared/manifest.json': files().find((file) => file.name === 'manifest.json')!.text });
		await expect(readSnapshot(adapter, path)).rejects.toThrow('Snapshot shard missing');
		const original = adapter.data.get('shared/manifest.json');
		adapter.write = async () => { throw new Error('disk full'); };
		await expect(writeSnapshotFiles(adapter, folder, path, async () => {}, files())).rejects.toThrow('disk full');
		expect(adapter.data.get('shared/manifest.json')).toBe(original);
	});
});
