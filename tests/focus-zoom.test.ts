import { describe, expect, it } from 'vitest';
import { fitCamera, fitOrbit, type ViewState } from '@semanticatlas/core';
import { focusZoom } from '../src/explorer/focus-zoom';

const positions = { ids: ['a', 'b'], indices: new Map([['a', 0], ['b', 1]]), x: Float32Array.from([-2, 2]), y: Float32Array.from([-1, 1]), z: Float32Array.from([-1, 1]) };
const visible = new Set(positions.ids);
describe('focus zoom', () => {
	it('zooms in from a fitted 2D map and preserves a closer zoom', () => {
		const fit = fitCamera(positions.x, positions.y, 800, 600, 28);
		const view: ViewState = { version: 1, kind: 'explorer', selected: null, camera: fit };
		expect(focusZoom(view, positions, visible, 800, 600)).toBe(2.5);
		view.camera = { ...fit, scale: fit.scale * 4 };
		expect(focusZoom(view, positions, visible, 800, 600)).toBeCloseTo(4);
	});
	it('zooms in from a fitted 3D view and preserves a closer zoom', () => {
		const orbit = fitOrbit(positions.x, positions.y, positions.z, { target: [0, 0, 0], yaw: 0.6, pitch: 0.3, distance: 10, fov: Math.PI / 3, width: 800, height: 600 });
		const view: ViewState = { version: 1, kind: 'space', selected: null, camera: orbit };
		expect(focusZoom(view, positions, visible, 800, 600)).toBeCloseTo(2.5);
		view.camera = { ...orbit, distance: orbit.distance / 4 };
		expect(focusZoom(view, positions, visible, 800, 600)).toBeCloseTo(4);
	});
});
