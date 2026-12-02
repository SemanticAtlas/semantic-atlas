import { driftStep, type AnalysisResult } from '@semanticatlas/core';
import { walkNext } from '../discovery/algorithms';

export interface DriftEntry { id: string; similarity: number }

/** Choose the next unvisited note without depending on the explorer view or its timer. */
export function nextDriftStep(ids: readonly string[], knn: AnalysisResult['knn'], path: readonly DriftEntry[], adventurous: boolean, random = Math.random): DriftEntry | null {
	const currentId = path[path.length - 1]?.id;
	if (!currentId) return null;
	const index = new Map(ids.map((id, i) => [id, i]));
	const current = index.get(currentId);
	if (current === undefined) return null;
	const visited = new Set(path.flatMap(({ id }) => {
		const position = index.get(id);
		return position === undefined ? [] : [position];
	}));
	let step = driftStep(current, knn, visited);
	if (adventurous) {
		const { k, neighbours, similarities } = knn;
		const hits = Array.from({ length: k }, (_, i) => i).flatMap((i) => {
			const next = neighbours[current * k + i];
			if (next === undefined || next >= ids.length || next === current) return [];
			return [{ id: String(next), next, similarity: similarities[current * k + i] ?? 0 }];
		});
		step = walkNext(hits, new Set([...visited].map(String)), true, random) ?? step;
	}
	const id = step ? ids[step.next] : undefined;
	return id && step ? { id, similarity: step.similarity } : null;
}
