import type { ExplorerEdge, ExplorerEdgeKind } from '@semanticatlas/core';

const EDGE_MASK = { link: 1, embed: 2, property: 4, suggested: 0 } as const;

export interface FocusLink {
	id: string;
	/** Cosine similarity, not a probability that the notes should be linked. */
	similarity: number;
}

/** Adjacency is built once per graph, so selecting a note doesn't scan all links. */
export class FocusLinks {
	private readonly index = new Map<string, number>();
	private readonly linked = new Map<number, Map<number, number>>();

	constructor(
		private readonly ids: readonly string[],
		edges: readonly ExplorerEdge[],
		private readonly knn: { k: number; neighbours: Uint32Array; similarities: Float32Array },
	) {
		ids.forEach((id, i) => this.index.set(id, i));
		for (const { a, b, kind } of edges) {
			if (kind === 'suggested' || a === b || !ids[a] || !ids[b]) continue;
			this.add(a, b, kind);
			this.add(b, a, kind);
		}
	}

	private add(a: number, b: number, kind: ExplorerEdgeKind): void {
		let others = this.linked.get(a);
		if (!others) this.linked.set(a, others = new Map<number, number>());
		others.set(b, (others.get(b) ?? 0) | EDGE_MASK[kind]);
	}

	forNote(id: string, kinds: readonly ExplorerEdgeKind[]): { linked: string[]; weak: FocusLink[] } {
		const i = this.index.get(id);
		if (i === undefined) return { linked: [], weak: [] };
		const neighbours = this.linked.get(i) ?? new Map<number, number>();
		const enabled = kinds.reduce((mask, kind) => mask | EDGE_MASK[kind], 0);
		const linked = [...neighbours].filter(([, edgeKinds]) => (edgeKinds & enabled) !== 0).map(([j]) => this.ids[j]!);
		const weak: FocusLink[] = [];
		const seen = new Set<number>();
		for (let r = 0; r < this.knn.k; r++) {
			const offset: number = i * this.knn.k + r;
			const j: number | undefined = this.knn.neighbours[offset];
			const similarity = this.knn.similarities[offset];
			if (j === undefined || j === i || j >= this.ids.length || seen.has(j) || neighbours.has(j) || similarity === undefined || !Number.isFinite(similarity)) continue;
			seen.add(j);
			weak.push({ id: this.ids[j]!, similarity: Math.max(-1, Math.min(1, similarity)) });
		}
		return { linked, weak };
	}
}
