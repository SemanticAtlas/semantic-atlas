import { describe, expect, it } from 'vitest';
import { SearchHistory } from '../src/views/search-history';

describe('semantic search history', () => {
	it('navigates saved queries and restores an unfinished query', () => {
		const history = new SearchHistory(['oceans', 'stars'], 'draft');
		expect(history.move(-1)).toBe('stars');
		expect(history.move(-1)).toBe('oceans');
		expect(history.move(-1)).toBeNull();
		expect(history.move(1)).toBe('stars');
		expect(history.move(1)).toBe('draft');
		expect(history.canNext).toBe(false);
	});

	it('deduplicates and bounds explicitly remembered queries', () => {
		const history = new SearchHistory(['one', 'two'], 'two', 2);
		history.remember(' one ');
		expect(history.history).toEqual(['two', 'one']);
		expect(history.move(-1)).toBe('two');
		history.remember('three');
		expect(history.history).toEqual(['one', 'three']);
		history.remember('  ');
		expect(history.history).toEqual(['one', 'three']);
	});

	it('starts from a restored saved query', () => {
		const history = new SearchHistory(['one', 'two'], 'two');
		expect(history.move(-1)).toBe('one');
		expect(history.move(1)).toBe('two');
		history.edit('new');
		expect(history.move(-1)).toBe('two');
		expect(history.move(1)).toBe('new');
	});
});
