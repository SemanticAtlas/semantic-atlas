import { describe, expect, it } from 'vitest';
import { nextDriftStep } from '../src/explorer/drift';

const ids = ['a', 'b', 'c', 'd', 'e'];
const knn = {
	k: 4,
	neighbours: Uint32Array.from([1, 2, 3, 4, 0, 2, 3, 4, 0, 1, 3, 4, 0, 1, 2, 4, 0, 1, 2, 3]),
	similarities: new Float32Array(20).fill(0.5),
};

describe('drift selection', () => {
	it('chooses the nearest unvisited note', () => {
		expect(nextDriftStep(ids, knn, [{ id: 'a', similarity: 1 }, { id: 'b', similarity: 0.5 }], false)).toEqual({ id: 'c', similarity: 0.5 });
	});
	it('allows an adventurous step away from the three closest neighbours', () => {
		expect(nextDriftStep(ids, knn, [{ id: 'a', similarity: 1 }], true, () => 0)).toEqual({ id: 'e', similarity: 0.5 });
	});
	it('stops cleanly if the current note no longer exists or all notes were visited', () => {
		expect(nextDriftStep(ids, knn, [], false)).toBeNull();
		expect(nextDriftStep(ids, knn, [{ id: 'gone', similarity: 1 }], false)).toBeNull();
		expect(nextDriftStep(ids, knn, ids.map((id) => ({ id, similarity: 1 })), false)).toBeNull();
	});
});
