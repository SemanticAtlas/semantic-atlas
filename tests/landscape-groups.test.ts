import { describe, expect, it } from 'vitest';
import type { AnalysisResult, Axis } from '@semanticatlas/core';
import { inDateRange, landscapeGroups, landscapeGrowth, titleMatches } from '../src/analysis/landscape-groups';

const result = {
	clusters: [{ id: 7, name: 'Plants', stability: 1 }, { id: 9, name: 'Music', stability: 1 }],
	notes: new Map([['a', { cluster: 7 }], ['b', { cluster: 9 }], ['missing', { cluster: 7 }]]),
} as unknown as AnalysisResult;
const vectors = new Map([['a', Float32Array.of(1, 0)], ['b', Float32Array.of(0, 1)]]);
const axes: Axis[] = [{ id: 'Plants', vector: Float32Array.of(1, 0) }, { id: 'Music', vector: Float32Array.of(0, 1) }];

describe('landscape groups', () => {
	it('groups by the nearest axis and identifies notes with no vector', () => {
		const groups = landscapeGroups(result, 'nearest', vectors, axes, 'Missing');
		expect([...groups.byNote.values()]).toEqual([0, 1, 2]);
		expect(groups.groups.map((g) => g.name)).toEqual(['Plants', 'Music', 'Missing']);
	});
	it('groups relevance into bounded centile bands and handles no axes', () => {
		const groups = landscapeGroups(result, 'relevance', vectors, axes, 'Missing');
		expect(groups.byNote.get('a')).toBeLessThan(5);
		expect(groups.byNote.get('b')).toBeLessThan(5);
		expect(groups.byNote.get('missing')).toBe(5);
		expect(landscapeGroups(result, 'nearest', vectors, [], 'Missing').groups).toEqual([{ id: 0, name: 'Missing' }]);
	});
	it('aggregates only selected notes in the timeline', () => {
		const groups = landscapeGroups(result, 'cluster', vectors, axes, 'Missing');
		const dates = new Map([['a', Date.UTC(2024, 0, 1)], ['b', Date.UTC(2025, 0, 2)]]);
		const growth = landscapeGrowth(groups, dates, 'year', new Set(['a']));
		expect(growth.periods).toEqual(['2024']);
		expect(growth.rows.map((row) => row.counts)).toEqual([[1], [0]]);
	});
	it('matches titles without case or accents and filters inclusive local dates', () => {
		expect(titleMatches('Énergie solaire', 'solaire energie')).toBe(true);
		expect(titleMatches('Énergie solaire', 'lune')).toBe(false);
		const day = Date.UTC(2024, 1, 29, 23, 59);
		expect(inDateRange(day, '2024-02-29', '2024-02-29')).toBe(true);
		expect(inDateRange(day, '2024-03-01', '')).toBe(false);
		expect(inDateRange(undefined, '', '2024-02-29')).toBe(false);
		expect(inDateRange(1e100, '', '2024-02-29')).toBe(false);
		expect(inDateRange(undefined, '', '')).toBe(true);
	});
});
