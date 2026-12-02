import type { ExplorerEdge } from '@semanticatlas/core';
import { titleMatches } from '../analysis/landscape-groups';

/** Keep edge endpoints consistent when a 3D title filter hides notes. */
export function filterSpace(ids: readonly string[], label: (id: string) => string, query: string, edges: readonly ExplorerEdge[]) {
	const visible = ids.flatMap((id, i) => titleMatches(label(id), query) ? [i] : []);
	const index = new Map(visible.map((old, i) => [ids[old]!, i]));
	const remap = new Map(visible.map((old, i) => [old, i]));
	const links = edges.flatMap((edge) => {
		const a = remap.get(edge.a), b = remap.get(edge.b);
		return a !== undefined && b !== undefined ? [{ ...edge, a, b }] : [];
	});
	return { visible, index, edges: links };
}
