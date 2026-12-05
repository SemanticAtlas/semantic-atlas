import { describe, expect, it } from 'vitest';
import { TimeDetails, extendToPeriod, nextTimePeriod, scrollToShowEnd, timePeriod } from '../src/analysis/time-details';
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

describe('the current period in the view over time', () => {
	const table = (periods: string[]) => ({ periods, rows: [{ id: 1, name: 'Plants', counts: periods.map(() => 1), undated: 2 }], max: 1 });

	it('steps to the next year, quarter and month, across the end of a year', () => {
		expect(nextTimePeriod('2024', 'year')).toBe('2025');
		expect(nextTimePeriod('2024-Q4', 'quarter')).toBe('2025-Q1');
		expect(nextTimePeriod('2024-Q2', 'quarter')).toBe('2024-Q3');
		expect(nextTimePeriod('2024-12', 'month')).toBe('2025-01');
		expect(nextTimePeriod('2024-09', 'month')).toBe('2024-10');
	});

	it('extends the periods with empty ones up to the current period, so that it can be shown', () => {
		const extended = extendToPeriod(table(['2024-10', '2024-11']), '2025-01', 'month');
		expect(extended.periods).toEqual(['2024-10', '2024-11', '2024-12', '2025-01']);
		expect(extended.rows[0]!.counts).toEqual([1, 1, 0, 0]);
		expect(extended.rows[0]!.undated).toBe(2);
		expect(extended.max).toBe(1);
	});

	it('keeps the periods when they already reach it (notes dated in the future), or when there is none', () => {
		const future = table(['2024-12', '2025-01', '2025-02']);
		expect(extendToPeriod(future, '2025-01', 'month')).toBe(future);
		const empty = table([]);
		expect(extendToPeriod(empty, '2025-01', 'month')).toBe(empty);
	});

	it('scrolls so that the end of the current period is at the right edge of the view', () => {
		expect(scrollToShowEnd(900, 400, 1200)).toBe(500);
		expect(scrollToShowEnd(300, 400, 1200)).toBe(0);
		expect(scrollToShowEnd(1200, 400, 1200)).toBe(800);
		expect(scrollToShowEnd(1300, 400, 1200)).toBe(800);
		expect(scrollToShowEnd(500, 800, 600)).toBe(0);
	});
});
