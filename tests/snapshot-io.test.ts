import { describe, expect, it } from 'vitest';
import { encodeSnapshot, type SnapshotFile } from '../src/indexing/snapshot';
import { readSnapshot, writeSnapshotFiles, writeSnapshotV2 } from '../src/indexing/snapshot-io';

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

describe('snapshot storage, format 2', () => {
	const unit = (seed: number): Float32Array => {
		const v = Float32Array.from({ length: 4 }, (_, i) => Math.cos(seed * 3.1 + i));
		const n = Math.hypot(...v);
		return v.map((x) => x / n);
	};
	const notes = Array.from({ length: 40 }, (_, i) => ({ id: `n${i}.md`, hash: `h${i}`, vector: unit(i) }));
	const meta = { modelId: 'test', modelSha256: 'sha', settingsHash: 'settings', dims: 4, createdAt: 1 };
	function binaryStorage(initial: Record<string, string | Uint8Array> = {}) {
		const data = new Map<string, string | Uint8Array>(Object.entries(initial));
		const operations: string[] = [];
		return {
			data, operations,
			exists: async (name: string) => name === folder || data.has(name),
			read: async (name: string) => { operations.push(`read:${name}`); return data.get(name) as string; },
			readBinary: async (name: string) => { operations.push(`readBinary:${name}`); return (data.get(name) as Uint8Array).slice().buffer; },
			write: async (name: string, value: string) => { operations.push(`write:${name}`); data.set(name, value); },
			writeBinary: async (name: string, value: ArrayBuffer) => { operations.push(`writeBinary:${name}`); data.set(name, new Uint8Array(value)); },
			list: async () => ({ files: [...data.keys()] }),
			remove: async (name: string) => { operations.push(`remove:${name}`); data.delete(name); },
		};
	}

	it('writes the buckets, then the manifest, removes the format 1 shards, and reads it back', async () => {
		const adapter = binaryStorage({ 'shared/index-001.json': 'old', 'shared/other.json': 'keep' });
		const written = await writeSnapshotV2(adapter, folder, path, async () => {}, meta, notes);
		const writes = adapter.operations.filter((o) => o.startsWith('write'));
		expect(writes.at(-1)).toBe('write:shared/manifest.json');
		expect(writes.slice(0, -1).every((o) => /^writeBinary:shared\/index-[0-9a-f]{2}\.safetensors$/.test(o))).toBe(true);
		expect(written).toBe(writes.length - 1);
		expect(adapter.data.has('shared/index-001.json')).toBe(false);
		expect(adapter.data.get('shared/other.json')).toBe('keep');
		const back = await readSnapshot(adapter, path);
		expect(back?.notes).toHaveLength(40);
		expect(back?.meta).toMatchObject({ modelId: 'test', dims: 4 });
	});

	it('writes again only the bucket of a changed note, and removes emptied buckets', async () => {
		const adapter = binaryStorage();
		await writeSnapshotV2(adapter, folder, path, async () => {}, meta, notes);
		adapter.operations.length = 0;
		const changed = notes.map((n, i) => (i === 3 ? { ...n, vector: unit(99) } : n));
		expect(await writeSnapshotV2(adapter, folder, path, async () => {}, { ...meta, createdAt: 2 }, changed)).toBe(1);
		expect(adapter.operations.filter((o) => o.startsWith('writeBinary'))).toHaveLength(1);
		const fewer = await writeSnapshotV2(adapter, folder, path, async () => {}, meta, changed.slice(0, 1));
		expect(fewer).toBe(0);
		expect([...adapter.data.keys()].filter((k) => k.endsWith('.safetensors'))).toHaveLength(1);
		expect((await readSnapshot(adapter, path))?.notes.map((n) => n.id)).toEqual(['n0.md']);
	});

	it('still reads a format 1 snapshot', async () => {
		const adapter = binaryStorage();
		await writeSnapshotFiles(adapter, folder, path, async () => {}, files());
		expect((await readSnapshot(adapter, path))?.notes[0]).toMatchObject({ id: 'a.md', hash: 'hash' });
	});
});
