import { reciprocalRankFusion } from '@semanticatlas/core';

interface RankedHit { id: string; score: number }
export const CHUNK_SEPARATOR = '\u0000';

/** Combine passage and note hits into a semantic ranking, then fuse it with keyword ranking. */
export function rankHybrid(chunkHits: readonly RankedHit[], noteHits: readonly RankedHit[], wordIds: readonly string[], candidates: number, limit: number): RankedHit[] {
	const byNote = new Map<string, number>();
	for (const hit of chunkHits) {
		const id = hit.id.split(CHUNK_SEPARATOR)[0]!;
		if (!byNote.has(id)) byNote.set(id, hit.score);
	}
	for (const hit of noteHits) if (!byNote.has(hit.id)) byNote.set(hit.id, hit.score);
	const semantic = [...byNote.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id).slice(0, candidates);
	return reciprocalRankFusion([semantic, [...wordIds]]).slice(0, limit);
}
