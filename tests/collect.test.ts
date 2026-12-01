import { describe, expect, it } from 'vitest';
import { collectRelations, relationOverlays, withSemanticGroups, type SourceNote } from '../src/adapter/collect';
import { readRelationsForces } from '../src/views/relations-settings';

// A resolver like metadataCache.getFirstLinkpathDest: link path + source path -> target path.
const files = new Set(['Alpha.md', 'notes/Beta.md', 'Gamma.md', 'img/photo.png']);
const resolve = (linkpath: string): string | null => {
	const candidates = [...files].filter((f) => f === linkpath || f === `${linkpath}.md` || f.endsWith(`/${linkpath}.md`) || f.endsWith(`/${linkpath}`));
	return candidates[0] ?? null;
};

const notes: SourceNote[] = [
	{
		path: 'Alpha.md',
		title: 'Alpha',
		references: [
			{ kind: 'link', link: 'Beta', original: '[[Beta]]' },
			{ kind: 'link', link: 'Beta#Heading', original: '[[Beta#Heading|the beta]]' },
			{ kind: 'link', link: 'Gamma.md', original: '[gamma](Gamma.md)' },
			{ kind: 'embed', link: 'Gamma', original: '![[Gamma]]' },
			{ kind: 'embed', link: 'photo.png', original: '![[photo.png]]' },
			{ kind: 'link', link: 'Not yet', original: '[[Not yet]]' },
			{ kind: 'link', link: 'Not yet', original: '[[Not yet]]' },
		],
	},
	{ path: 'notes/Beta.md', title: 'Beta', references: [{ kind: 'property', link: 'Alpha', original: '[[Alpha]]' }] },
	{ path: 'Gamma.md', title: 'Gamma', references: [] },
];

describe('collectRelations', () => {
	const data = collectRelations(notes, resolve);

	it('lists every Markdown note with its title', () => {
		expect(data.nodes).toEqual([
			{ id: 'Alpha.md', label: 'Alpha' },
			{ id: 'notes/Beta.md', label: 'Beta' },
			{ id: 'Gamma.md', label: 'Gamma' },
		]);
	});

	describe('semantic groups on the link graph', () => {
		it('colours analysed notes and exposes cluster names without altering links or unanalysed notes', () => {
			const data = collectRelations(notes, resolve);
			const grouped = withSemanticGroups(data, [
				{ id: 0, name: 'First theme', members: ['Alpha.md', 'notes/Beta.md'] },
				{ id: 7, name: 'Other theme', members: ['Missing.md'] },
			]);
			expect(grouped.nodes).toEqual([
				{ id: 'Alpha.md', label: 'Alpha', group: 0 },
				{ id: 'notes/Beta.md', label: 'Beta', group: 0 },
				{ id: 'Gamma.md', label: 'Gamma' },
			]);
			expect(grouped.groups).toEqual([{ id: 0, name: 'First theme' }, { id: 7, name: 'Other theme' }]);
			expect(grouped.edges).toEqual(data.edges);
			expect(data.nodes[0]).not.toHaveProperty('group');
		});

		it('builds deduplicated overlays, limits neighbours and excludes already linked or missing suggestions', () => {
			const result = {
				notes: new Map([['Alpha.md', null], ['notes/Beta.md', null], ['Gamma.md', null], ['Missing.md', null]]),
				knn: { k: 2, neighbours: Uint32Array.of(1, 2, 0, 3, 0, 1, 0, 1) },
				suggestions: { items: [
					{ a: 'Alpha.md', b: 'notes/Beta.md' },
					{ a: 'notes/Beta.md', b: 'Gamma.md' },
					{ a: 'Gamma.md', b: 'notes/Beta.md' },
					{ a: 'Gamma.md', b: 'Missing.md' },
				] },
			};
			expect(relationOverlays(data, result, 1, 1)).toEqual([
				{ from: 'Alpha.md', to: 'notes/Beta.md', kind: 'semantic' },
				{ from: 'Gamma.md', to: 'Alpha.md', kind: 'semantic' },
				{ from: 'notes/Beta.md', to: 'Gamma.md', kind: 'suggested' },
			]);
			expect(relationOverlays(data, result, 0, 10)).toEqual([{ from: 'notes/Beta.md', to: 'Gamma.md', kind: 'suggested' }]);
			expect(relationOverlays(data, null, 3, 50)).toEqual([]);
		});

		describe('saved link graph forces', () => {
			it('clamps out-of-range values and uses defaults for invalid or missing values', () => {
				expect(readRelationsForces({ centre: 8, repulsion: -20, links: Number.NaN, linkDistance: '50' })).toEqual({
					centre: 0.3, repulsion: 0, links: 1, linkDistance: 30,
				});
				expect(readRelationsForces({ repulsion: 75 }).repulsion).toBe(75);
			});
		});
	});

	it('counts occurrences per target, kind and syntax, whatever the heading or alias', () => {
		const wiki = data.edges.find((e) => e.from === 'Alpha.md' && e.to === 'notes/Beta.md');
		expect(wiki).toMatchObject({ kind: 'link', syntax: 'wiki', target: 'note', count: 2 });
		expect(data.edges.find((e) => e.to === 'Gamma.md' && e.kind === 'link')).toMatchObject({ syntax: 'markdown', count: 1 });
		expect(data.edges.find((e) => e.to === 'Gamma.md' && e.kind === 'embed')).toMatchObject({ syntax: 'wiki', count: 1 });
		expect(data.edges.find((e) => e.kind === 'property')).toMatchObject({ from: 'notes/Beta.md', to: 'Alpha.md', count: 1 });
	});

	it('keeps links to missing notes as unresolved, by their link path', () => {
		expect(data.edges.find((e) => e.kind === 'unresolved')).toEqual({ from: 'Alpha.md', to: 'Not yet', kind: 'unresolved', syntax: 'wiki', count: 2 });
	});

	it('leaves out links to attachments (only notes are drawn for now) and reports them', () => {
		expect(data.edges.some((e) => e.to === 'img/photo.png')).toBe(false);
		expect(data.attachmentLinks).toBe(1);
	});

	it('includes requested attachments and their resolved links, including unlinked files', () => {
		const withAttachments = collectRelations(notes, resolve, [
			{ path: 'img/photo.png', title: 'photo.png' },
			{ path: 'img/unused.pdf', title: 'unused.pdf' },
		]);
		expect(withAttachments.nodes.slice(-2)).toEqual([
			{ id: 'img/photo.png', label: 'photo.png' },
			{ id: 'img/unused.pdf', label: 'unused.pdf' },
		]);
		expect(withAttachments.edges.find((edge) => edge.to === 'img/photo.png')).toEqual({
			from: 'Alpha.md', to: 'img/photo.png', kind: 'embed', syntax: 'wiki', count: 1,
		});
		expect(withAttachments.edges.filter((edge) => edge.kind === 'unresolved')).toEqual(data.edges.filter((edge) => edge.kind === 'unresolved'));
	});

	it('is deterministic: edges sorted by source, target, kind and syntax', () => {
		const again = collectRelations([...notes].reverse(), resolve);
		expect(again.edges).toEqual(data.edges);
	});
});
