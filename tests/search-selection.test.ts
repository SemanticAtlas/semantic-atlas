import { describe, expect, it } from 'vitest';
import { SearchSelection } from '../src/views/search-selection';

describe('semantic search selection', () => {
	it('copies only selected results in ranking order and removes results that disappear', () => {
		const selection = new SearchSelection();
		selection.reset('stars');
		selection.set('c.md', true);
		selection.set('a.md', true);
		expect(selection.ordered(['a.md', 'b.md', 'c.md'])).toEqual(['a.md', 'c.md']);
		selection.retain(['b.md', 'c.md']);
		expect(selection.ordered(['a.md', 'b.md', 'c.md'])).toEqual(['c.md']);
		selection.set('c.md', false);
		expect(selection.has('c.md')).toBe(false);
	});

	it('keeps selection on a refresh but clears it as soon as the query changes', () => {
		const selection = new SearchSelection();
		selection.reset('stars');
		selection.set('a.md', true);
		expect(selection.reset(' stars ')).toBe(false);
		expect(selection.has('a.md')).toBe(true);
		expect(selection.reset('ocean')).toBe(true);
		expect(selection.has('a.md')).toBe(false);
	});
});
