import { describe, expect, it } from 'vitest';
import { FocusLinks } from '../src/explorer/focus-links';

describe('selected note connections', () => {
	it('separates actual links from semantic neighbours, respects link filters and deduplicates pairs', () => {
		const focus = new FocusLinks(['a', 'b', 'c', 'd'], [
			{ a: 0, b: 1, kind: 'link' }, { a: 1, b: 0, kind: 'property' }, { a: 0, b: 2, kind: 'embed' },
			{ a: 0, b: 3, kind: 'suggested' },
		], { k: 4, neighbours: Uint32Array.from([1, 2, 3, 3]), similarities: Float32Array.from([0.9, 0.8, 0.6, 0.6]) });
		const result = focus.forNote('a', ['link']);
		expect(result.linked).toEqual(['b']);
		expect(result.weak.map((x) => x.id)).toEqual(['d']);
		expect(result.weak[0]!.similarity).toBeCloseTo(0.6);
		expect(focus.forNote('missing', ['link'])).toEqual({ linked: [], weak: [] });
	});
	it('ignores invalid and non-finite neighbour data', () => {
		const focus = new FocusLinks(['a', 'b'], [], { k: 3, neighbours: Uint32Array.from([0, 99, 1]), similarities: Float32Array.from([1, 0.8, NaN]) });
		expect(focus.forNote('a', [])).toEqual({ linked: [], weak: [] });
	});
});
