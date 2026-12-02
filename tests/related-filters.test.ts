import { describe, expect, it } from 'vitest';
import { compileRelatedFilters, matchesRelatedFilters } from '../src/indexing/related-filters';

const empty = { includePaths: '', excludePaths: '', includeProperties: '', excludeProperties: '' };

describe('related note filters', () => {
	it('accepts everything when no filters are specified', () => {
		expect(matchesRelatedFilters(compileRelatedFilters(empty), 'a.md', undefined)).toBe(true);
	});
	it('matches any included path, but exclusions take precedence', () => {
		const filters = compileRelatedFilters({ ...empty, includePaths: 'Work/\nIdeas/', excludePaths: 'archive' });
		expect(matchesRelatedFilters(filters, 'WORK/project.md', undefined)).toBe(true);
		expect(matchesRelatedFilters(filters, 'Ideas/Archive/a.md', undefined)).toBe(false);
		expect(matchesRelatedFilters(filters, 'Personal/a.md', undefined)).toBe(false);
	});
	it('requires every included property and rejects any excluded property', () => {
		const filters = compileRelatedFilters({ ...empty, includeProperties: 'Status: Active\ntags: research\ncount: 0\nflag: false', excludeProperties: 'private: true' });
		const metadata = { STATUS: 'active', tags: ['other', 'Research'], count: 0, flag: false };
		expect(matchesRelatedFilters(filters, 'a.md', metadata)).toBe(true);
		expect(matchesRelatedFilters(filters, 'a.md', { ...metadata, private: true })).toBe(false);
		expect(matchesRelatedFilters(filters, 'a.md', { ...metadata, tags: ['other'] })).toBe(false);
		expect(matchesRelatedFilters(filters, 'a.md', undefined)).toBe(false);
	});
	it('supports property presence and values containing colons', () => {
		const filters = compileRelatedFilters({ ...empty, includeProperties: 'owner\nurl: https://example.com' });
		expect(matchesRelatedFilters(filters, 'a.md', { owner: null, url: 'https://example.com' })).toBe(true);
		expect(matchesRelatedFilters(filters, 'a.md', { url: 'https://example.com' })).toBe(false);
	});
});
