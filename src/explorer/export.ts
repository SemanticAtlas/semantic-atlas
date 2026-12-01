interface Relation {
	from: string;
	to: string;
	kind: string;
}

/** Canvas file nodes and the explicit directed links between the chosen notes. */
export function selectionCanvas(paths: readonly string[], relations: readonly Relation[]): string {
	const unique = [...new Set(paths)];
	const columns = Math.max(1, Math.ceil(Math.sqrt(unique.length)));
	const id = (prefix: string, index: number): string => `${prefix}${index.toString(16).padStart(15, '0')}`;
	const nodeByPath = new Map(unique.map((path, index) => [path, id('0', index)]));
	const nodes = unique.map((path, index) => ({
		id: nodeByPath.get(path)!, type: 'file', file: path,
		x: (index % columns) * 320, y: Math.floor(index / columns) * 240, width: 280, height: 200,
	}));
	const pairs = new Set<string>();
	const edges: { id: string; fromNode: string; toNode: string; toEnd: 'arrow' }[] = [];
	for (const relation of relations) {
		const fromNode = nodeByPath.get(relation.from);
		const toNode = nodeByPath.get(relation.to);
		if (!fromNode || !toNode || fromNode === toNode || relation.kind === 'unresolved') continue;
		const key = `${fromNode}\u0000${toNode}`;
		if (pairs.has(key)) continue;
		pairs.add(key);
		edges.push({ id: id('1', edges.length), fromNode, toNode, toEnd: 'arrow' });
	}
	return `${JSON.stringify({ nodes, edges }, null, '\t')}\n`;
}

/** A source-backed outline, not an AI-generated synthesis. */
export function selectionOutline(title: string, heading: string, sources: readonly { link: string; excerpt: string }[]): string {
	const entries = sources.map(({ link, excerpt }) => {
		const quote = excerpt ? `\n\n> ${excerpt.replace(/\r?\n/g, '\n> ')}` : '';
		return `- ${link}${quote}`;
	});
	return `# ${title}\n\n## ${heading}\n\n${entries.join('\n\n')}\n`;
}
