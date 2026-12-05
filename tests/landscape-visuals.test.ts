import { describe, expect, it } from 'vitest';
import { chartTicks, meterValue, timelineChart } from '../src/analysis/landscape-visuals';

describe('landscape visual data', () => {
	it('keeps negative values and reports unavailable measures without inventing a score', () => {
		expect(meterValue(-0.2, -1, 1)).toEqual({ value: -0.2, min: -1, max: 1 });
		expect(meterValue(Number.NaN, -1, 1)).toBeNull();
		expect(meterValue(Infinity, -1, 1)).toBeNull();
		expect(meterValue(3, -1, 1)).toBeNull();
	});

	it('uses the same group counts and date periods as the filtered table', () => {
		const chart = timelineChart({ periods: ['2023', '2024'], rows: [
			{ id: 1, name: 'Plants', counts: [2, 0], undated: 9 },
			{ id: 2, name: 'Music', counts: [1, 4], undated: 1 },
		], max: 4 });
		expect(chart.periods).toEqual(['2023', '2024']);
		expect(chart.max).toBe(4);
		expect(chart.series).toEqual([{ id: 1, name: 'Plants', counts: [2, 0] }, { id: 2, name: 'Music', counts: [1, 4] }]);
	});

	it('handles empty and undated-only results without a fabricated point', () => {
		const chart = timelineChart({ periods: [], rows: [{ id: 2, name: 'Music', counts: [], undated: 5 }], max: 0 });
		expect(chart.periods).toEqual([]);
		expect(chart.series[0]!.counts).toEqual([]);
		expect(chart.max).toBe(0);
	});
});

describe('the y axis of the chart over time', () => {
	it('labels zero, the middle and the maximum, without repeating a value', () => {
		expect(chartTicks(10)).toEqual([0, 5, 10]);
		expect(chartTicks(7)).toEqual([0, 4, 7]);
		expect(chartTicks(1)).toEqual([0, 1]);
		expect(chartTicks(0)).toEqual([0]);
	});
});
