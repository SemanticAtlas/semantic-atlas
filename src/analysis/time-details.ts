import type { Period } from '@semanticatlas/core';
import type { LandscapeGroups } from './landscape-groups';

/** The same UTC periods as the core growth table. */
export function timePeriod(timestamp: number, period: Period): string {
	const date = new Date(timestamp);
	const year = date.getUTCFullYear();
	if (period === 'year') return String(year);
	if (period === 'quarter') return `${year}-Q${Math.floor(date.getUTCMonth() / 3) + 1}`;
	return `${year}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** A snapshot of exactly the notes counted by the current table and its filters. */
export class TimeDetails {
	private readonly items: { id: string; group: number; period: string | null }[];

	constructor(groups: LandscapeGroups, dates: ReadonlyMap<string, number>, period: Period, allowed: ReadonlySet<string>) {
		this.items = [...groups.byNote].filter(([id]) => allowed.has(id)).map(([id, group]) => {
			const date = dates.get(id);
			return { id, group, period: date === undefined ? null : timePeriod(date, period) };
		});
	}

	/** undefined = all periods; null = undated. */
	notes(group?: number, period?: string | null): string[] {
		return this.items.filter((item) => (group === undefined || item.group === group) && (period === undefined || item.period === period)).map((item) => item.id);
	}
}

/** The period after `key` (`2024`, `2024-Q4`, `2024-12`), as `timePeriod` writes them. */
export function nextTimePeriod(key: string, period: Period): string {
	if (period === 'year') return String(Number(key) + 1);
	const [year, rest] = key.split('-') as [string, string];
	if (period === 'quarter') {
		const q = Number(rest.slice(1));
		return q === 4 ? `${Number(year) + 1}-Q1` : `${year}-Q${q + 1}`;
	}
	const month = Number(rest);
	return month === 12 ? `${Number(year) + 1}-01` : `${year}-${String(month + 1).padStart(2, '0')}`;
}

interface PeriodTable {
	periods: string[];
	rows: { id: number; name: string; counts: number[]; undated: number }[];
	max: number;
}

/**
 * The table with empty periods added after its last one up to `until` (the current period), so
 * that the view over time reaches today. Unchanged when it already does, or has no period.
 */
export function extendToPeriod<T extends PeriodTable>(table: T, until: string, period: Period): T {
	const last = table.periods[table.periods.length - 1];
	if (last === undefined || last >= until) return table;
	const added: string[] = [];
	for (let k = nextTimePeriod(last, period); k <= until; k = nextTimePeriod(k, period)) added.push(k);
	return {
		...table,
		periods: [...table.periods, ...added],
		rows: table.rows.map((row) => ({ ...row, counts: [...row.counts, ...added.map(() => 0)] })),
	};
}

/** Horizontal scroll that puts `end` (in pixels of the content) at the right edge of the view. */
export function scrollToShowEnd(end: number, view: number, content: number): number {
	return Math.max(0, Math.min(end - view, content - view));
}
