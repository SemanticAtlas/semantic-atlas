import { project, viewProjection, worldToScreen, type SpaceProjection, type ViewState } from '@semanticatlas/core';
import type { FocusLink } from '../explorer/focus-links';
import type { FocusPositions } from '../explorer/focus-positions';

export interface FocusOverlayFrame {
	camera: ViewState;
	positions: FocusPositions;
	selected: string;
	linked: readonly string[];
	weak: readonly FocusLink[];
	visible: ReadonlySet<string>;
	projection: SpaceProjection;
}

/** A comparable key of a camera state ('' for none). */
export function cameraKey(state: ViewState | null): string {
	return state ? JSON.stringify(state.camera) : '';
}

/** How long to keep redrawing after this frame: longer while the camera still moves. */
const FOLLOW_MS = 150;
export function drawUntil(until: number, now: number, previous: string, next: string): number {
	return previous === next ? until : Math.max(until, now + FOLLOW_MS);
}

/**
 * A transparent annotation layer; the host graph retains pointer and keyboard control. It is
 * redrawn after the host's events and keeps following the camera while it moves (animated zoom,
 * fit or centring, whatever started it), so it never stays drawn at an old camera.
 */
export class FocusOverlay {
	private readonly canvas: HTMLCanvasElement;
	private readonly win: Window;
	private frame: number | null = null;
	private until = 0;
	private hiddenUntil = 0;
	private lastCamera = '';

	constructor(private readonly host: HTMLElement, private readonly current: () => FocusOverlayFrame | null) {
		this.win = host.ownerDocument.defaultView!;
		this.canvas = host.createEl('canvas', { cls: 'semantic-atlas-focus-overlay', attr: { 'aria-hidden': 'true' } });
		for (const name of ['pointermove', 'pointerup', 'wheel', 'keydown'] as const) host.addEventListener(name, this.onMove, true);
		host.ownerDocument.addEventListener('visibilitychange', this.onVisibility);
	}

	private readonly onMove = (): void => { this.invalidate(80); };
	private readonly onVisibility = (): void => { if (!this.host.ownerDocument.hidden) this.invalidate(100); };

	invalidate(duration = 0): void {
		this.until = Math.max(this.until, this.win.performance.now() + duration);
		if (this.frame !== null) return;
		this.frame = this.win.requestAnimationFrame(this.drawFrame);
	}

	/** Avoid drawing annotations at final coordinates while the base map is moving. */
	pauseFor(milliseconds: number): void {
		this.hiddenUntil = this.win.performance.now() + milliseconds;
		this.invalidate(milliseconds + 50);
	}

	private readonly drawFrame = (): void => {
		this.frame = null;
		const camera = this.draw();
		this.until = drawUntil(this.until, this.win.performance.now(), this.lastCamera, camera);
		this.lastCamera = camera;
		if (this.win.performance.now() < this.until && !this.host.ownerDocument.hidden && this.host.isShown()) {
			this.frame = this.win.requestAnimationFrame(this.drawFrame);
		}
	};

	/** Draws the annotations; returns the key of the camera they were drawn for. */
	private draw(): string {
		const target = this.host.querySelector<HTMLCanvasElement>('.sa-explorer-canvas, .sa-space-gl');
		const ctx = this.canvas.getContext('2d');
		if (!target || !ctx) return '';
		const host = this.host.getBoundingClientRect();
		const rect = target.getBoundingClientRect();
		const ratio = this.win.devicePixelRatio || 1;
		const width = rect.width, height = rect.height;
		this.canvas.style.left = `${rect.left - host.left}px`;
		this.canvas.style.top = `${rect.top - host.top}px`;
		this.canvas.style.width = `${width}px`;
		this.canvas.style.height = `${height}px`;
		const pixelsWide = Math.round(width * ratio), pixelsHigh = Math.round(height * ratio);
		if (this.canvas.width !== pixelsWide) this.canvas.width = pixelsWide;
		if (this.canvas.height !== pixelsHigh) this.canvas.height = pixelsHigh;
		ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
		ctx.clearRect(0, 0, width, height);
		const data = this.current();
		const key = cameraKey(data?.camera ?? null);
		if (!data || this.win.performance.now() < this.hiddenUntil || width <= 0 || height <= 0 || !data.visible.has(data.selected)) return key;
		const { positions, camera } = data;
		const indices = positions.indices;
		const matrix = camera.kind === 'space' && 'target' in camera.camera
			? viewProjection({ ...camera.camera, fov: Math.PI / 3, width, height }, data.projection) : null;
		const point = (id: string): { x: number; y: number } | null => {
			const i = indices.get(id);
			if (i === undefined || !data.visible.has(id)) return null;
			const x = positions.x[i], y = positions.y[i];
			if (x === undefined || y === undefined) return null;
			if (matrix) {
				const p = project(matrix, [x, y, positions.z?.[i] ?? 0], width, height);
				return p.visible ? p : null;
			}
			if (!('scale' in camera.camera)) return null;
			return worldToScreen({ ...camera.camera, width, height }, x, y);
		};
		const origin = point(data.selected);
		if (!origin) return key;
		const style = this.win.getComputedStyle(this.host);
		const accent = style.getPropertyValue('--interactive-accent').trim() || '#8b5cf6';
		const text = style.getPropertyValue('--text-normal').trim() || '#eeeeee';
		const background = style.getPropertyValue('--background-primary').trim() || '#111111';
		ctx.lineWidth = 2;
		ctx.strokeStyle = text;
		ctx.globalAlpha = 0.75;
		ctx.setLineDash([]);
		for (const id of data.linked) {
			const targetPoint = point(id);
			if (!targetPoint) continue;
			ctx.beginPath(); ctx.moveTo(origin.x, origin.y); ctx.lineTo(targetPoint.x, targetPoint.y); ctx.stroke();
		}
		ctx.globalAlpha = 0.9;
		ctx.strokeStyle = accent;
		ctx.setLineDash([5, 4]);
		ctx.font = '600 12px sans-serif';
		ctx.textBaseline = 'middle';
		const labels: { label: string; x: number; y: number; width: number }[] = [];
		for (const link of data.weak) {
			const p = point(link.id);
			if (!p) continue;
			ctx.beginPath(); ctx.moveTo(origin.x, origin.y); ctx.lineTo(p.x, p.y); ctx.stroke();
			if (p.x < 0 || p.y < 0 || p.x > width || p.y > height) continue;
			const label = `${Math.round(link.similarity * 100)} %`;
			const labelWidth = ctx.measureText(label).width;
			const candidates = [
				{ x: p.x + 10, y: p.y }, { x: p.x - labelWidth - 10, y: p.y },
				{ x: p.x + 10, y: p.y - 20 }, { x: p.x + 10, y: p.y + 20 },
			];
			const place = candidates.find(({ x, y }) => x >= 3 && x + labelWidth + 3 <= width && y >= 9 && y <= height - 9 &&
				labels.every((other) => x + labelWidth + 6 < other.x || x > other.x + other.width + 6 || Math.abs(y - other.y) >= 20));
			if (place) labels.push({ label, ...place, width: labelWidth });
		}
		ctx.setLineDash([]);
		for (const label of labels) {
			ctx.fillStyle = background; ctx.fillRect(label.x - 3, label.y - 9, label.width + 6, 18);
			ctx.fillStyle = text; ctx.fillText(label.label, label.x, label.y);
		}
		ctx.globalAlpha = 1;
		ctx.setLineDash([]);
		return key;
	}

	dispose(): void {
		if (this.frame !== null) this.win.cancelAnimationFrame(this.frame);
		for (const name of ['pointermove', 'pointerup', 'wheel', 'keydown'] as const) this.host.removeEventListener(name, this.onMove, true);
		this.host.ownerDocument.removeEventListener('visibilitychange', this.onVisibility);
		this.canvas.remove();
	}
}
