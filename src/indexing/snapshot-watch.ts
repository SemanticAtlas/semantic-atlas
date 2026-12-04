/**
 * The index snapshot shared by another device (a computer) arrives as files of the vault, often
 * after Obsidian has started (sync, copy): it is read again when its files change, and a phone
 * says what it uses or waits for.
 */

const SHARD = /^index-(?:\d{3,}\.json|[0-9a-f]{2}\.safetensors)$/;

/** True for the manifest or a shard of the snapshot folder (not its subfolders). */
export function isSnapshotFile(path: string, folder: string): boolean {
	const dir = folder.replace(/\/+$/, '');
	if (!path.startsWith(`${dir}/`)) return false;
	const name = path.slice(dir.length + 1);
	return name === 'manifest.json' || SHARD.test(name);
}

/** Phases in which no index of this device runs, so a new snapshot is read. */
export function reloadsSnapshot(phase: string): boolean {
	return phase === 'off' || phase === 'no-model' || phase === 'snapshot';
}

export interface SnapshotStatus {
	loaded: boolean;
	notes: number;
	createdAt: number | null;
	/** Why the last reading failed, if it did. */
	error: string | null;
}

/** Message for a phone or tablet that does not index on its own. */
export function mobileIndexNotice(status: SnapshotStatus): { key: 'index.mobileSnapshot' | 'index.mobileSnapshotWaiting' | 'index.offMobile'; params: Record<string, string | number> } {
	if (status.loaded) return { key: 'index.mobileSnapshot', params: { n: status.notes, date: status.createdAt === null ? '' : new Date(status.createdAt).toLocaleString() } };
	if (status.error) return { key: 'index.mobileSnapshotWaiting', params: { reason: status.error } };
	return { key: 'index.offMobile', params: {} };
}
