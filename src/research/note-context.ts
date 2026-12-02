import type { NoteHit } from '../indexing/query-types';

export const NOTE_RESEARCH_MAX_CHARS = 30_000;

/** A note-specific request does not depend on the semantic index. */
export function noteResearchSource(path: string, exists: boolean): NoteHit[] {
	return path && exists ? [{ id: path, score: 1, passage: null }] : [];
}

/** Do not silently omit the end of a note or its frontmatter. */
export function noteResearchText(text: string): string {
	if (text.length > NOTE_RESEARCH_MAX_CHARS) throw new Error('note-too-long');
	return text;
}
