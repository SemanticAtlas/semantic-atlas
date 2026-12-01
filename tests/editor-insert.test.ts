import { describe, expect, it, vi } from 'vitest';
import { insertRelatedLink } from '../src/views/editor-insert';

describe('inserting a related link', () => {
	it('inserts after the selection without replacing it', () => {
		const editor = { getCursor: vi.fn(() => ({ line: 3, ch: 9 })), replaceRange: vi.fn() };
		const file = {};
		expect(insertRelatedLink(editor, file, { editor, file }, '[[Related]]')).toBe(true);
		expect(editor.getCursor).toHaveBeenCalledWith('to');
		expect(editor.replaceRange).toHaveBeenCalledWith('[[Related]]', { line: 3, ch: 9 });
	});

	it('does not modify an editor after the view or note changes', () => {
		const editor = { getCursor: vi.fn(() => ({ line: 0, ch: 0 })), replaceRange: vi.fn() };
		const other = { getCursor: vi.fn(() => ({ line: 0, ch: 0 })), replaceRange: vi.fn() };
		const file = {};
		expect(insertRelatedLink(editor, file, { editor: other, file }, '[[A]]')).toBe(false);
		expect(insertRelatedLink(editor, file, { editor, file: {} }, '[[A]]')).toBe(false);
		expect(insertRelatedLink(editor, file, null, '[[A]]')).toBe(false);
		expect(editor.replaceRange).not.toHaveBeenCalled();
	});
});
