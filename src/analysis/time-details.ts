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
