import { fitCamera, zoomAt, type Camera, type RelationsView, type ViewState } from '@semanticatlas/core';

interface Point {
	x: number;
	y: number;
}

interface Pinch extends Point {
	distance: number;
}

function camera2d(state: ViewState): Camera {
	if (!('scale' in state.camera)) throw new Error('The link graph requires a 2D camera');
	return state.camera;
}

export function pinchCamera(camera: Camera, previous: Pinch, next: Pinch): Camera {
	if (previous.distance < 1 || next.distance < 1) return camera;
	const zoomed = zoomAt(camera, previous.x, previous.y, next.distance / previous.distance);
	return {
		...zoomed,
		x: zoomed.x - (next.x - previous.x) / zoomed.scale,
		y: zoomed.y - (next.y - previous.y) / zoomed.scale,
	};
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

export function installRelationsPinch(canvas: HTMLCanvasElement, graph: RelationsView): () => void {
	const pointers = new Map<number, Point>();
	let pinching = false;
	let previous: Pinch | null = null;
	const position = (event: PointerEvent): Point => {
		const rect = canvas.getBoundingClientRect();
		return { x: event.clientX - rect.left, y: event.clientY - rect.top };
	};
	const measure = (): Pinch | null => {
		const [a, b] = [...pointers.values()];
		if (!a || !b) return null;
		return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) };
	};
	const down = (event: PointerEvent): void => {
		if (event.pointerType !== 'touch') return;
		pointers.set(event.pointerId, position(event));
		if (!pinching && pointers.size === 2) {
			pinching = true;
			previous = measure();
			const win = canvas.ownerDocument.defaultView;
			if (!win) throw new Error('The graph window is unavailable');
			canvas.dispatchEvent(new win.Event('pointercancel'));
		}
		if (pinching) {
			event.stopImmediatePropagation();
			canvas.setPointerCapture(event.pointerId);
		}
	};
	const move = (event: PointerEvent): void => {
		if (event.pointerType !== 'touch' || !pointers.has(event.pointerId)) return;
		pointers.set(event.pointerId, position(event));
		if (!pinching) return;
		event.stopImmediatePropagation();
		const next = measure();
		if (previous && next) {
			const state = graph.getViewState();
			graph.setViewState({ ...state, camera: pinchCamera(camera2d(state), previous, next) });
		}
		previous = next;
	};
	const end = (event: PointerEvent): void => {
		if (event.pointerType !== 'touch' || !pointers.has(event.pointerId)) return;
		pointers.delete(event.pointerId);
		if (pinching) {
			event.stopImmediatePropagation();
			previous = null;
			if (pointers.size === 0) pinching = false;
		}
	};
	canvas.addEventListener('pointerdown', down, true);
	canvas.addEventListener('pointermove', move, true);
	canvas.addEventListener('pointerup', end, true);
	canvas.addEventListener('pointercancel', end, true);
	return () => {
		canvas.removeEventListener('pointerdown', down, true);
		canvas.removeEventListener('pointermove', move, true);
		canvas.removeEventListener('pointerup', end, true);
		canvas.removeEventListener('pointercancel', end, true);
	};
}
