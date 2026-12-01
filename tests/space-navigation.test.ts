import { describe, expect, it, vi } from 'vitest';
import type { SpaceView, ViewState } from '@semanticatlas/core';
import { OrbitGizmo } from '@semanticatlas/orbit-gizmo';
import { SpaceNavigation, readSpaceWidget, setSpaceOrientation, spaceOrientation } from '../src/views/space-navigation';

const gizmoMocks = vi.hoisted(() => ({ dispose: vi.fn() }));
vi.mock('@semanticatlas/orbit-gizmo', () => ({
	OrbitGizmo: vi.fn(class {
		refresh = vi.fn();
		dispose = gizmoMocks.dispose;
	}),
}));

describe('3D widget adapter', () => {
	const state: ViewState = { version: 1, kind: 'space', camera: { target: [2, 3, 4], distance: 8, yaw: 2 * Math.PI - 0.1, pitch: 0.3 }, selected: 'a' };

	it('preserves the graph target, zoom and selection when the widget changes direction', () => {
		const result = setSpaceOrientation(state, { yaw: 2 * Math.PI + Math.PI / 4, pitch: Math.PI / 4 });
		expect(result).toMatchObject({
			selected: 'a',
			camera: { target: [2, 3, 4], distance: 8, yaw: 2 * Math.PI + Math.PI / 4, pitch: Math.PI / 4 },
		});
		expect(spaceOrientation(result)).toEqual({ yaw: 2 * Math.PI + Math.PI / 4, pitch: Math.PI / 4 });
	});

	it('rejects a non-3D view instead of treating it as an orbit', () => {
		const map: ViewState = { version: 1, kind: 'explorer', camera: { x: 0, y: 0, scale: 1, width: 100, height: 100 }, selected: null };
		expect(() => spaceOrientation(map)).toThrow();
		expect(() => setSpaceOrientation(map, { yaw: 0, pitch: 0 })).toThrow();
	});

	it('restores valid widget choices and defaults invalid values to the cube', () => {
		expect(readSpaceWidget('axes')).toBe('axes');
		expect(readSpaceWidget('sphere')).toBe('sphere');
		expect(readSpaceWidget('unknown')).toBe('cube');
		expect(readSpaceWidget(null)).toBe('cube');
	});

	it('switches and restores widgets without hiding independent controls', () => {
		vi.clearAllMocks();
		class Element {
			hidden = false;
			value = '';
			checked = false;
			children: Element[] = [];
			attributes = new Map<string, string>();
			handlers = new Map<string, () => void>();
			addEventListener = vi.fn((name: string, handler: () => void) => this.handlers.set(name, handler));
			removeEventListener = vi.fn();
			remove = vi.fn();
			createDiv(): Element {
				const child = new Element();
				this.children.push(child);
				return child;
			}
			createEl(_tag: string, options?: { attr?: Record<string, string> }): Element {
				const child = this.createDiv();
				for (const [key, value] of Object.entries(options?.attr ?? {})) child.setAttribute(key, value);
				return child;
			}
			setAttribute(key: string, value: string): void { this.attributes.set(key, value); }
			getAttribute(key: string): string | null { return this.attributes.get(key) ?? null; }
			setText(): void {}
		}
		const win = { performance: { now: () => 0 }, requestAnimationFrame: vi.fn(() => 1), cancelAnimationFrame: vi.fn() };
		const host = Object.assign(new Element(), { ownerDocument: { defaultView: win } });
		const view = { getViewState: () => state } as SpaceView;
		const change = vi.fn();
		const changeWidget = vi.fn();
		const changeDisplay = vi.fn();
		const navigation = new SpaceNavigation(host as unknown as HTMLElement, view, (key) => key, {
			values: { grid: false, stars: false }, change,
		}, {
			values: { projection: 'perspective', lighting: 'exterior', appearance: 'auto', exposure: 1, shadows: true },
			change: changeDisplay,
		}, false, { value: 'cube', change: changeWidget });
		const root = host.children[0]!;
		const input = root.children[0]!.children[0]!;
		const hint = root.children[0]!.children[1]!;
		expect(root.hidden).toBe(false);
		expect(hint.hidden).toBe(false);
		expect(vi.mocked(OrbitGizmo)).not.toHaveBeenCalled();
		input.value = 'axes';
		input.handlers.get('change')!();
		expect(changeWidget).toHaveBeenCalledWith('axes');
		expect(vi.mocked(OrbitGizmo)).not.toHaveBeenCalled();
		navigation.setWidgetVisible(true);
		expect(hint.hidden).toBe(true);
		expect(vi.mocked(OrbitGizmo)).toHaveBeenCalledTimes(1);
		expect(vi.mocked(OrbitGizmo)).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ variant: 'axes' }));
		input.value = 'sphere';
		input.handlers.get('change')!();
		expect(changeWidget).toHaveBeenLastCalledWith('sphere');
		expect(gizmoMocks.dispose).toHaveBeenCalledOnce();
		expect(vi.mocked(OrbitGizmo)).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ variant: 'sphere' }));
		navigation.setWidgetVisible(false);
		expect(hint.hidden).toBe(false);
		expect(gizmoMocks.dispose).toHaveBeenCalledTimes(2);
		expect(win.cancelAnimationFrame).toHaveBeenCalledWith(1);
		expect(root.hidden).toBe(false);
		root.children[2]!.children[0]!.handlers.get('click')!();
		expect(change).toHaveBeenCalledWith('grid', true);
		const shadows = root.children[3]!.children[4]!.children[0]!;
		expect(shadows.checked).toBe(true);
		shadows.checked = false;
		shadows.handlers.get('change')!();
		expect(changeDisplay).toHaveBeenLastCalledWith(expect.objectContaining({ shadows: false }));
		navigation.setDisplay({ projection: 'perspective', lighting: 'exterior', appearance: 'auto', exposure: 1, shadows: true });
		expect(shadows.checked).toBe(true);
		navigation.setWidgetVariant('cube');
		expect(input.value).toBe('cube');
		navigation.setWidgetVisible(true);
		expect(vi.mocked(OrbitGizmo)).toHaveBeenCalledTimes(3);
		expect(vi.mocked(OrbitGizmo)).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ variant: 'cube' }));
		navigation.dispose();
		expect(gizmoMocks.dispose).toHaveBeenCalledTimes(3);
		const hostWithoutControls = Object.assign(new Element(), { ownerDocument: { defaultView: win } });
		const hidden = new SpaceNavigation(hostWithoutControls as unknown as HTMLElement, view, (key) => key, undefined, undefined, false);
		expect(hostWithoutControls.children[0]!.hidden).toBe(true);
		hidden.setWidgetVisible(true);
		expect(hostWithoutControls.children[0]!.hidden).toBe(false);
		hidden.setWidgetVisible(false);
		expect(hostWithoutControls.children[0]!.hidden).toBe(true);
		hidden.dispose();
	});
});
