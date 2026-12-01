import type { LinkLayer } from '@semanticatlas/core';
import type { CollectedRelations } from '../adapter/collect';
import { relationsQuery } from './relations-query';

export interface RelationsFilter {
	query: string;
	hideOrphans: boolean;
	showUnresolved: boolean;
	layers: readonly LinkLayer[];
}

/** Filters by name, path or tag, then removes nodes with no visible explicit links. */
export function filterRelations(data: CollectedRelations, filter: RelationsFilter): CollectedRelations {
	const match = relationsQuery(filter.query);
	const candidates = data.nodes.filter((node) => match(node, data.tagsByNode.get(node.id) ?? []));
	const candidateIds = new Set(candidates.map((node) => node.id));
	const edges = data.edges.filter((edge) => candidateIds.has(edge.from) && (edge.kind === 'unresolved' || candidateIds.has(edge.to)));
	if (!filter.hideOrphans) return { ...data, nodes: candidates, edges };
	const connected = new Set<string>();
	for (const edge of edges) {
		if (edge.kind === 'unresolved') {
			if (filter.showUnresolved) connected.add(edge.from);
		} else if (filter.layers.includes(edge.kind)) {
			connected.add(edge.from);
			connected.add(edge.to);
		}
	}
	const nodes = candidates.filter((node) => connected.has(node.id));
	const ids = new Set(nodes.map((node) => node.id));
	return { ...data, nodes, edges: edges.filter((edge) => ids.has(edge.from) && (edge.kind === 'unresolved' || ids.has(edge.to))) };
}
