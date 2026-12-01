import type { ChunkRecord } from '@semanticatlas/core';
import type { NoteHit } from './service';

const SEPARATOR = '\u0000';

/** Resolve the ranked vector-index entries back to their indexed passages. */
export function passageResults(
	ranked: readonly { id: string; score: number }[],
	chunks: ReadonlyMap<string, readonly ChunkRecord[]>,
): NoteHit[] {
	const results: NoteHit[] = [];
	for (const hit of ranked) {
		const separator = hit.id.lastIndexOf(SEPARATOR);
		if (separator < 0) continue;
		const id = hit.id.slice(0, separator);
		const suffix = hit.id.slice(separator + 1);
		if (!/^\d+$/.test(suffix)) continue;
		const index = Number(suffix);
		if (!Number.isInteger(index) || index < 0) continue;
		const chunk = chunks.get(id)?.[index];
		if (!chunk) continue;
		results.push({ id, score: hit.score, passage: { text: '', start: chunk.start, end: chunk.end, headings: chunk.headings } });
	}
	return results;
}

export function passageResultKey(id: string, start: number, end: number): string {
	return JSON.stringify([id, start, end]);
}
