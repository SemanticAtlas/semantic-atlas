import { describe, expect, it } from 'vitest';
import { collectRelations } from '../src/adapter/collect';
import { filterRelations, type RelationsFilter } from '../src/views/relations-filter';

const data = collectRelations([
	{ path: 'Folder/Alpha.md', title: 'Alpha', references: [{ kind: 'link', link: 'Beta', original: '[[Beta]]' }] },
	{ path: 'Folder/Beta.md', title: 'Beta', references: [{ kind: 'embed', link: 'Gamma', original: '![[Gamma]]' }] },
	{ path: 'Gamma.md', title: 'Gamma', references: [{ kind: 'link', link: 'Missing', original: '[[Missing]]' }] },
	{ path: 'Alone.md', title: 'Alone', references: [] },
], (link) => ({ Beta: 'Folder/Beta.md', Gamma: 'Gamma.md' } as Record<string, string>)[link] ?? null);
const defaults: RelationsFilter = { query: '', hideOrphans: false, showUnresolved: false, layers: ['link', 'embed', 'property'] };
const ids = (filter: Partial<RelationsFilter>) => filterRelations(data, { ...defaults, ...filter }).nodes.map((node) => node.id);

describe('link graph filtering', () => {
	it('matches names and paths case-insensitively and removes edges to filtered notes', () => {
		const result = filterRelations(data, { ...defaults, query: 'FOLDER' });
		expect(result.nodes.map((node) => node.id)).toEqual(['Folder/Alpha.md', 'Folder/Beta.md']);
		expect(result.edges.map((edge) => edge.to)).toEqual(['Folder/Beta.md']);
		expect(ids({ query: 'AlPhA' })).toEqual(['Folder/Alpha.md']);
	});

	it('removes orphans according to the visible links and unresolved-note setting', () => {
		expect(ids({ hideOrphans: true, layers: ['link'] })).toEqual(['Folder/Alpha.md', 'Folder/Beta.md']);
		expect(ids({ hideOrphans: true, layers: ['link'], showUnresolved: true })).toEqual(['Folder/Alpha.md', 'Folder/Beta.md', 'Gamma.md']);
		expect(ids({ hideOrphans: true, query: 'alpha' })).toEqual([]);
		expect(ids({ hideOrphans: true, layers: ['embed'] })).toEqual(['Folder/Beta.md', 'Gamma.md']);
	});

	it('filters attachment nodes and only counts their enabled links', () => {
		const files = collectRelations([
			{ path: 'Note.md', title: 'Note', references: [{ kind: 'embed', link: 'photo.png', original: '![[photo.png]]' }] },
		], () => 'media/photo.png', [
			{ path: 'media/photo.png', title: 'photo.png' },
			{ path: 'media/unlinked.pdf', title: 'unlinked.pdf' },
		]);
		expect(filterRelations(files, { ...defaults, hideOrphans: true }).nodes.map((node) => node.id))
			.toEqual(['Note.md', 'media/photo.png']);
		expect(filterRelations(files, { ...defaults, hideOrphans: true, layers: ['link'] }).nodes).toEqual([]);
		expect(filterRelations(files, { ...defaults, query: 'pdf' }).nodes.map((node) => node.id))
			.toEqual(['media/unlinked.pdf']);
	});

	it('filters by exact tags and nested tags, without matching similarly named tags or attachments', () => {
		const tagged = collectRelations([
			{ path: 'One.md', title: 'One', tags: ['#Work'], references: [] },
			{ path: 'Two.md', title: 'Two', tags: ['#work/project'], references: [] },
			{ path: 'Three.md', title: 'Three', tags: ['#workshop'], references: [] },
			{ path: 'Four.md', title: 'Four', tags: ['#other'], references: [] },
		], () => null, [{ path: 'work.pdf', title: 'work.pdf' }]);
		expect(filterRelations(tagged, { ...defaults, query: 'TAG:#WoRK' }).nodes.map((node) => node.id))
			.toEqual(['One.md', 'Two.md']);
		expect(filterRelations(tagged, { ...defaults, query: 'tag:work/project' }).nodes.map((node) => node.id))
			.toEqual(['Two.md']);
		expect(filterRelations(tagged, { ...defaults, query: 'tag:' }).nodes).toEqual([]);
		expect(filterRelations(tagged, { ...defaults, query: 'work' }).nodes.map((node) => node.id))
			.toEqual(['work.pdf']);
	});
});
