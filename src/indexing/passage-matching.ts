import type { ChunkRecord } from '@semanticatlas/core';
import type { Passage } from './query-types';

type ChunkMap = ReadonlyMap<string, readonly ChunkRecord[]>;
type VectorMap = ReadonlyMap<string, readonly Float32Array[]>;

function dot(a: Float32Array, b: Float32Array): number {
	let score = 0;
	for (let i = 0; i < a.length; i++) score += a[i]! * b[i]!;
	return score;
}

function passage(chunk: ChunkRecord): Passage {
	return { text: '', start: chunk.start, end: chunk.end, headings: chunk.headings };
}

/** Finds the passage most similar to a query vector. */
export function bestPassage(id: string, query: Float32Array, chunks: ChunkMap, centred: VectorMap): Passage | null {
	const records = chunks.get(id) ?? [];
	const vectors = centred.get(id) ?? [];
	let best: ChunkRecord | null = null;
	let bestScore = -Infinity;
	records.forEach((record, i) => {
		const score = dot(query, vectors[i] ?? record.vector);
		if (score > bestScore) { bestScore = score; best = record; }
	});
	return best ? passage(best) : null;
}

/** Finds the most similar pair of passages in two notes. */
export function closestPassages(a: string, b: string, chunks: ChunkMap, centred: VectorMap): { a: Passage; b: Passage; similarity: number } | null {
	const left = chunks.get(a) ?? [];
	const right = chunks.get(b) ?? [];
	const leftVectors = centred.get(a) ?? [];
	const rightVectors = centred.get(b) ?? [];
	let best: { a: ChunkRecord; b: ChunkRecord; similarity: number } | null = null;
	for (let i = 0; i < left.length; i++) {
		for (let j = 0; j < right.length; j++) {
			const similarity = dot(leftVectors[i] ?? left[i]!.vector, rightVectors[j] ?? right[j]!.vector);
			if (!best || similarity > best.similarity) best = { a: left[i]!, b: right[j]!, similarity };
		}
	}
	return best ? { a: passage(best.a), b: passage(best.b), similarity: best.similarity } : null;
}
