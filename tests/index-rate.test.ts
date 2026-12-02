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

	it('estimates remaining time only after enough work and accounts for a slow batch', () => {
		const rate = new IndexRate();
		rate.record(4, 6000);
		expect(rate.estimateSeconds(60)).toBeNull();
		rate.record(4, 6000);
		expect(rate.estimateSeconds(60)).toBe(90);
		expect(rate.estimateSeconds(60, 12000)).toBe(180);
		expect(rate.estimateSeconds(0)).toBeNull();
		expect(rate.estimateSeconds(Infinity)).toBeNull();
		rate.reset();
		expect(rate.estimateSeconds(60)).toBeNull();
	});

	it('uses recent batches rather than old throughput', () => {
		const rate = new IndexRate();
		rate.record(4, 100000);
		for (let i = 0; i < 20; i++) rate.record(4, 1000);
		expect(rate.estimateSeconds(80)).toBe(20);
		expect(rate.perSecond()).toBeLessThan(1);
	});

});
