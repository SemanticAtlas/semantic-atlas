import { describe, expect, it } from 'vitest';
import { selectionCanvas, selectionOutline } from '../src/explorer/export';

describe('explorer selection exports', () => {
	it('creates one file node per note and preserves only distinct directed internal links', () => {
		const canvas = JSON.parse(selectionCanvas(['a.md', 'b.md', 'a.md'], [
			{ from: 'a.md', to: 'b.md', kind: 'link' },
			{ from: 'a.md', to: 'b.md', kind: 'embed' },
			{ from: 'b.md', to: 'a.md', kind: 'link' },
			{ from: 'a.md', to: 'missing.md', kind: 'link' },
			{ from: 'a.md', to: 'a.md', kind: 'link' },
			{ from: 'a.md', to: 'b.md', kind: 'unresolved' },
		])) as { nodes: { id: string; file: string; type: string }[]; edges: { fromNode: string; toNode: string }[] };
		expect(canvas.nodes.map((node) => [node.file, node.type])).toEqual([['a.md', 'file'], ['b.md', 'file']]);
		expect(canvas.edges).toHaveLength(2);
		expect(canvas.edges.map((edge) => [edge.fromNode, edge.toNode])).toEqual([
			[canvas.nodes[0]!.id, canvas.nodes[1]!.id], [canvas.nodes[1]!.id, canvas.nodes[0]!.id],
		]);
	});

	it('quotes excerpts without presenting them as generated conclusions', () => {
		expect(selectionOutline('Outline', 'Sources', [
			{ link: '[[A]]', excerpt: 'First line\nSecond line' }, { link: '[[B]]', excerpt: '' },
		])).toBe('# Outline\n\n## Sources\n\n- [[A]]\n\n> First line\n> Second line\n\n- [[B]]\n');
	});
});
