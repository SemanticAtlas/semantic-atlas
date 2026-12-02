import type { ExplorerEdge, ExplorerEdgeKind, ExplorerView } from '@semanticatlas/core';
import { suggestedEdgeAt } from './suggested-edge';

type Point = { id: string; x: number; y: number };
interface EdgeInteractionOptions {
	view: ExplorerView;
	maxEdges: number;
	enabled: () => boolean;
	kinds: () => readonly ExplorerEdgeKind[];
	selected: () => string | null;
	open: (from: string, to: string) => void;
}

/** Owns hit testing and pointer lifetime for suggested edges on a 2D explorer. */
export class EdgeInteraction {
	private nodes: Point[] = [];
	private edges: ExplorerEdge[] = [];
	private animationUntil = 0;
	private pointer: { x: number; y: number; id: number; selected: string | null } | null = null;

	constructor(private readonly host: HTMLElement, private readonly options: EdgeInteractionOptions) {}

	mount(): () => void {
		this.host.addEventListener('pointerdown', this.down, true);
		this.host.addEventListener('pointerup', this.up);
		this.host.addEventListener('pointercancel', this.cancel);
		return () => {
			this.host.removeEventListener('pointerdown', this.down, true);
			this.host.removeEventListener('pointerup', this.up);
			this.host.removeEventListener('pointercancel', this.cancel);
			this.pointer = null;
		};
	}

	setData(nodes: readonly Point[], edges: readonly ExplorerEdge[]): void {
		this.nodes = nodes.map(({ id, x, y }) => ({ id, x, y }));
		this.edges = [...edges];
	}

	setPositions(ids: readonly string[], x: Float32Array, y: Float32Array, animated = false): void {
		this.nodes = ids.map((id, i) => ({ id, x: x[i]!, y: y[i]! }));
		if (animated) this.animationUntil = performance.now() + 500;
	}

	moveNode(index: number, x: number, y: number): void {
		const node = this.nodes[index];
		if (node) { node.x = x; node.y = y; }
	}

	private readonly down = (event: PointerEvent): void => {
		if (event.target !== this.host.querySelector('canvas') || event.button !== 0) return;
		this.pointer = { x: event.clientX, y: event.clientY, id: event.pointerId, selected: this.options.selected() };
	};

	private readonly cancel = (): void => { this.pointer = null; };

	private readonly up = (event: PointerEvent): void => {
		const start = this.pointer;
		this.pointer = null;
		const { view } = this.options;
		if (!start || start.id !== event.pointerId || !this.options.enabled() || !this.options.kinds().includes('suggested') || performance.now() < this.animationUntil || Math.hypot(event.clientX - start.x, event.clientY - start.y) >= 4) return;
		const canvas = this.host.querySelector('canvas');
		if (!canvas) return;
		const rect = canvas.getBoundingClientRect();
		const x = event.clientX - rect.left;
		const y = event.clientY - rect.top;
		const point = view.worldAt(x, y);
		const next = view.worldAt(x + 1, y);
		const tolerance = Math.hypot(next.x - point.x, next.y - point.y) * (event.pointerType === 'touch' ? 10 : 6);
		const kinds = this.options.kinds();
		const edge = suggestedEdgeAt(point.x, point.y, tolerance, this.nodes, this.edges.filter((e) => kinds.includes(e.kind)), new Set(view.visibleIds()), this.options.maxEdges, start.selected);
		if (!edge) return;
		view.select(start.selected);
		this.options.open(this.nodes[edge.a]!.id, this.nodes[edge.b]!.id);
	};
}
