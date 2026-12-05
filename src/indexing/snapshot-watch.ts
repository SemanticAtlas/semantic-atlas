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
	/** False for a snapshot written while the computer was still indexing. */
	complete?: boolean;
}

/** Message for a phone or tablet that does not index on its own. */
export function mobileIndexNotice(status: SnapshotStatus): { key: 'index.mobileSnapshot' | 'index.mobileSnapshotPartial' | 'index.mobileSnapshotWaiting' | 'index.offMobile'; params: Record<string, string | number> } {
	if (status.loaded) return { key: status.complete === false ? 'index.mobileSnapshotPartial' : 'index.mobileSnapshot', params: { n: status.notes, date: status.createdAt === null ? '' : new Date(status.createdAt).toLocaleString() } };
	if (status.error) return { key: 'index.mobileSnapshotWaiting', params: { reason: status.error } };
	return { key: 'index.offMobile', params: {} };
}

/** Interval between the snapshots written while a long indexing runs. */
export const PROGRESS_SNAPSHOT_MS = 10 * 60_000;

/** True when a snapshot of the notes indexed so far should be written now (sharing on, long indexing). */
export function progressSnapshotDue(s: { share: boolean; readOnly: boolean; lastWrite: number | null; now: number; startedAt: number }): boolean {
	if (!s.share || s.readOnly) return false;
	return s.now - (s.lastWrite ?? s.startedAt) >= PROGRESS_SNAPSHOT_MS;
}

/** What the snapshot manifest of the vault says. */
export interface SnapshotInfo {
	format: 1 | 2;
	modelId: string;
	createdAt: number;
	notes: number;
	complete: boolean;
}

export function snapshotInfo(manifest: string | null): SnapshotInfo | null {
	if (manifest === null) return null;
	try {
		const m = JSON.parse(manifest) as { format?: unknown; modelId?: unknown; createdAt?: unknown; notes?: unknown; complete?: unknown };
		if ((m.format !== 1 && m.format !== 2) || typeof m.modelId !== 'string' || typeof m.createdAt !== 'number' || typeof m.notes !== 'number') return null;
		return { format: m.format, modelId: m.modelId, createdAt: m.createdAt, notes: m.notes, complete: m.complete !== false };
	} catch {
		return null;
	}
}

export type SnapshotWarning = 'settings.shareState.off' | 'settings.shareState.model' | 'settings.shareState.format' | 'settings.shareState.partial';

/** Why the snapshot in the vault may mislead the other devices. */
export function snapshotWarnings(info: SnapshotInfo | null, ctx: { share: boolean; modelId: string }): SnapshotWarning[] {
	if (!info) return [];
	const out: SnapshotWarning[] = [];
	if (!ctx.share) out.push('settings.shareState.off');
	if (info.modelId !== ctx.modelId) out.push('settings.shareState.model');
	if (info.format === 1) out.push('settings.shareState.format');
	if (!info.complete) out.push('settings.shareState.partial');
	return out;
}
