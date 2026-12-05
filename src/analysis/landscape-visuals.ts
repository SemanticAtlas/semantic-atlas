import type { landscapeGrowth } from './landscape-groups';

export interface MeterValue { value: number; min: number; max: number }

/** Values outside their meaningful range or unavailable are not displayed as a score. */
export function meterValue(value: number, min: number, max: number): MeterValue | null {
	if (!Number.isFinite(value) || !Number.isFinite(min) || !Number.isFinite(max) || min >= max || value < min || value > max) return null;
	return { value, min, max };
}

/** The chart uses the exact filtered, grouped counts already computed for the table. */
export function timelineChart(table: ReturnType<typeof landscapeGrowth>): { periods: string[]; max: number; series: { id: number; name: string; counts: number[] }[] } {
	return { periods: [...table.periods], max: table.max, series: table.rows.map((row) => ({ id: row.id, name: row.name, counts: [...row.counts] })) };
}

/** Values labelled on the y axis of the chart over time: zero, the middle and the maximum. */
export function chartTicks(max: number): number[] {
	return [...new Set([0, Math.round(max / 2), max])].filter((v) => v <= max);
}
