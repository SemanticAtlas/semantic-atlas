import { describe, expect, it } from 'vitest';
import { availableSources } from '../src/research/sources';
import type { NoteHit } from '../src/indexing/query-types';

const hit = (id: string): NoteHit => ({ id, score: 1, passage: null });

describe('automatic research sources', () => {
	it('keeps the best available distinct results, in search order, up to the limit', () => {
		const hits = ['missing', 'a', 'a', 'b', 'c'].map(hit);
		expect(availableSources(hits, (id) => id !== 'missing', 2).map((value) => value.id)).toEqual(['a', 'b']);
	});

	it('returns no sources when the results are empty, unavailable or the limit is zero', () => {
		expect(availableSources([], () => true, 5)).toEqual([]);
		expect(availableSources([hit('missing')], () => false, 5)).toEqual([]);
		expect(availableSources([hit('a')], () => true, 0)).toEqual([]);
	});
});
