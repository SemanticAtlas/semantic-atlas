import type { NoteHit } from '../indexing/query-types';

/** Preserve search ranking, ignoring missing files and repeated paths. */
export function availableSources(hits: readonly NoteHit[], exists: (id: string) => boolean, limit: number): NoteHit[] {
	const result: NoteHit[] = [];
	const seen = new Set<string>();
	for (const hit of hits) {
		if (result.length >= limit) break;
		if (seen.has(hit.id) || !exists(hit.id)) continue;
		seen.add(hit.id);
		result.push(hit);
	}
	return result;
}
