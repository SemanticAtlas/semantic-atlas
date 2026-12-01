import { describe, expect, it } from 'vitest';
import { dailyNotes, randomItem, semanticBridge, walkNext } from '../src/discovery/algorithms';

describe('discovery', () => {
	it('chooses within the selected walk range and excludes visited notes', () => {
		const hits = ['a', 'b', 'c', 'd', 'e'].map((id) => ({ id }));
		expect(walkNext(hits, new Set(['a']), false, () => 0)?.id).toBe('b');
		expect(walkNext(hits, new Set(['a']), true, () => 0)?.id).toBe('e');
		expect(walkNext(hits, new Set(hits.map((hit) => hit.id)), true)).toBeUndefined();
		expect(randomItem([], () => 0)).toBeUndefined();
	});

	it('selects old notes deterministically for a given local day', () => {
		const notes = Array.from({ length: 10 }, (_, i) => ({ id: String(i), modified: i }));
		const selected = dailyNotes(notes, '2026-12-01', 3);
		expect(selected).toEqual(dailyNotes([...notes].reverse(), '2026-12-01', 3));
		expect(selected.every((id) => Number(id) < 5)).toBe(true);
		expect(dailyNotes([], '2026-12-01')).toEqual([]);
	});

	it('finds a shortest path using either direction of a neighbour edge', () => {
		const result = {
			notes: new Map(['a', 'b', 'c', 'd'].map((id) => [id, {}])),
			knn: { k: 1, neighbours: new Uint32Array([1, 2, 2, 3]), similarities: new Float32Array(4) },
		};
		expect(semanticBridge(result, 'c', 'a')).toEqual(['c', 'b', 'a']);
		expect(semanticBridge(result, 'a', 'd')).toBeNull();
		expect(semanticBridge(result, 'missing', 'a')).toBeNull();
		expect(semanticBridge(result, 'a', 'a')).toEqual(['a']);
	});
});
