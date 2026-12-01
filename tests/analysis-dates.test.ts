import { describe, expect, it } from 'vitest';
import { dateFromSource } from '../src/analysis/dates';

describe('timeline date sources', () => {
	const stats = { ctime: 1000, mtime: 2000 };
	const properties = { created: '2021-06-05', updated: '2024-02-01', bad: 'not a date' };

	it('selects file creation or modification independently of note properties', () => {
		expect(dateFromSource('created', 'updated', stats, properties)).toBe(1000);
		expect(dateFromSource('modified', 'created', stats, properties)).toBe(2000);
	});

	it('uses the requested property and leaves missing or invalid values undated', () => {
		expect(dateFromSource('property', 'created', stats, properties)).toBe(Date.parse('2021-06-05'));
		expect(dateFromSource('property', 'updated', stats, properties)).toBe(Date.parse('2024-02-01'));
		expect(dateFromSource('property', 'bad', stats, properties)).toBeUndefined();
		expect(dateFromSource('property', 'missing', stats, properties)).toBeUndefined();
		expect(dateFromSource('property', '', stats, { '': 123 })).toBeUndefined();
	});
});
