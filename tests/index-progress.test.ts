import { describe, expect, it } from 'vitest';
import { createTranslator } from '../src/i18n';
import type { IndexState } from '../src/indexing/service';
import { IndexProgress, formatIndexEta, formatIndexRate } from '../src/views/index-progress';

class Element {
	hidden = false;
	className = '';
	title = '';
	textContent: string | null = '';
	max = 1;
	value = 0;
	children: Element[] = [];
	attributes = new Map<string, string>();
	classList = { add: (..._values: string[]) => {} };
	// Obsidian's helpers only: the view must not call document.createElement.
	createEl(_tag: string, options?: { cls?: string; attr?: Record<string, string> }): Element {
		const el = new Element();
		el.className = options?.cls ?? '';
		for (const [k, v] of Object.entries(options?.attr ?? {})) el.setAttribute(k, v);
		this.children.push(el);
		return el;
	}
	createSpan(options?: { cls?: string; attr?: Record<string, string> }): Element { return this.createEl('span', options); }
	append(...elements: Element[]): void { this.children.push(...elements); }
	setAttribute(key: string, value: string): void { this.attributes.set(key, value); }
	removeAttribute(key: string): void { this.attributes.delete(key); }
}

describe('index progress', () => {
	const state: IndexState = { phase: 'off', done: 0, total: 0, bytesDone: 0, bytesTotal: 0, message: '', indexedNotes: 0, ratePerSecond: null };

	it('chooses a meaningful rate unit without displaying an unavailable rate', () => {
		const t = createTranslator('fr');
		expect(formatIndexRate(null, t)).toBe('');
		expect(formatIndexRate(0, t)).toBe('');
		expect(formatIndexRate(2, t)).toContain('2');
		expect(formatIndexRate(2, t)).toContain('/s');
		expect(formatIndexRate(0.5, t)).toContain('30');
		expect(formatIndexRate(0.5, t)).toContain('/min');
		expect(formatIndexRate(1 / 3600, t)).toContain('/h');
	});

	it('formats approximate remaining time and handles unavailable estimates', () => {
		const t = createTranslator('fr');
		expect(formatIndexEta(null, t)).toBe('');
		expect(formatIndexEta(Infinity, t)).toBe('');
		expect(formatIndexEta(30, t)).toContain('moins d’une minute');
		expect(formatIndexEta(61, t)).toContain('environ 2 min');
		expect(formatIndexEta(3660, t)).toContain('environ 1 h 5 min');
		expect(formatIndexEta(86300, t)).toContain('environ 1 j');
	});

	it('shows the indicative estimate and its caveat only during indexing', () => {
		const root = new Element();
		const progress = new IndexProgress(root as unknown as HTMLElement, createTranslator('fr'));
		const [, text, bar] = root.children as [Element, Element, Element];
		progress.update({ ...state, phase: 'indexing', done: 3, total: 10, etaSeconds: 120 });
		expect(text.textContent).toContain('temps restant estimé : environ 2 min');
		expect(bar.attributes.get('aria-label')).toContain('Estimation indicative');
		progress.update({ ...state, phase: 'paused', done: 3, total: 10, etaSeconds: 120 });
		expect(text.textContent).not.toContain('temps restant');
	});

	it('shows live, accessible progress and clears stale error and activity states', () => {
		const root = new Element();
		const progress = new IndexProgress(root as unknown as HTMLElement, createTranslator('fr'));
		const [spinner, text, bar] = root.children as [Element, Element, Element];
		progress.update({ ...state, phase: 'scanning' });
		expect(root.hidden).toBe(false);
		expect(spinner.hidden).toBe(false);
		expect(bar.hidden).toBe(true);
		expect(text.textContent).toContain('vérification');
		progress.update({ ...state, phase: 'indexing', done: 3, total: 10 });
		expect(bar.hidden).toBe(false);
		expect([bar.value, bar.max]).toEqual([3, 10]);
		expect(bar.attributes.get('aria-label')).toContain('3/10');
		progress.update({ ...state, phase: 'indexing', done: 3, total: 10, ratePerSecond: 0.5 });
		expect(text.textContent).toContain('30');
		expect(bar.attributes.get('aria-label')).toContain('/min');
		progress.update({ ...state, phase: 'indexing', done: 3, total: 10, ratePerSecond: 0.5, batch: { processed: 1, total: 4 } });
		expect(text.textContent).toContain('moyenne');
		expect(text.textContent).toContain('1/4');
		expect(text.textContent).toContain('enregistrées à la fin du lot');
		expect(bar.value).toBe(3);

		progress.update({ ...state, phase: 'paused', done: 3, total: 10 });
		expect(spinner.hidden).toBe(true);
		expect(text.textContent).toContain('pause');
		progress.update({ ...state, phase: 'error', message: 'disk error' });
		expect(bar.hidden).toBe(true);
		expect(text.textContent).toContain('disk error');
		progress.update({ ...state, phase: 'ready' });
		expect(root.hidden).toBe(true);
		expect(text.textContent).toBe('');
	});

	it('shows download bytes when known and an indeterminate indicator otherwise', () => {
		const root = new Element();
		const progress = new IndexProgress(root as unknown as HTMLElement, createTranslator('en'));
		const [, text, bar] = root.children as [Element, Element, Element];
		progress.update({ ...state, phase: 'downloading', bytesDone: 5, bytesTotal: 10 });
		expect([bar.value, bar.max]).toEqual([5, 10]);
		expect(text.textContent).toContain('50 %');
		progress.update({ ...state, phase: 'downloading', bytesDone: 5 });
		expect(bar.hidden).toBe(true);
		expect(text.textContent).toContain('downloading the model');
	});
});
