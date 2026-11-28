/**
 * Snapshot of the semantic index, written by a computer into a visible folder of the vault so
 * that phones and tablets (which have no model by default) can read it through the vault's sync.
 * Note vectors only, in int8 with one scale per note (384 bytes a note), in JSON shards of at
 * most 4 MB listed by a manifest. Pure: the caller reads and writes the files.
 */

export interface SnapshotMeta {
	format: 1;
	modelId: string;
	modelSha256: string;
	/** Settings that shaped the vectors (see `settingsHash`). */
	settingsHash: string;
	dims: number;
	createdAt: number;
	notes: number;
	shards: string[];
}

export interface SnapshotNote {
	id: string;
	/** Content hash when the vector was computed. */
	hash: string;
	vector: Float32Array;
}

export interface SnapshotFile {
	name: string;
	text: string;
}

export const MANIFEST = 'manifest.json';
export const SHARD_BYTES = 4_000_000;

function toBase64(bytes: Uint8Array): string {
	let s = '';
	for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(s);
}

function fromBase64(text: string): Uint8Array {
	const s = atob(text);
	const out = new Uint8Array(s.length);
	for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
	return out;
}

/** int8 values and their scale (max |v| / 127). */
function quantize(v: Float32Array): { scale: number; data: string } {
	let max = 0;
	for (const x of v) max = Math.max(max, Math.abs(x));
	const scale = max > 0 ? max / 127 : 1;
	const q = new Int8Array(v.length);
	for (let i = 0; i < v.length; i++) q[i] = Math.max(-127, Math.min(127, Math.round(v[i]! / scale)));
	return { scale, data: toBase64(new Uint8Array(q.buffer)) };
}

function dequantize(scale: number, data: string, dims: number): Float32Array {
	const bytes = fromBase64(data);
	if (bytes.length !== dims) throw new Error('A vector of the snapshot has the wrong size');
	const q = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.length);
	const v = Float32Array.from(q, (x) => x * scale);
	// Back to unit length: the quantisation moved it a little.
	const n = Math.hypot(...v) || 1;
	return v.map((x) => x / n);
}

type Row = [string, string, number, string];

export function encodeSnapshot(meta: Omit<SnapshotMeta, 'shards' | 'notes'>, notes: readonly SnapshotNote[], maxBytes = SHARD_BYTES): SnapshotFile[] {
	const encoder = new TextEncoder();
	const shards: SnapshotFile[] = [];
	let rows: string[] = [];
	let size = 0;
	const head = '{"notes":[\n';
	const tail = '\n]}\n';
	const flush = (): void => {
		if (rows.length === 0) return;
		shards.push({ name: `index-${String(shards.length + 1).padStart(3, '0')}.json`, text: head + rows.join(',\n') + tail });
		rows = [];
		size = 0;
	};
	for (const n of notes) {
		const { scale, data } = quantize(n.vector);
		const row = JSON.stringify([n.id, n.hash, scale, data] satisfies Row);
		const bytes = encoder.encode(row).length + 2;
		if (rows.length > 0 && size + bytes + head.length + tail.length > maxBytes) flush();
		rows.push(row);
		size += bytes;
	}
	flush();
	const manifest: SnapshotMeta = { ...meta, notes: notes.length, shards: shards.map((s) => s.name) };
	return [...shards, { name: MANIFEST, text: `${JSON.stringify(manifest, null, '\t')}\n` }];
}

export function decodeSnapshot(manifestText: string, read: (name: string) => string | null): { meta: SnapshotMeta; notes: SnapshotNote[] } {
	const meta = JSON.parse(manifestText) as SnapshotMeta;
	if (meta.format !== 1 || !Array.isArray(meta.shards) || typeof meta.dims !== 'number') throw new Error('Unknown snapshot format');
	const notes: SnapshotNote[] = [];
	for (const name of meta.shards) {
		const text = read(name);
		if (text === null) throw new Error(`Snapshot shard missing: ${name}`);
		const rows = (JSON.parse(text) as { notes: Row[] }).notes;
		for (const [id, hash, scale, data] of rows) notes.push({ id, hash, vector: dequantize(scale, data, meta.dims) });
	}
	if (notes.length !== meta.notes) throw new Error('The snapshot is incomplete (sync in progress?)');
	return { meta, notes };
}
