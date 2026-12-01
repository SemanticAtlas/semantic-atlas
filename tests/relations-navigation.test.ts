import { describe, expect, it } from 'vitest';
import { screenToWorld, type Camera } from '@semanticatlas/core';
import { pinchCamera } from '../src/views/relations-navigation';

const camera: Camera = { x: 10, y: 20, scale: 2, width: 400, height: 300 };

describe('pinchCamera', () => {
	it('zooms around the fingers and follows their midpoint', () => {
		const previous = { x: 100, y: 90, distance: 80 };
		const next = { x: 130, y: 110, distance: 160 };
		const anchor = screenToWorld(camera, previous.x, previous.y);
		const result = pinchCamera(camera, previous, next);
		const after = screenToWorld(result, next.x, next.y);
		expect(result.scale).toBe(4);
		expect(after.x).toBeCloseTo(anchor.x);
		expect(after.y).toBeCloseTo(anchor.y);
	});

	it('clamps the zoom and ignores coincident fingers', () => {
		const centre = { x: 200, y: 150 };
		const max = pinchCamera(camera, { ...centre, distance: 2 }, { ...centre, distance: 1000 });
		const min = pinchCamera(camera, { ...centre, distance: 1000 }, { ...centre, distance: 2 });
		expect(max.scale).toBe(64);
		expect(min.scale).toBe(1 / 64);
		expect(pinchCamera(camera, { ...centre, distance: 0 }, { ...centre, distance: 10 })).toEqual(camera);
	});
});
