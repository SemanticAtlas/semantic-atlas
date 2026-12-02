import { describe, expect, it } from 'vitest';
import { noteResearchSource, noteResearchText, NOTE_RESEARCH_MAX_CHARS } from '../src/research/note-context';

describe('research from a note', () => {
	it('selects only the explicitly chosen existing note, without requiring an index', () => {
		expect(noteResearchSource('folder/a.md', true)).toEqual([{ id: 'folder/a.md', score: 1, passage: null }]);
		expect(noteResearchSource('folder/a.md', false)).toEqual([]);
		expect(noteResearchSource('', true)).toEqual([]);
	});
	it('uses the entire note, including metadata, without silently truncating it', () => {
		const note = '---\ntags: test\n---\n\nBody';
		expect(noteResearchText(note)).toBe(note);
		expect(noteResearchText('')).toBe('');
		expect(noteResearchText('x'.repeat(NOTE_RESEARCH_MAX_CHARS))).toHaveLength(NOTE_RESEARCH_MAX_CHARS);
		expect(() => noteResearchText('x'.repeat(NOTE_RESEARCH_MAX_CHARS + 1))).toThrow('note-too-long');
	});
});
