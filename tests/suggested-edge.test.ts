import { describe, expect, it } from 'vitest';
import type { ExplorerEdge } from '@semanticatlas/core';
import { suggestedEdgeAt } from '../src/explorer/suggested-edge';
import { appendPropertyLink, propertyLinkPath } from '../src/explorer/property-link';

const nodes = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 100, y: 0 }, { id: 'c', x: 100, y: 30 }];
const edges: ExplorerEdge[] = [{ a: 0, b: 1, kind: 'suggested' }, { a: 0, b: 2, kind: 'link' }];
const visible = new Set(nodes.map((n) => n.id));

describe('suggested edge selection', () => {
	it('finds a nearby visible suggested segment without intercepting notes', () => {
		expect(suggestedEdgeAt(50, 2, 5, nodes, edges, visible, 100, null)).toEqual(edges[0]);
		expect(suggestedEdgeAt(0, 0, 5, nodes, edges, visible, 100, null)).toBeNull();
		expect(suggestedEdgeAt(50, 20, 5, nodes, edges, visible, 100, null)).toBeNull();
		expect(suggestedEdgeAt(50, 2, 5, nodes, edges, new Set(['a']), 100, null)).toBeNull();
	});
	it('honours the renderer edge limit', () => {
		expect(suggestedEdgeAt(50, 2, 5, nodes, edges, visible, 1, null)).toBeNull();
		expect(suggestedEdgeAt(50, 2, 5, nodes, edges, visible, 1, 'a')).toEqual(edges[0]);
	});
});

describe('property link', () => {
	const isTarget = (s: string) => s === '[[target]]';
	it('keeps existing text and list values', () => {
		expect(appendPropertyLink(undefined, '[[target]]', isTarget)).toEqual(['[[target]]']);
		expect(appendPropertyLink('[[old]]', '[[target]]', isTarget)).toEqual(['[[old]]', '[[target]]']);
		expect(appendPropertyLink(['one', 'two'], '[[target]]', isTarget)).toEqual(['one', 'two', '[[target]]']);
	});
	it('rejects duplicates and incompatible values instead of overwriting them', () => {
		expect(() => appendPropertyLink(['[[target]]'], '[[target]]', isTarget)).toThrow('duplicate');
		expect(() => appendPropertyLink([1], '[[target]]', isTarget)).toThrow('incompatible');
		expect(() => appendPropertyLink({ key: 'value' }, '[[target]]', isTarget)).toThrow('incompatible');
	});
	it('recognises wiki links, aliases and encoded Markdown links', () => {
		expect(propertyLinkPath('[[Folder/Note#heading|Label]]')).toBe('Folder/Note#heading');
		expect(propertyLinkPath('[Label](Folder/My%20note.md)')).toBe('Folder/My note.md');
		expect(propertyLinkPath('ordinary text')).toBeNull();
	});
});
