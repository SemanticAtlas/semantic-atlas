/**
 * Turns the notes and their references (from Obsidian's metadata cache) into the neutral data of
 * the Relations view. Pure: the caller provides the references and the link resolver, so this
 * module does not depend on the Obsidian API and is tested on its own.
 */
import type { ClusterInfo, EdgeInput, RelationsData } from '@semanticatlas/core';

export type ReferenceKind = 'link' | 'embed' | 'property';

export interface SourceReference {
	kind: ReferenceKind;
	/** Link destination as in `LinkCache.link`: path, optionally followed by `#heading` or `#^block`. */
	link: string;
	/** Original text, e.g. `[[Beta|alias]]` or `[beta](Beta.md)`. */
	original: string;
}

export interface SourceNote {
	path: string;
	title: string;
	references: SourceReference[];
	tags?: readonly string[];
}

export interface SourceAttachment {
	path: string;
	title: string;
}

/** Resolves a link path from a source note to a file path, or null when no file matches. */
export type LinkResolver = (linkpath: string, sourcePath: string) => string | null;

export interface CollectedRelations extends RelationsData {
	/** Number of references to existing files that are not notes. */
	attachmentLinks: number;
	tagsByNode: ReadonlyMap<string, readonly string[]>;
}

const linkpathOf = (link: string): string => {
	const hash = link.indexOf('#');
	return hash < 0 ? link : link.slice(0, hash);
};

const syntaxOf = (original: string): 'wiki' | 'markdown' =>
	original.startsWith('[[') || original.startsWith('![[') ? 'wiki' : 'markdown';

const isNote = (path: string): boolean => path.toLowerCase().endsWith('.md');

export function collectRelations(notes: readonly SourceNote[], resolve: LinkResolver, attachments: readonly SourceAttachment[] = []): CollectedRelations {
	const counts = new Map<string, EdgeInput>();
	const attachmentPaths = new Set(attachments.map((attachment) => attachment.path));
	let attachmentLinks = 0;
	for (const note of notes) {
		for (const ref of note.references) {
			const linkpath = linkpathOf(ref.link);
			const syntax = syntaxOf(ref.original);
			// `[[#Heading]]` points inside the note itself.
			const resolved = linkpath === '' ? note.path : resolve(linkpath, note.path);
			let edge: EdgeInput;
			if (resolved === null) {
				edge = { from: note.path, to: linkpath, kind: 'unresolved', syntax, count: 0 };
			} else if (isNote(resolved)) {
				edge = { from: note.path, to: resolved, kind: ref.kind, syntax, target: 'note', count: 0 };
			} else {
				attachmentLinks++;
				if (!attachmentPaths.has(resolved)) continue;
				edge = { from: note.path, to: resolved, kind: ref.kind, syntax, count: 0 };
			}
			const key = `${edge.from}\u0000${edge.to}\u0000${edge.kind}\u0000${syntax}`;
			const existing = counts.get(key);
			if (existing) existing.count++;
			else counts.set(key, { ...edge, count: 1 });
		}
	}
	const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
	const edges = [...counts.values()].sort(
		(a, b) => cmp(a.from, b.from) || cmp(a.to, b.to) || cmp(a.kind, b.kind) || cmp(a.syntax ?? '', b.syntax ?? ''),
	);
	return {
		nodes: [...notes.map((n) => ({ id: n.path, label: n.title })), ...attachments.map((a) => ({ id: a.path, label: a.title }))],
		edges,
		attachmentLinks,
		tagsByNode: new Map(notes.map((note) => [note.path, note.tags ?? []])),
	};
}

/** Adds semantic cluster colours without changing the links or unanalysed notes. */
export function withSemanticGroups(
	data: CollectedRelations,
	clusters: readonly Pick<ClusterInfo, 'id' | 'name' | 'members'>[],
): CollectedRelations {
	const groupOf = new Map<string, number>();
	for (const cluster of clusters) for (const id of cluster.members) groupOf.set(id, cluster.id);
	return {
		...data,
		nodes: data.nodes.map((node) => {
			const group = groupOf.get(node.id);
			return group === undefined ? node : { ...node, group };
		}),
		groups: clusters.map(({ id, name }) => ({ id, name })),
	};
}

/** Builds undirected overlays without treating them as links or suggesting existing links. */
export function relationOverlays(
	data: CollectedRelations,
	result: { notes: ReadonlyMap<string, unknown>; knn: { k: number; neighbours: Uint32Array }; suggestions: { items: readonly { a: string; b: string }[] } } | null,
	neighbourCount: number,
	suggestionCount: number,
): NonNullable<RelationsData['overlays']> {
	if (!result) return [];
	const ids = [...result.notes.keys()];
	const existing = new Set(data.nodes.map((node) => node.id));
	const keyOf = (a: string, b: string): string => JSON.stringify(a < b ? [a, b] : [b, a]);
	const overlays: NonNullable<RelationsData['overlays']> = [];
	const seen = new Set<string>();
	const k = result.knn.k;
	if (Number.isInteger(k) && k > 0) {
		for (let i = 0; i < ids.length; i++) {
			const from = ids[i]!;
			if (!existing.has(from)) continue;
			for (let j = 0; j < Math.min(k, neighbourCount); j++) {
				const to = ids[result.knn.neighbours[i * k + j] ?? ids.length];
				if (to === undefined || from === to || !existing.has(to)) continue;
				const key = keyOf(from, to);
				if (seen.has(key)) continue;
				seen.add(key);
				overlays.push({ from, to, kind: 'semantic' });
			}
		}
	}
	const linked = new Set(data.edges.filter((edge) => edge.kind !== 'unresolved').map((edge) => keyOf(edge.from, edge.to)));
	seen.clear();
	let suggestions = 0;
	for (const { a, b } of result.suggestions.items) {
		if (suggestions >= suggestionCount) break;
		const key = keyOf(a, b);
		if (a === b || !existing.has(a) || !existing.has(b) || linked.has(key) || seen.has(key)) continue;
		seen.add(key);
		overlays.push({ from: a, to: b, kind: 'suggested' });
		suggestions++;
	}
	return overlays;
}
