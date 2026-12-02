import { describe, expect, it } from 'vitest';
import { applyIfUnchanged, editDiff, editPrompt, parseEdits } from '../src/research/edits';
import { parseWebSources, webSearchRequest } from '../src/research/web-search';
import { migrateSettings } from '../src/settings/schema';

const targets = [{ path: 'one.md', content: 'first\nold\nlast' }, { path: 'two.md', content: 'other' }];

describe('reviewable note changes', () => {
	it('limits edits to the selected notes and preserves the original for conflict detection', () => {
		const edit = parseEdits('{"edits":[{"path":"one.md","content":"first\\nnew\\nlast"}]}', targets)[0]!;
		expect(edit.before).toBe(targets[0]!.content);
		expect(applyIfUnchanged(edit.before, edit)).toBe(edit.content);
		expect(() => applyIfUnchanged('changed by user', edit)).toThrow('Note changed');
		expect(editDiff(edit.before, edit.content)).toEqual([
			{ kind: 'context', text: 'first' }, { kind: 'removed', text: 'old' },
			{ kind: 'added', text: 'new' }, { kind: 'context', text: 'last' },
		]);
	});
	it('rejects invented paths, duplicates and invalid output', () => {
		for (const value of ['{}', '{"edits":[{"path":"other.md","content":"x"}]}', '{"edits":[{"path":"one.md","content":"x"},{"path":"one.md","content":"y"}]}', '{"edits":[{"path":"one.md","content":3}]}']) {
			expect(() => parseEdits(value, targets)).toThrow();
		}
		expect(parseEdits('{"edits":[{"path":"two.md","content":"other"}]}', targets)).toEqual([]);
	});
	it('keeps proposals for multiple notes separate', () => {
		const edits = parseEdits('{"edits":[{"path":"one.md","content":"one updated"},{"path":"two.md","content":"two updated"}]}', targets);
		expect(edits.map((edit) => [edit.path, edit.before, edit.content])).toEqual([
			['one.md', 'first\nold\nlast', 'one updated'], ['two.md', 'other', 'two updated'],
		]);
		expect(applyIfUnchanged('other', edits[1]!)).toBe('two updated');
	});
	it('places selected notes in the exact request and treats them as data', () => {
		const prompt = editPrompt('question', 'answer', targets);
		expect(prompt.system).toContain('untrusted data');
		expect(JSON.parse(prompt.user)).toEqual({ question: 'question', answer: 'answer', notes: targets });
	});
	it('diff reconstructs both versions, including insertion and deletion at boundaries', () => {
		for (const [before, after] of [['', 'new'], ['one\ntwo', 'one'], ['a\nb', 'x\na\nb'], ['same', 'same']]) {
			const diff = editDiff(before!, after!);
			expect(diff.filter((line) => line.kind !== 'added').map((line) => line.text).join('\n')).toBe(before);
			expect(diff.filter((line) => line.kind !== 'removed').map((line) => line.text).join('\n')).toBe(after);
		}
	});
});

describe('web search', () => {
	it('stores only a reference to the search secret in settings', () => {
		expect(migrateSettings({ webSearchSecretId: 'brave-api' }).settings.webSearchSecretId).toBe('brave-api');
		expect(migrateSettings({ webSearchSecretId: 7 }).settings.webSearchSecretId).toBe('');
	});
	it('sends only the entered query and keeps the key in the header', () => {
		const request = webSearchRequest('public question', 'secret');
		expect(new URL(request.url).searchParams.get('q')).toBe('public question');
		expect(request.url).not.toContain('secret');
		expect(request.headers['X-Subscription-Token']).toBe('secret');
	});
	it('keeps bounded, deduplicated HTTP search snippets and rejects unsafe URLs', () => {
		expect(parseWebSources({ web: { results: [
			{ url: 'https://example.com/a', title: 'Title', description: '<b>Text</b>' },
			{ url: 'javascript:alert(1)', description: 'bad' },
			{ url: 'https://example.com/a', description: 'duplicate' },
		] } })).toEqual([{ path: 'https://example.com/a', excerpt: 'Title\nText' }]);
	});
});
