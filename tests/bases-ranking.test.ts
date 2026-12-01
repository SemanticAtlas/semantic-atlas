import { describe, expect, it } from 'vitest';
import { rankBaseRows } from '../src/views/bases-ranking';

describe('Bases semantic ranking', () => {
	it('ranks only filtered rows, omits the source and counts unindexed notes', () => {
		const rows = ['source', 'b', 'missing', 'a', 'tie'].map((path) => ({ file: { path } }));
		const scores = new Map([['a', 0.9], ['b', 0.4], ['tie', 0.9], ['outside', 1]]);
		const result = rankBaseRows(rows, 'source', (_source, target) => scores.get(target) ?? null);
		expect(result.ranked.map(({ entry }) => entry.file.path)).toEqual(['a', 'tie', 'b']);
		expect(result.unindexed).toBe(1);
		expect(rows.map((entry) => entry.file.path)).toEqual(['source', 'b', 'missing', 'a', 'tie']);
	});
});
