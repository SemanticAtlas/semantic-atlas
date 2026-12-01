import { describe, expect, it } from 'vitest';
import { DEFAULT_SPACE_DISPLAY, readSpaceDisplay } from '../src/views/space-display';

describe('3D display settings', () => {
	it('restores valid choices independently', () => {
		expect(readSpaceDisplay({ projection: 'orthographic', lighting: 'interior', appearance: 'dark', exposure: 1.5 }))
			.toEqual({ projection: 'orthographic', lighting: 'interior', appearance: 'dark', exposure: 1.5, shadows: true });
	});

	it('sanitizes invalid saved settings and limits exposure', () => {
		expect(readSpaceDisplay(null)).toEqual(DEFAULT_SPACE_DISPLAY);
		expect(readSpaceDisplay({ projection: 'invalid', exposure: Number.NaN })).toEqual(DEFAULT_SPACE_DISPLAY);
		expect(readSpaceDisplay({ exposure: -5 }).exposure).toBe(0.25);
		expect(readSpaceDisplay({ exposure: 5 }).exposure).toBe(2);
		expect(readSpaceDisplay({ shadows: false }).shadows).toBe(false);
		expect(readSpaceDisplay({ shadows: 'false' }).shadows).toBe(true);
	});
});
