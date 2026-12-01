import { describe, expect, it } from 'vitest';
import { applyRelationsGroups, readRelationsGroups } from '../src/views/relations-groups';

describe('custom link graph groups', () => {
	it('accepts valid saved groups and ignores malformed entries', () => {
		expect(readRelationsGroups([
			{ query: 'music', colour: '#aabbcc' },
			{ query: '', colour: '#123456' },
			{ query: 'bad', colour: 'red' },
			null,
		])).toEqual([{ query: 'music', colour: '#aabbcc' }, { query: '', colour: '#123456' }]);
		expect(readRelationsGroups(null)).toEqual([]);
	});

	it('overrides base colours by name or path, with the first matching group taking precedence', () => {
		const nodes = [
			{ id: 'Music/One.md', label: 'One' },
			{ id: 'other/two.md', label: 'Music Two' },
			{ id: 'other/three.md', label: 'Three' },
		];
		const styles = nodes.map(({ id }) => ({ id, colour: '#000000', colourLabel: 'base' }));
		const counts = applyRelationsGroups(nodes, styles, [
			{ query: '  MUSIC ', colour: '#ff0000' },
			{ query: 'two', colour: '#00ff00' },
			{ query: '  ', colour: '#ffffff' },
		], (query) => `Group: ${query}`);
		expect(counts).toEqual([2, 0, 0]);
		expect(styles).toEqual([
			{ id: 'Music/One.md', colour: '#ff0000', colourLabel: 'Group: MUSIC' },
			{ id: 'other/two.md', colour: '#ff0000', colourLabel: 'Group: MUSIC' },
			{ id: 'other/three.md', colour: '#000000', colourLabel: 'base' },
		]);
	});

	it('colours exact and nested tag matches while leaving other nodes unchanged', () => {
		const nodes = [{ id: 'one.md', label: 'One' }, { id: 'two.md', label: 'Two' }, { id: 'workshop.md', label: 'Workshop' }];
		const styles: { id: string; colour?: string; colourLabel?: string }[] = nodes.map(({ id }) => ({ id }));
		const tags = new Map([
			['one.md', ['#Work/project']],
			['two.md', ['#other']],
			['workshop.md', ['#workshop']],
		]);
		expect(applyRelationsGroups(nodes, styles, [{ query: 'tag:#work', colour: '#123456' }], (query) => query, tags))
			.toEqual([1]);
		expect(styles).toEqual([
			{ id: 'one.md', colour: '#123456', colourLabel: 'tag:#work' },
			{ id: 'two.md' },
			{ id: 'workshop.md' },
		]);
	});
});
