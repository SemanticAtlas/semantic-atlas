import { describe, expect, it } from 'vitest';
import type { ViewState } from '@semanticatlas/core';
import { cameraKey, drawUntil } from '../src/views/focus-overlay';

const map = (x: number, scale: number): ViewState => ({ kind: 'map', camera: { x, y: 0, scale }, selected: null } as unknown as ViewState);

describe('focus overlay follows the camera', () => {
	it('tells two camera states apart, and the same state again', () => {
		expect(cameraKey(map(1, 2))).toBe(cameraKey(map(1, 2)));
		expect(cameraKey(map(1, 2))).not.toBe(cameraKey(map(1, 2.5)));
		expect(cameraKey(map(1, 2))).not.toBe(cameraKey(map(3, 2)));
		expect(cameraKey(null)).toBe('');
	});

	it('keeps redrawing while the camera moves (an animated zoom or fit), and stops once it is still', () => {
		// The camera moved since the last frame: draw again for a while.
		expect(drawUntil(1000, 1000, 'a', 'b')).toBe(1150);
		// A longer window already asked for is kept.
		expect(drawUntil(2000, 1000, 'a', 'b')).toBe(2000);
		// Still camera: the window is unchanged and the loop ends with it.
		expect(drawUntil(1000, 1000, 'b', 'b')).toBe(1000);
	});
});
