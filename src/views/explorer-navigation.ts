import { zoomAt, type ExplorerView, type SpaceView, type ViewState } from '@semanticatlas/core';

export function zoomExplorerState(state: ViewState, factor: number): ViewState {
	const camera = state.camera;
	if ('scale' in camera) {
		return { ...state, camera: zoomAt(camera, camera.width / 2, camera.height / 2, factor) };
	}
	return { ...state, camera: { ...camera, distance: Math.max(0.001, camera.distance / factor) } };
}

export function zoomExplorer(view: ExplorerView | SpaceView, factor: number): void {
	view.setViewState(zoomExplorerState(view.getViewState(), factor));
}
