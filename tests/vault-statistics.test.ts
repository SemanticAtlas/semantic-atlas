import { describe, expect, it } from 'vitest';
import { VaultStatistics, countWords } from '../src/statistics/vault';

describe('vault statistics', () => {
	it('aggregates note content, metadata coverage, tags, properties and links without duplicating a note', () => {
		const stats = new VaultStatistics();
		stats.add({
			path: 'books/a.md', folder: 'books', bytes: 100, body: 'Hello, world! One two.',
			created: Date.UTC(2023, 6), modified: Date.UTC(2024, 6), cached: true,
			tags: ['#book', '#book', '#idea'], properties: { title: 'Book', done: true, topics: ['one', 'two'] },
			headings: [1, 2], resolved: 2, unresolved: 1, incoming: 0, tasks: [' ', 'x', '-'],
		});
		stats.add({
			path: 'b.md', folder: '/', bytes: 0, body: '', created: Date.UTC(2024, 6), modified: Date.UTC(2024, 6),
			cached: true, tags: [], properties: {}, headings: [], resolved: 0, unresolved: 0, incoming: 0, tasks: [],
		});
		stats.add({
			path: 'c.md', folder: '/', bytes: 12, body: 'bonjour', created: 0, modified: 0,
			cached: false, tags: [], properties: null, headings: [], resolved: 0, unresolved: 0, incoming: 0, tasks: [],
		});
		const result = stats.result();
		expect(result.notes).toBe(3);
		expect(result.words).toBe(5);
		expect(result.bytes).toBe(112);
		expect(result.empty).toBe(1);
		expect(result.cached).toBe(2);
		expect(result.frontmatter).toBe(1);
		expect(result.untagged).toBe(1);
		expect(result.unlinked).toBe(1);
		expect(result.resolved).toBe(2);
		expect(result.unresolved).toBe(1);
		expect(result.tasks).toEqual({ open: 1, done: 1, other: 1 });
		expect(result.tags).toEqual([{ name: '#book', count: 1 }, { name: '#idea', count: 1 }]);
		expect(result.properties.find((row) => row.name === 'topics')?.count).toBe(1);
		expect(result.folders.find((row) => row.name === '/')?.count).toBe(2);
		expect(result.lengths[0]?.count).toBe(3);
		expect(result.created.find((row) => row.name === '2023')?.count).toBe(1);
	});

	it('handles an empty vault and counts multilingual text without producing invalid averages', () => {
		const stats = new VaultStatistics().result();
		expect(stats.notes).toBe(0);
		expect(stats.medianWords).toBe(0);
		expect(countWords('bonjour world')).toBe(2);
		expect(countWords('')).toBe(0);
		expect(countWords('東京')).toBeGreaterThan(0);
	});
});
