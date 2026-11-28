import { describe, expect, it } from 'vitest';
import { gzipSync } from 'node:zlib';
import { gunzipBase64, threadsFor } from '../src/indexing/threads';

describe('indexing threads', () => {
	it('uses half the cores, at most 4, when automatic; the number chosen otherwise', () => {
		expect(threadsFor(0, 6)).toBe(3);
		expect(threadsFor(0, 16)).toBe(4);
		expect(threadsFor(0, 1)).toBe(1);
		expect(threadsFor(0, undefined)).toBe(2);
		expect(threadsFor(8, 4)).toBe(8);
		expect(threadsFor(1, 12)).toBe(1);
	});

	it('unpacks the gzipped module embedded in main.js', async () => {
		const bytes = Uint8Array.from({ length: 5000 }, (_, i) => (i * 31) % 251);
		const packed = gzipSync(bytes, { level: 9 }).toString('base64');
		expect(await gunzipBase64(packed)).toEqual(bytes);
	});
});
