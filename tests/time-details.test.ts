import { describe, expect, it } from 'vitest';
import { TimeDetails, timePeriod } from '../src/analysis/time-details';
import { landscapeGrowth, type LandscapeGroups } from '../src/analysis/landscape-groups';

const groups: LandscapeGroups = {
	groups: [{ id: 1, name: 'Plants' }, { id: 2, name: 'Music' }],
	byNote: new Map([['a', 1], ['b', 1], ['c', 2], ['undated', 2], ['excluded', 1]]),
};
const dates = new Map([
	['a', Date.UTC(2024, 0, 31, 23, 59)], ['b', Date.UTC(2024, 1, 1)],
	['c', Date.UTC(2024, 0, 3)], ['excluded', Date.UTC(2027, 0, 1)],
]);
const allowed = new Set(['a', 'b', 'c', 'undated']);

describe('timeline details', () => {
	it('uses UTC for year, quarter and month boundaries', () => {
		const end = Date.UTC(2024, 2, 31, 23, 59);
		expect(timePeriod(end, 'year')).toBe('2024');
		expect(timePeriod(end, 'quarter')).toBe('2024-Q1');
		expect(timePeriod(end, 'month')).toBe('2024-03');
		expect(timePeriod(Date.UTC(2024, 3, 1), 'quarter')).toBe('2024-Q2');
	});
	it('returns exactly the notes behind group, period and intersection counts', () => {
		const details = new TimeDetails(groups, dates, 'month', allowed);
		const table = landscapeGrowth(groups, dates, 'month', allowed);
		expect(details.notes(1)).toEqual(['a', 'b']);
		expect(details.notes(undefined, '2024-01')).toEqual(['a', 'c']);
		expect(details.notes(1, '2024-01')).toEqual(['a']);
		expect(details.notes(undefined, null)).toEqual(['undated']);
		expect(details.notes(1, null)).toEqual([]);
		for (const row of table.rows) {
			for (const [i, period] of table.periods.entries()) expect(details.notes(row.id, period)).toHaveLength(row.counts[i]!);
			expect(details.notes(row.id, null)).toHaveLength(row.undated);
		}
	});
	it('supports selections containing only undated notes', () => {
		const details = new TimeDetails(groups, dates, 'year', new Set(['undated']));
		expect(details.notes(2)).toEqual(['undated']);
		expect(details.notes(2, null)).toEqual(['undated']);
		expect(details.notes(undefined, '2024')).toEqual([]);
	});
});
