import { describe, expect, it } from 'vitest';
import { filterSpace } from '../src/explorer/space-filter';

describe('3D title filter', () => {
	it('matches titles without accents and remaps only links between visible notes', () => {
		const ids = ['one', 'two', 'three'];
		const labels = new Map([['one', 'Étoiles du ciel'], ['two', 'Océan'], ['three', 'Ciel nocturne']]);
		const edges = [{ a: 0, b: 1, kind: 'link' as const }, { a: 2, b: 0, kind: 'link' as const }];
		const filtered = filterSpace(ids, (id) => labels.get(id)!, 'ciel', edges);
		expect(filtered.visible).toEqual([0, 2]);
		expect([...filtered.index]).toEqual([['one', 0], ['three', 1]]);
		expect(filtered.edges).toEqual([{ a: 1, b: 0, kind: 'link' }]);
	});
});
