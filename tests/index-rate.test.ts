import { describe, expect, it } from 'vitest';
import { IndexRate } from '../src/indexing/rate';

describe('indexing throughput', () => {
	it('uses successful notes and active batch time and resets between passes', () => {
		const rate = new IndexRate();
		expect(rate.perSecond()).toBeNull();
		rate.record(2, 1000);
		expect(rate.perSecond()).toBe(2);
		rate.record(0, 1000);
		expect(rate.perSecond()).toBe(1);
		rate.record(1, 2000);
		expect(rate.perSecond()).toBe(0.75);
		rate.reset();
		expect(rate.perSecond()).toBeNull();
	});
});
