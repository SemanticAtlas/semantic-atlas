import { describe, expect, it } from 'vitest';
import type { ProjectionResult } from '@semanticatlas/core';
import { restoreProjection, selectVectors } from '../src/analysis/projection-vectors';

describe('projection vector selection', () => {
	const index = { ids: ['a', 'b', 'c'], vectors: Float32Array.of(1, 2, 3, 4, 5, 6), dims: 2 };
	it('preserves requested ordering and excludes missing notes', () => {
		const selected = selectVectors(index, ['c', 'missing', 'a']);
		expect(selected.ids).toEqual(['c', 'a']);
		expect([...selected.vectors]).toEqual([5, 6, 1, 2]);
		expect([...index.vectors]).toEqual([1, 2, 3, 4, 5, 6]);
	});
	it('restores missing notes at the centre in 2D and 3D', () => {
		const projection = { x: Float32Array.of(1, 2), y: Float32Array.of(3, 4), z: Float32Array.of(5, 6) } as ProjectionResult;
		const result = restoreProjection(['c', 'missing', 'a'], ['c', 'a'], projection, 3);
		expect([...result.x]).toEqual([1, 0, 2]);
		expect([...result.y]).toEqual([3, 0, 4]);
		expect([...result.z]).toEqual([5, 0, 6]);
		expect(restoreProjection(['c', 'a'], ['c', 'a'], projection, 2)).toBe(projection);
	});
});
