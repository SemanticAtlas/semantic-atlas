import { describe, expect, it } from 'vitest';
import { VectorIndex, type ChunkRecord } from '@semanticatlas/core';
import { passageResultKey, passageResults } from '../src/indexing/passage-results';

describe('passage search results', () => {
	it('keeps individual passages in ranking order, including multiple from one note', () => {
		const chunks: ChunkRecord[] = [
			{ start: 0, end: 15, headings: ['First'], tokens: 2, vector: new Float32Array([1]) },
			{ start: 16, end: 30, headings: ['Second'], tokens: 2, vector: new Float32Array([1]) },
		];
		const hits = passageResults([
			{ id: 'a.md\u00001', score: 0.9 },
			{ id: 'a.md\u00000', score: 0.8 },
			{ id: 'missing.md\u00000', score: 0.7 },
		], new Map([['a.md', chunks]]));
		expect(hits.map((hit) => [hit.id, hit.passage?.start, hit.passage?.headings])).toEqual([
			['a.md', 16, ['Second']], ['a.md', 0, ['First']],
		]);
		expect(passageResultKey('a.md', 16, 30)).not.toBe(passageResultKey('a.md', 0, 15));
	});

	it('preserves semantic vector ranking across passages rather than collapsing to notes', () => {
		const chunks: ChunkRecord[] = [
			{ start: 0, end: 10, headings: ['A'], tokens: 2, vector: new Float32Array([1, 0]) },
			{ start: 11, end: 20, headings: ['B'], tokens: 2, vector: new Float32Array([0.8, 0.6]) },
		];
		const other: ChunkRecord[] = [{ start: 0, end: 10, headings: [], tokens: 2, vector: new Float32Array([0, 1]) }];
		const index = new VectorIndex(2);
		index.set('a.md\u00000', chunks[0]!.vector);
		index.set('a.md\u00001', chunks[1]!.vector);
		index.set('b.md\u00000', other[0]!.vector);
		const hits = passageResults(index.search(new Float32Array([1, 0]), 3), new Map([['a.md', chunks], ['b.md', other]]));
		expect(hits.map((hit) => [hit.id, hit.passage?.start])).toEqual([['a.md', 0], ['a.md', 11], ['b.md', 0]]);
	});
});
