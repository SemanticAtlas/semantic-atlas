import { describe, expect, it } from 'vitest';
import { gzipSync } from 'node:zlib';
import { gunzipBase64, threadsFor } from '../src/indexing/threads';
import { performanceDefaults, readPerformancePreset } from '../src/settings/performance';

describe('indexing threads', () => {
	it('uses half the cores, at most 4, when automatic; the number chosen otherwise', () => {
		expect(threadsFor(0, 6)).toBe(3);
		expect(threadsFor(0, 16)).toBe(4);
		expect(threadsFor(0, 1)).toBe(1);
		expect(threadsFor(0, undefined)).toBe(2);
		expect(threadsFor(8, 4)).toBe(8);
		expect(threadsFor(1, 12)).toBe(1);
	});

	describe('performance presets', () => {
		it('chooses conservative defaults on mobile and low-core machines, and scales on larger computers', () => {
			const device = { mobile: false, cores: 8, sharedMemory: true };
			expect(performanceDefaults('auto', 0, device)).toEqual({ threads: 4, shadows: true });
			expect(performanceDefaults('auto', 0, { ...device, cores: 2 })).toEqual({ threads: 1, shadows: false });
			expect(performanceDefaults('auto', 0, { ...device, mobile: true })).toEqual({ threads: 1, shadows: false });
			expect(performanceDefaults('economy', 0, device)).toEqual({ threads: 1, shadows: false });
			expect(performanceDefaults('performance', 0, device)).toEqual({ threads: 6, shadows: true });
			expect(performanceDefaults('performance', 0, { ...device, cores: 64 }).threads).toBe(8);
		});

		it('preserves custom threads, and falls back when shared memory or hardware information is unavailable', () => {
			const device = { mobile: false, cores: 8, sharedMemory: true };
			expect(performanceDefaults('custom', 3, device)).toEqual({ threads: 3, shadows: true });
			expect(performanceDefaults('performance', 0, { ...device, sharedMemory: false }).threads).toBe(1);
			expect(performanceDefaults('auto', 0, { ...device, cores: undefined }).threads).toBe(2);
			expect(performanceDefaults('auto', 0, { ...device, cores: Number.NaN }).threads).toBe(2);
			expect(readPerformancePreset('not-a-preset')).toBe('auto');
		});
	});

	it('unpacks the gzipped module embedded in main.js', async () => {
		const bytes = Uint8Array.from({ length: 5000 }, (_, i) => (i * 31) % 251);
		const packed = gzipSync(bytes, { level: 9 }).toString('base64');
		expect(await gunzipBase64(packed)).toEqual(bytes);
	});
});
