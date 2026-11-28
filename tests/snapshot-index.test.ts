import { describe, expect, it } from 'vitest';
import { decodeSnapshot, encodeSnapshot, type SnapshotMeta } from '../src/indexing/snapshot';

const meta: Omit<SnapshotMeta, 'shards' | 'notes'> = { format: 1, modelId: 'granite-r2-q8_0', modelSha256: 'abc', settingsHash: 'h', dims: 8, createdAt: 1000 };

const unit = (seed: number, dims: number): Float32Array => {
	const v = Float32Array.from({ length: dims }, (_, i) => Math.sin(seed * 7.3 + i * 1.9));
	const n = Math.hypot(...v);
	return v.map((x) => x / n);
};

describe('index snapshot', () => {
	it('round-trips the note vectors with int8 precision', () => {
		const notes = Array.from({ length: 50 }, (_, i) => ({ id: `n${i}.md`, hash: `h${i}`, vector: unit(i, 8) }));
		const files = encodeSnapshot(meta, notes);
		const manifest = files.find((f) => f.name === 'manifest.json')!;
		const decoded = decodeSnapshot(manifest.text, (name) => files.find((f) => f.name === name)?.text ?? null);
		expect(decoded.meta).toMatchObject({ ...meta, notes: 50 });
		expect(decoded.notes.length).toBe(50);
		decoded.notes.forEach((n, i) => {
			expect(n.id).toBe(`n${i}.md`);
			expect(n.hash).toBe(`h${i}`);
			let dot = 0;
			for (let d = 0; d < 8; d++) dot += n.vector[d]! * notes[i]!.vector[d]!;
			expect(dot).toBeGreaterThan(0.999);
		});
	});

	it('splits into shards of at most the given size, listed in the manifest', () => {
		const notes = Array.from({ length: 300 }, (_, i) => ({ id: `folder/note number ${i}.md`, hash: `${i}`.repeat(8), vector: unit(i, 8) }));
		const files = encodeSnapshot(meta, notes, 4000);
		const shards = files.filter((f) => f.name !== 'manifest.json');
		expect(shards.length).toBeGreaterThan(3);
		for (const f of shards) expect(new TextEncoder().encode(f.text).length).toBeLessThanOrEqual(4000);
		const m = JSON.parse(files.find((f) => f.name === 'manifest.json')!.text) as SnapshotMeta;
		expect(m.shards).toEqual(shards.map((f) => f.name));
	});

	it('refuses a missing shard or another format', () => {
		const files = encodeSnapshot(meta, [{ id: 'a.md', hash: 'x', vector: unit(1, 8) }]);
		const manifest = files.find((f) => f.name === 'manifest.json')!.text;
		expect(() => decodeSnapshot(manifest, () => null)).toThrow();
		expect(() => decodeSnapshot(JSON.stringify({ ...JSON.parse(manifest), format: 99 }), () => '')).toThrow();
		expect(() => decodeSnapshot('not json', () => '')).toThrow();
	});
});
