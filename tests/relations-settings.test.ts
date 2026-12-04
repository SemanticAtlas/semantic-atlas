import { describe, expect, it } from 'vitest';
import { DEFAULT_NODE_SCALE, NODE_SCALE_LIMITS, readNodeScale } from '../src/views/relations-settings';

describe('node size of the link graph', () => {
	it('keeps a scale between the limits, on their steps, and 1 by default', () => {
		expect(DEFAULT_NODE_SCALE).toBe(1);
		expect(NODE_SCALE_LIMITS).toEqual({ min: 0.25, max: 4, step: 0.25 });
		expect(readNodeScale(2)).toBe(2);
		expect(readNodeScale(1.3)).toBe(1.25);
		expect(readNodeScale(10)).toBe(4);
		expect(readNodeScale(0)).toBe(0.25);
		expect(readNodeScale('big')).toBe(1);
		expect(readNodeScale(undefined)).toBe(1);
		expect(readNodeScale(Number.NaN)).toBe(1);
	});
});
