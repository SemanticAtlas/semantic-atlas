import type { RelationsNodeStyle } from '@semanticatlas/core';
import { relationsQuery } from './relations-query';

export interface RelationsGroup {
	query: string;
	colour: string;
}

export function readRelationsGroups(value: unknown): RelationsGroup[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((item: unknown) => {
		if (typeof item !== 'object' || item === null || !('query' in item) || !('colour' in item)) return [];
		if (typeof item.query !== 'string' || typeof item.colour !== 'string' || !/^#[0-9a-f]{6}$/i.test(item.colour)) return [];
		return [{ query: item.query, colour: item.colour }];
	});
}

/** The first matching non-empty group overrides the underlying colour. */
export function applyRelationsGroups(
	nodes: readonly { id: string; label: string }[],
	styles: RelationsNodeStyle[],
	groups: readonly RelationsGroup[],
	label: (query: string) => string,
	tagsByNode?: ReadonlyMap<string, readonly string[]>,
): number[] {
	const queries = groups.map((group) => group.query.trim() ? relationsQuery(group.query) : null);
	const counts = groups.map(() => 0);
	for (let i = 0; i < nodes.length; i++) {
		const node = nodes[i]!;
		const index = queries.findIndex((query) => query?.(node, tagsByNode?.get(node.id) ?? []));
		if (index < 0) continue;
		const style = styles[i];
		if (!style || style.id !== node.id) throw new Error('Relations styles do not match nodes');
		style.colour = groups[index]!.colour;
		style.colourLabel = label(groups[index]!.query.trim());
		counts[index]!++;
	}
	return counts;
}
