import { decodeSnapshot, MANIFEST, type SnapshotFile, type SnapshotMeta, type SnapshotNote } from './snapshot';
import { decodeSnapshotV2, encodeSnapshotV2, isBucketName, type SnapshotManifestV2 } from './snapshot-v2';

/** The file operations needed for an index snapshot, independent of the host application. */
export interface SnapshotReader {
	exists(path: string): Promise<boolean>;
	read(path: string): Promise<string>;
	readBinary?(path: string): Promise<ArrayBuffer>;
}
export interface SnapshotWriter {
	exists(path: string): Promise<boolean>;
	write(path: string, text: string): Promise<void>;
	list(path: string): Promise<{ files: string[] }>;
	remove(path: string): Promise<void>;
}
export interface SnapshotBinaryWriter extends SnapshotWriter {
	read(path: string): Promise<string>;
	writeBinary(path: string, data: ArrayBuffer): Promise<void>;
}

type SnapshotPath = (name: string) => string;
const SHARD_NAME = /^index-\d{3,}\.json$/;

/** Read all shards before decoding; missing or unsafe shard names invalidate the snapshot. */
export async function readSnapshot(adapter: SnapshotReader, path: SnapshotPath): Promise<{ meta: SnapshotMeta | SnapshotManifestV2; notes: SnapshotNote[] } | null> {
	const manifestPath = path(MANIFEST);
	if (!(await adapter.exists(manifestPath))) return null;
	const manifest = await adapter.read(manifestPath);
	const parsed: unknown = JSON.parse(manifest);
	if (parsed && typeof parsed === 'object' && 'format' in parsed && parsed.format === 2) {
		const meta = parsed as SnapshotManifestV2;
		const notes = await decodeSnapshotV2(meta, async (name) => {
			if (!isBucketName(name) || !adapter.readBinary || !(await adapter.exists(path(name)))) return null;
			return new Uint8Array(await adapter.readBinary(path(name)));
		});
		return { meta, notes };
	}
	if (!parsed || typeof parsed !== 'object' || !('shards' in parsed) || !Array.isArray(parsed.shards) || !parsed.shards.every((name: unknown) => typeof name === 'string' && SHARD_NAME.test(name))) {
		throw new Error('Invalid snapshot shard names');
	}
	const texts = new Map<string, string>();
	for (const name of parsed.shards as string[]) {
		const shardPath = path(name);
		if (await adapter.exists(shardPath)) texts.set(name, await adapter.read(shardPath));
	}
	return decodeSnapshot(manifest, (name) => texts.get(name) ?? null);
}

/** Write data before the manifest, then remove obsolete snapshot shards only. */
export async function writeSnapshotFiles(adapter: SnapshotWriter, folder: string, path: SnapshotPath, createFolder: () => Promise<void>, files: readonly SnapshotFile[]): Promise<void> {
	const manifest = files.find((file) => file.name === MANIFEST);
	if (!manifest) throw new Error('Snapshot manifest missing');
	if (!(await adapter.exists(folder))) await createFolder();
	for (const file of files) if (file.name !== MANIFEST) await adapter.write(path(file.name), file.text);
	await adapter.write(path(MANIFEST), manifest.text);
	const keep = new Set(files.map((file) => file.name));
	for (const filePath of (await adapter.list(folder)).files) {
		const name = filePath.slice(filePath.lastIndexOf('/') + 1);
		if (SHARD_NAME.test(name) && !keep.has(name)) await adapter.remove(filePath);
	}
}

/**
 * Writes a format 2 snapshot: only the buckets that differ from the snapshot already there, then
 * the manifest, then removes the files the manifest no longer lists (format 1 shards, emptied
 * buckets). Returns the number of buckets written.
 */
export async function writeSnapshotV2(
	adapter: SnapshotBinaryWriter,
	folder: string,
	path: SnapshotPath,
	createFolder: () => Promise<void>,
	meta: Omit<SnapshotManifestV2, 'format' | 'notes' | 'encoding' | 'buckets'>,
	notes: readonly SnapshotNote[],
): Promise<number> {
	if (!(await adapter.exists(folder))) await createFolder();
	let previous: SnapshotManifestV2 | null = null;
	try {
		if (await adapter.exists(path(MANIFEST))) {
			const parsed = JSON.parse(await adapter.read(path(MANIFEST))) as { format?: unknown };
			if (parsed.format === 2) previous = parsed as SnapshotManifestV2;
		}
	} catch {
		previous = null;
	}
	const { files, manifest } = await encodeSnapshotV2(meta, notes, previous);
	// A bucket listed before but missing now (deleted by hand, partly synced) is written again.
	const toWrite = [...files];
	let full: Awaited<ReturnType<typeof encodeSnapshotV2>> | null = null;
	for (const b of manifest.buckets) {
		if (!toWrite.some((f) => f.name === b.name) && !(await adapter.exists(path(b.name)))) {
			full ??= await encodeSnapshotV2(meta, notes, null);
			const file = full.files.find((f) => f.name === b.name);
			if (file) toWrite.push(file);
		}
	}
	for (const file of toWrite) await adapter.writeBinary(path(file.name), file.bytes.slice().buffer);
	await adapter.write(path(MANIFEST), `${JSON.stringify(manifest, null, '\t')}\n`);
	const keep = new Set(manifest.buckets.map((b) => b.name));
	for (const filePath of (await adapter.list(folder)).files) {
		const name = filePath.slice(filePath.lastIndexOf('/') + 1);
		if ((SHARD_NAME.test(name) || isBucketName(name)) && !keep.has(name)) await adapter.remove(filePath);
	}
	return toWrite.length;
}
