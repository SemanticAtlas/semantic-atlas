import type { ExplorerEdge } from '@semanticatlas/core';

/** Find the closest visible suggested segment in screen-equivalent world coordinates. */
export function suggestedEdgeAt(
	x: number, y: number, tolerance: number, nodes: readonly { id: string; x: number; y: number }[],
	edges: readonly ExplorerEdge[], visible: ReadonlySet<string>, maxEdges: number, selected: string | null,
): ExplorerEdge | null {
	// Match the renderer's edge limit, including every enabled edge kind supplied by the host.
	const shown = edges.filter((e) => nodes[e.a] && nodes[e.b] && visible.has(nodes[e.a]!.id) && visible.has(nodes[e.b]!.id));
	const limited = shown.length > maxEdges;
	let best: ExplorerEdge | null = null;
	let distance = tolerance;
	// A note click must continue selecting the note, even where an edge meets it.
	if (nodes.some((n) => visible.has(n.id) && Math.hypot(n.x - x, n.y - y) <= tolerance * 2.2)) return null;
	for (const edge of shown) {
		if (edge.kind !== 'suggested') continue;
		const a = nodes[edge.a]!; const b = nodes[edge.b]!;
		if (limited && a.id !== selected && b.id !== selected) continue;
		const dx = b.x - a.x; const dy = b.y - a.y;
		const length = dx * dx + dy * dy;
		if (length === 0) continue;
		const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / length));
		const d = Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy));
		if (d < distance) { best = edge; distance = d; }
	}
	return best;
}
