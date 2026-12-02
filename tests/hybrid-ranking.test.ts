import { describe, expect, it } from 'vitest';
import { rankHybrid } from '../src/indexing/hybrid-ranking';

describe('hybrid ranking', () => {
	it('deduplicates passages by note and combines semantic and word rankings', () => {
		const ranked = rankHybrid(
			[{ id: 'a\u00000', score: 0.9 }, { id: 'a\u00001', score: 0.8 }, { id: 'b\u00000', score: 0.7 }],
			[{ id: 'b', score: 0.99 }, { id: 'c', score: 0.6 }], ['c', 'a'], 50, 5,
		);
		expect(ranked.map((hit) => hit.id)).toEqual(['a', 'c', 'b']);
		expect(new Set(ranked.map((hit) => hit.id)).size).toBe(3);
	});
	it('respects the candidate and result limits', () => {
		const ranked = rankHybrid([], [{ id: 'a', score: 0.9 }, { id: 'b', score: 0.8 }], [], 1, 5);
		expect(ranked.map((hit) => hit.id)).toEqual(['a']);
		expect(rankHybrid([], [], ['a', 'b'], 10, 1)).toHaveLength(1);
	});
});
