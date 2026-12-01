import { describe, expect, it } from 'vitest';
import { localSemanticIds } from '../src/explorer/local';

describe('local semantic graph', () => {
	it('keeps the anchor and ranked analysed neighbours, without duplicates', () => {
		const available = new Map([['anchor', null], ['a', null], ['b', null], ['c', null]]);
		expect(localSemanticIds('anchor', ['a', 'unknown', 'a', 'anchor', 'b', 'c'], available, 3)).toEqual(['anchor', 'a', 'b']);
		expect(localSemanticIds('missing', ['a'], available)).toEqual([]);
	});
});
