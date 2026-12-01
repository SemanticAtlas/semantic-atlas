import { describe, expect, it } from 'vitest';
import { moveRelatedPreferences, readRelatedPreferences, selectRelatedHits, setRelatedPreference } from '../src/indexing/related-preferences';

describe('related note preferences', () => {
	it('keeps preferences specific to a source and replaces conflicting decisions', () => {
		let entries = setRelatedPreference([], 'a.md', 'b.md', 'pinned');
		entries = setRelatedPreference(entries, 'c.md', 'b.md', 'hidden');
		entries = setRelatedPreference(entries, 'a.md', 'b.md', 'hidden');
		expect(entries).toEqual([
			{ source: 'c.md', target: 'b.md', kind: 'hidden' },
			{ source: 'a.md', target: 'b.md', kind: 'hidden' },
		]);
		expect(setRelatedPreference(entries, 'a.md', 'b.md', null)).toEqual([entries[0]]);
	});

	it('restores valid saved entries and resolves duplicates', () => {
		expect(readRelatedPreferences([
			{ source: 'a', target: 'b', kind: 'pinned' },
			{ source: 'a', target: 'b', kind: 'hidden' },
			{ source: 'a', target: 'a', kind: 'pinned' },
			{ source: '', target: 'b', kind: 'hidden' },
			{ source: 'a', target: 'c', kind: 'other' },
			null,
		])).toEqual([{ source: 'a', target: 'b', kind: 'hidden' }]);
	});

	it('follows renamed notes and folders and removes deleted paths', () => {
		const entries = [
			{ source: 'folder/a.md', target: 'folder/b.md', kind: 'pinned' as const },
			{ source: 'other.md', target: 'folder/b.md', kind: 'hidden' as const },
			{ source: 'folder2/a.md', target: 'other.md', kind: 'hidden' as const },
		];
		const moved = moveRelatedPreferences(entries, 'folder', 'new');
		expect(moved[0]).toEqual({ source: 'new/a.md', target: 'new/b.md', kind: 'pinned' });
		expect(moved[1]?.target).toBe('new/b.md');
		expect(moved[2]).toEqual(entries[2]);
		expect(moveRelatedPreferences(moved, 'new/b.md', null)).toEqual([entries[2]]);
	});

	it('puts pinned notes first even when linked, without duplicates or hidden results', () => {
		const hit = (id: string) => ({ id, score: 0.5, passage: null });
		const ranked = ['one', 'two', 'three', 'four'].map(hit);
		expect(selectRelatedHits(ranked, [hit('two'), hit('outside')], new Set(['one']), new Set(['two', 'three']), 15).map((h) => h.id))
			.toEqual(['two', 'outside', 'four']);
		expect(selectRelatedHits(ranked, [], new Set(), new Set(), 2).map((h) => h.id)).toEqual(['one', 'two']);
	});
});
