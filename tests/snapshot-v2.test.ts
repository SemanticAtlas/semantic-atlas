import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decodeSafetensors, encodeSafetensors } from '../src/indexing/safetensors';
import { bucketName, decodeSnapshotV2, encodeSnapshotV2, type SnapshotManifestV2 } from '../src/indexing/snapshot-v2';

const meta = { modelId: 'test', modelSha256: 'sha', settingsHash: 'settings', dims: 8, createdAt: 1 };
const unit = (seed: number, dims = 8): Float32Array => {
	const v = Float32Array.from({ length: dims }, (_, i) => Math.sin(seed * 7.3 + i * 1.7));
	const n = Math.hypot(...v);
	return v.map((x) => x / n);
};
const notes = Array.from({ length: 300 }, (_, i) => ({ id: `folder/note ${i}.md`, hash: `h${i}`, vector: unit(i) }));
const reader = (files: { name: string; bytes: Uint8Array }[]) => (name: string): Uint8Array | null => files.find((f) => f.name === name)?.bytes ?? null;
const cos = (a: Float32Array, b: Float32Array): number => a.reduce((s, x, i) => s + x * b[i]!, 0);

describe('safetensors', () => {
	it('follows the format: header length, JSON header with dtypes, shapes, offsets and string metadata, aligned data', () => {
		const bytes = encodeSafetensors(
			[{ name: 'vectors', dtype: 'I8', shape: [2, 3], data: Int8Array.of(1, -2, 3, 4, -5, 6) }, { name: 'scales', dtype: 'F32', shape: [2], data: Float32Array.of(0.5, 2) }],
			{ kind: 'test' },
		);
		const n = Number(new DataView(bytes.buffer, bytes.byteOffset).getBigUint64(0, true));
		expect((8 + n) % 8).toBe(0);
		const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + n))) as Record<string, unknown>;
		expect(header.__metadata__).toEqual({ kind: 'test' });
		expect(header.vectors).toEqual({ dtype: 'I8', shape: [2, 3], data_offsets: [0, 6] });
		expect(header.scales).toEqual({ dtype: 'F32', shape: [2], data_offsets: [8, 16] });
		const back = decodeSafetensors(bytes);
		expect(back.metadata).toEqual({ kind: 'test' });
		expect(Array.from(back.tensors.get('vectors')!.data as Int8Array)).toEqual([1, -2, 3, 4, -5, 6]);
		expect(Array.from(back.tensors.get('scales')!.data as Float32Array)).toEqual([0.5, 2]);
	});

	it('also stores I32, U32 and F64 tensors, each aligned on its size', () => {
		const bytes = encodeSafetensors(
			[
				{ name: 'flags', dtype: 'I8', shape: [3], data: Int8Array.of(1, 0, 1) },
				{ name: 'cluster', dtype: 'I32', shape: [3], data: Int32Array.of(-1, 5, 7) },
				{ name: 'neighbours', dtype: 'U32', shape: [3, 1], data: Uint32Array.of(2, 0, 1) },
				{ name: 'centiles', dtype: 'F64', shape: [2], data: Float64Array.of(0.25, 0.5) },
			],
			{},
		);
		const back = decodeSafetensors(bytes);
		expect(Array.from(back.tensors.get('cluster')!.data)).toEqual([-1, 5, 7]);
		expect(Array.from(back.tensors.get('neighbours')!.data)).toEqual([2, 0, 1]);
		expect(Array.from(back.tensors.get('centiles')!.data)).toEqual([0.25, 0.5]);
		const n = Number(new DataView(bytes.buffer, bytes.byteOffset).getBigUint64(0, true));
		const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + n))) as Record<string, { data_offsets: number[] }>;
		expect(header.cluster!.data_offsets[0]! % 4).toBe(0);
		expect(header.centiles!.data_offsets[0]! % 8).toBe(0);
	});

	it('refuses a truncated file', () => {
		const bytes = encodeSafetensors([{ name: 'x', dtype: 'F32', shape: [4], data: new Float32Array(4) }], {});
		expect(() => decodeSafetensors(bytes.subarray(0, bytes.length - 3))).toThrow();
	});
});

describe('snapshot format 2', () => {
	it('round-trips the notes with int8 precision, in 256 buckets by path', async () => {
		const { files, manifest } = await encodeSnapshotV2(meta, notes);
		expect(manifest.format).toBe(2);
		expect(manifest.notes).toBe(300);
		expect(manifest.buckets.every((b) => /^index-[0-9a-f]{2}\.safetensors$/.test(b.name))).toBe(true);
		expect(files.map((f) => f.name).sort()).toEqual(manifest.buckets.map((b) => b.name).sort());
		const back = await decodeSnapshotV2(manifest, reader(files));
		expect(back).toHaveLength(300);
		const byId = new Map(back.map((n) => [n.id, n]));
		for (const n of notes) {
			expect(byId.get(n.id)!.hash).toBe(n.hash);
			expect(cos(byId.get(n.id)!.vector, n.vector)).toBeGreaterThan(0.999);
		}
		const name = await bucketName('folder/note 0.md');
		expect(name).toMatch(/^index-[0-9a-f]{2}\.safetensors$/);
		const bucket = decodeSafetensors(files.find((f) => f.name === name)!.bytes);
		expect(JSON.parse(bucket.metadata.ids!) as string[]).toContain('folder/note 0.md');
	});

	it('rewrites only the bucket of a changed note', async () => {
		const first = await encodeSnapshotV2(meta, notes);
		const changed = notes.map((n, i) => (i === 42 ? { ...n, hash: 'new', vector: unit(1000) } : n));
		const second = await encodeSnapshotV2({ ...meta, createdAt: 2 }, changed, first.manifest);
		expect(second.files.map((f) => f.name)).toEqual([await bucketName('folder/note 42.md')]);
		const all = [...first.files.filter((f) => f.name !== second.files[0]!.name), ...second.files];
		const back = await decodeSnapshotV2(second.manifest, reader(all));
		expect(back.find((n) => n.id === 'folder/note 42.md')!.hash).toBe('new');
	});

	it('says the snapshot is incomplete when a bucket is missing or from another write', async () => {
		const first = await encodeSnapshotV2(meta, notes);
		const second = await encodeSnapshotV2({ ...meta, createdAt: 2 }, notes.map((n, i) => (i === 7 ? { ...n, vector: unit(77) } : n)), first.manifest);
		// The new manifest arrived with an old bucket (sync in progress).
		await expect(decodeSnapshotV2(second.manifest, reader(first.files))).rejects.toThrow(/incomplete/);
		await expect(decodeSnapshotV2(first.manifest, reader(first.files.slice(1)))).rejects.toThrow(/incomplete/);
		const bad: SnapshotManifestV2 = { ...first.manifest, buckets: [{ name: '../secret.md', notes: 1, sha256: 'x' }] };
		await expect(decodeSnapshotV2(bad, reader(first.files))).rejects.toThrow(/name/);
	});

	it('is read by the reference safetensors library (Python), if installed', async () => {
		let python = true;
		try {
			execFileSync('python3', ['-c', 'import safetensors, numpy'], { stdio: 'ignore' });
		} catch {
			python = false;
		}
		if (!python) return;
		const { files } = await encodeSnapshotV2(meta, notes.slice(0, 20));
		const dir = mkdtempSync(join(tmpdir(), 'sa-st-'));
		const file = join(dir, files[0]!.name);
		writeFileSync(file, files[0]!.bytes);
		const out = execFileSync('python3', ['-c', [
			'import json, sys, numpy as np',
			'from safetensors import safe_open',
			'with safe_open(sys.argv[1], framework="np") as f:',
			'    meta = f.metadata(); v = f.get_tensor("vectors"); s = f.get_tensor("scales")',
			'ids = json.loads(meta["ids"])',
			'x = v.astype(np.float32) * s[:, None]',
			'x /= np.linalg.norm(x, axis=1, keepdims=True)',
			'print(json.dumps({"dtype": str(v.dtype), "shape": list(v.shape), "first": ids[0], "row": x[0].tolist()}))',
		].join('\n'), file]).toString();
		const py = JSON.parse(out) as { dtype: string; shape: number[]; first: string; row: number[] };
		expect(py.dtype).toBe('int8');
		expect(py.shape[1]).toBe(8);
		const original = notes.find((n) => n.id === py.first)!;
		expect(cos(Float32Array.from(py.row), original.vector)).toBeGreaterThan(0.999);
	}, 60_000);
});
