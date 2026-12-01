import type { EditorPosition } from 'obsidian';

interface LinkEditor {
	getCursor(side: 'to'): EditorPosition;
	replaceRange(text: string, from: EditorPosition): void;
}

/** Do not replace selected text or insert into a different editor or note. */
export function insertRelatedLink(
	editor: LinkEditor,
	source: object,
	active: { editor: LinkEditor; file: object | null } | null,
	link: string,
): boolean {
	if (!active || active.editor !== editor || active.file !== source) return false;
	editor.replaceRange(link, editor.getCursor('to'));
	return true;
}
