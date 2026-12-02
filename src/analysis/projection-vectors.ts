import type { ProjectionResult } from '@semanticatlas/core';

export interface IndexedVectors {
	ids: string[];
	vectors: Float32Array;
	dims: number;
}

/** Select and order matrix rows by note ID, excluding IDs no longer present in the index. */
export function selectVectors(index: IndexedVectors, requested: readonly string[]): IndexedVectors {
	const row = new Map(index.ids.map((id, i) => [id, i]));
	const ids = requested.filter((id) => row.has(id));
	const vectors = new Float32Array(ids.length * index.dims);
	ids.forEach((id, position) => {
		const source = row.get(id)! * index.dims;
		vectors.set(index.vectors.subarray(source, source + index.dims), position * index.dims);
	});
	return { ids, vectors, dims: index.dims };
}

/** Put notes missing from the index at the centre, preserving the requested order. */
export function restoreProjection(requested: readonly string[], projected: readonly string[], projection: ProjectionResult, dimensions: 2 | 3): ProjectionResult {
	if (projected.length === requested.length) return projection;
	const positions = new Map(projected.map((id, i) => [id, i]));
	const x = new Float32Array(requested.length);
	const y = new Float32Array(requested.length);
	const z = new Float32Array(dimensions === 3 ? requested.length : 0);
	requested.forEach((id, i) => {
		const position = positions.get(id);
		if (position === undefined) return;
		x[i] = projection.x[position]!;
		y[i] = projection.y[position]!;
		if (dimensions === 3) z[i] = projection.z[position]!;
	});
	return { ...projection, x, y, z };
}
