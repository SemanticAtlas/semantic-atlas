// Zoom and fit for the link graph's buttons; pinching is the core view's own (core 0.25.0).
import { fitCamera, zoomAt, type Camera, type RelationsView, type ViewState } from '@semanticatlas/core';

function camera2d(state: ViewState): Camera {
	if (!('scale' in state.camera)) throw new Error('The link graph requires a 2D camera');
	return state.camera;
}

export function zoomRelations(graph: RelationsView, factor: number): void {
	const state = graph.getViewState();
	const camera = camera2d(state);
	graph.setViewState({ ...state, camera: zoomAt(camera, camera.width / 2, camera.height / 2, factor) });
}

export function fitRelations(graph: RelationsView): void {
	const state = graph.getViewState();
	const camera = camera2d(state);
	const { x, y } = graph.positions();
	graph.setViewState({
		...state,
		camera: fitCamera(x, y, camera.width, camera.height, { top: 24, right: camera.width / 3, bottom: 24, left: 24 }),
	});
}
