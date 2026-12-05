/**
 * Snapshot of the semantic index, format 2: the note vectors in up to 256 safetensors files
 * ("buckets"), a note always in the same bucket (by the first byte of the SHA-256 of its path),
 * listed by a JSON manifest with each bucket's SHA-256.
 *
 * - When a note changes, only its bucket is written again, not the whole snapshot: a sync sends
 *   kilobytes instead of megabytes.
 * - A reader checks every bucket against the manifest, so a sync still in progress (a new
 *   manifest with an old bucket, or a missing one) is seen, never mixed.
 * - Each bucket is a standard safetensors file: tensors `vectors` (I8, notes x dims) and
 *   `scales` (F32, one per note; vector = int8 x scale, then normalised), metadata `ids` and
 *   `hashes` (JSON arrays of strings) and `format`.
 *
 * Pure: the caller reads and writes the files.
 */
import { decodeSafetensors, encodeSafetensors } from './safetensors';
import type { SnapshotNote } from './snapshot';

export interface SnapshotBucket {
	name: string;
	notes: number;
	/** SHA-256 of the file. */
	sha256: string;
}

export interface SnapshotManifestV2 {
	format: 2;
	modelId: string;
	modelSha256: string;
	settingsHash: string;
	dims: number;
	createdAt: number;
	notes: number;
	/** False while the computer is still indexing: the notes indexed so far. */
	complete?: boolean;
	/** How to read a bucket, for other tools. */
	encoding: string;
	buckets: SnapshotBucket[];
}

export const BUCKET_FORMAT = 'semantic-atlas-snapshot-2';
export const ENCODING = 'safetensors; tensors vectors (I8, notes x dims) and scales (F32, notes): vector = vectors[i] * scales[i], normalised to unit length; metadata ids and hashes: JSON arrays of strings';
const BUCKET_NAME = /^index-[0-9a-f]{2}\.safetensors$/;

const hex = (bytes: ArrayBuffer): string => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');

export async function sha256(bytes: Uint8Array): Promise<string> {
	return hex(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
}

/** Bucket file of a note: by the first byte of the SHA-256 of its path. */
export async function bucketName(id: string): Promise<string> {
	const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id)));
	return `index-${digest[0]!.toString(16).padStart(2, '0')}.safetensors`;
}

export function isBucketName(name: string): boolean {
	return BUCKET_NAME.test(name);
}

function quantize(v: Float32Array, out: Int8Array, at: number): number {
	let max = 0;
	for (const x of v) max = Math.max(max, Math.abs(x));
	const scale = max > 0 ? max / 127 : 1;
	for (let i = 0; i < v.length; i++) out[at + i] = Math.max(-127, Math.min(127, Math.round(v[i]! / scale)));
	return scale;
}

function encodeBucket(notes: readonly SnapshotNote[], dims: number): Uint8Array {
	const sorted = [...notes].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
	const vectors = new Int8Array(sorted.length * dims);
	const scales = new Float32Array(sorted.length);
	sorted.forEach((n, i) => {
		if (n.vector.length !== dims) throw new Error(`A vector of ${n.id} has ${n.vector.length} values, not ${dims}`);
		scales[i] = quantize(n.vector, vectors, i * dims);
	});
	return encodeSafetensors(
		[{ name: 'vectors', dtype: 'I8', shape: [sorted.length, dims], data: vectors }, { name: 'scales', dtype: 'F32', shape: [sorted.length], data: scales }],
		{ format: BUCKET_FORMAT, ids: JSON.stringify(sorted.map((n) => n.id)), hashes: JSON.stringify(sorted.map((n) => n.hash)) },
	);
}

/**
 * Files to write (only the buckets that differ from `previous`) and the new manifest. Unchanged
 * buckets give the same bytes, so they are recognised by their SHA-256.
 */
export async function encodeSnapshotV2(
	meta: Omit<SnapshotManifestV2, 'format' | 'notes' | 'encoding' | 'buckets'>,
	notes: readonly SnapshotNote[],
	previous?: SnapshotManifestV2 | null,
): Promise<{ files: { name: string; bytes: Uint8Array }[]; manifest: SnapshotManifestV2 }> {
	const groups = new Map<string, SnapshotNote[]>();
	for (const n of notes) {
		const name = await bucketName(n.id);
		const group = groups.get(name) ?? [];
		group.push(n);
		groups.set(name, group);
	}
	const before = new Map((previous?.dims === meta.dims ? previous.buckets : []).map((b) => [b.name, b.sha256]));
	const files: { name: string; bytes: Uint8Array }[] = [];
	const buckets: SnapshotBucket[] = [];
	for (const name of [...groups.keys()].sort()) {
		const group = groups.get(name)!;
		const bytes = encodeBucket(group, meta.dims);
		const hash = await sha256(bytes);
		buckets.push({ name, notes: group.length, sha256: hash });
		if (before.get(name) !== hash) files.push({ name, bytes });
	}
	return { files, manifest: { format: 2, ...meta, notes: notes.length, encoding: ENCODING, buckets } };
}

/** Notes of a format 2 snapshot; throws when a bucket is missing or not the one the manifest lists. */
export async function decodeSnapshotV2(manifest: SnapshotManifestV2, read: (name: string) => Uint8Array | null | Promise<Uint8Array | null>): Promise<SnapshotNote[]> {
	if (manifest.format !== 2 || !Array.isArray(manifest.buckets) || typeof manifest.dims !== 'number') throw new Error('Unknown snapshot format');
	if (!manifest.buckets.every((b) => isBucketName(b.name))) throw new Error('Invalid snapshot bucket name');
	const notes: SnapshotNote[] = [];
	for (const bucket of manifest.buckets) {
		const bytes = await read(bucket.name);
		if (!bytes || (await sha256(bytes)) !== bucket.sha256) throw new Error('The snapshot is incomplete (sync in progress?)');
		const { tensors, metadata } = decodeSafetensors(bytes);
		const vectors = tensors.get('vectors');
		const scales = tensors.get('scales');
		const ids = JSON.parse(metadata.ids ?? '[]') as string[];
		const hashes = JSON.parse(metadata.hashes ?? '[]') as string[];
		if (!vectors || !scales || vectors.shape[1] !== manifest.dims || ids.length !== scales.data.length || hashes.length !== ids.length) {
			throw new Error('A bucket of the snapshot is malformed');
		}
		ids.forEach((id, i) => {
			const v = new Float32Array(manifest.dims);
			const scale = scales.data[i]!;
			for (let d = 0; d < manifest.dims; d++) v[d] = vectors.data[i * manifest.dims + d]! * scale;
			const norm = Math.hypot(...v) || 1;
			for (let d = 0; d < manifest.dims; d++) v[d]! /= norm;
			notes.push({ id, hash: hashes[i]!, vector: v });
		});
	}
	if (notes.length !== manifest.notes) throw new Error('The snapshot is incomplete (sync in progress?)');
	return notes;
}
