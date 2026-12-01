import { describe, expect, it } from 'vitest';
import type { ViewState } from '@semanticatlas/core';
import { zoomExplorerState } from '../src/views/explorer-navigation';

describe('explorer zoom', () => {
	it('zooms the 2D camera around its centre without changing selection or path', () => {
		const state: ViewState = { version: 1, kind: 'explorer', camera: { x: 2, y: 3, scale: 4, width: 400, height: 300 }, selected: 'a.md', path: ['a.md'] };
		expect(zoomExplorerState(state, 1.25)).toEqual({ ...state, camera: { x: 2, y: 3, scale: 5, width: 400, height: 300 } });
	});

	it('zooms the 3D orbit while keeping its target and orientation', () => {
		const state: ViewState = { version: 1, kind: 'space', camera: { target: [1, 2, 3], distance: 10, yaw: 0.6, pitch: 0.3 }, selected: 'b.md' };
		expect(zoomExplorerState(state, 1.25)).toEqual({ ...state, camera: { target: [1, 2, 3], distance: 8, yaw: 0.6, pitch: 0.3 } });
		expect(zoomExplorerState(state, 100000).camera).toMatchObject({ distance: 0.001 });
	});
});
