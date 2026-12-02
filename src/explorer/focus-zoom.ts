import { fitCamera, fitOrbit, type ViewState } from '@semanticatlas/core';
import type { FocusPositions } from './focus-positions';

/** A focus move must never zoom out when the user has already moved closer. */
export function focusZoom(state: ViewState, positions: FocusPositions, visible: ReadonlySet<string>, width: number, height: number): number {
	const indices = positions.ids.flatMap((id, i) => visible.has(id) ? [i] : []);
	if (indices.length === 0 || width <= 0 || height <= 0) return 2.5;
	const x = Float32Array.from(indices, (i) => positions.x[i]!);
	const y = Float32Array.from(indices, (i) => positions.y[i]!);
	const camera = state.camera;
	if ('scale' in camera) {
		const fit = fitCamera(x, y, width, height, 28);
		return Math.max(2.5, camera.scale / fit.scale);
	}
	const z = Float32Array.from(indices, (i) => positions.z?.[i] ?? 0);
	const fit = fitOrbit(x, y, z, { ...camera, width, height, fov: Math.PI / 3 });
	return Math.max(2.5, fit.distance / camera.distance);
}
