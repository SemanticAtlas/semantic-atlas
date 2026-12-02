import { describe, expect, it, vi } from 'vitest';
import type { AnalysisResult } from '@semanticatlas/core';
import { createTranslator } from '../src/i18n';
import { buildFocusMatrix } from '../src/analysis/focus-matrix';
import { renderFocusMatrix } from '../src/views/focus-matrix-view';
import type { FocusDetail } from '../src/views/focus-detail-modal';

class Element {
	children: Element[] = [];
	text = '';
	attributes: Record<string, string> = {};
	style = { setProperty: (_key: string, _value: string) => {} };
	listeners = new Map<string, () => void>();
	createEl(_tag: string, options?: { text?: string; attr?: Record<string, string> }): Element {
		const el = new Element(); el.text = options?.text ?? ''; el.attributes = options?.attr ?? {}; this.children.push(el); return el;
	}
	createDiv(options?: { text?: string; attr?: Record<string, string> }): Element { return this.createEl('div', options); }
	createSpan(options?: { text?: string; attr?: Record<string, string> }): Element { return this.createEl('span', options); }
	setText(text: string): void { this.text = text; }
	addEventListener(event: string, listener: () => void): void { this.listeners.set(event, listener); }
	all(): Element[] { return [this, ...this.children.flatMap((child) => child.all())]; }
}

const result = {
	clusters: [{ id: 1, name: 'Plants', members: ['a.md', 'b.md'], terms: ['green'] }, { id: 2, name: 'Music', members: ['c.md'], terms: [] }],
	notes: new Map([['a.md', { cluster: 1 }], ['b.md', { cluster: 1 }], ['c.md', { cluster: 2 }]]),
} as unknown as AnalysisResult;

describe('focus matrix without interest axes', () => {
	it('keeps every cluster and member available without calculating axis scores', () => {
		const matrix = buildFocusMatrix(result, new Map(), []);
		expect(matrix.columns).toEqual([]);
		expect(matrix.rows.map((row) => [row.name, row.members])).toEqual([['Plants', ['a.md', 'b.md']], ['Music', ['c.md']]]);
	});
	it('shows clickable clusters and counts with an explanation instead of empty axis statistics', () => {
		const root = new Element(), open = vi.fn(), matrix = buildFocusMatrix(result, new Map(), []);
		renderFocusMatrix(root as unknown as HTMLElement, matrix, result, createTranslator('en'), open);
		const elements = root.all();
		expect(elements.some((el) => el.text.includes('No interest axis yet'))).toBe(true);
		expect(elements.some((el) => el.text === 'Notes closest to each area')).toBe(false);
		expect(elements.some((el) => el.text === 'Mean across analysed notes')).toBe(false);
		const group = elements.find((el) => el.attributes['aria-label'] === 'Explore cluster Plants');
		const count = elements.find((el) => el.attributes['aria-label'] === 'Explore 2 notes in cluster Plants');
		expect(group).toBeDefined(); expect(count).toBeDefined();
		count!.listeners.get('click')?.();
		expect(open).toHaveBeenCalledWith(expect.objectContaining({ title: 'Plants', notes: [{ id: 'a.md' }, { id: 'b.md' }], terms: ['green'] }));
	});
	it('keeps clusters visible when axes cannot be calculated on this device', () => {
		const root = new Element(), matrix = buildFocusMatrix(result, new Map(), []);
		renderFocusMatrix(root as unknown as HTMLElement, matrix, result, createTranslator('en'), () => {}, { emptyMessage: 'The model is unavailable.' });
		expect(root.all().some((el) => el.text === 'The model is unavailable.')).toBe(true);
		expect(root.all().some((el) => el.text === 'Plants')).toBe(true);
	});

	it('preserves axis summaries and clickable intersections when an axis is available', () => {
		const root = new Element(), open = vi.fn<(detail: FocusDetail) => void>();
		const matrix = buildFocusMatrix(result, new Map([['a.md', Float32Array.of(1, 0)], ['b.md', Float32Array.of(0, 1)], ['c.md', Float32Array.of(1, 0)]]), [{ id: 'Green', vector: Float32Array.of(1, 0) }]);
		renderFocusMatrix(root as unknown as HTMLElement, matrix, result, createTranslator('en'), open);
		const elements = root.all();
		expect(elements.some((el) => el.text === 'Notes closest to each area')).toBe(true);
		expect(elements.some((el) => el.text === 'Mean across analysed notes')).toBe(true);
		const cell = elements.find((el) => el.attributes['aria-label']?.includes('Plants · Green: mean similarity'));
		expect(cell).toBeDefined();
		cell!.listeners.get('click')?.();
		expect(open).toHaveBeenCalledOnce();
		const detail = open.mock.calls[0]![0];
		expect(detail.title).toBe('Plants · Green');
		expect(detail.notes.map((note) => note.id)).toContain('a.md');
	});

	it('offers a direct settings action when no interest axis is configured', () => {
		const root = new Element(), configure = vi.fn();
		renderFocusMatrix(root as unknown as HTMLElement, buildFocusMatrix(result, new Map(), []), result, createTranslator('en'), () => {}, { configure });
		const button = root.all().find((el) => el.text === 'Configure interest axes');
		expect(button).toBeDefined();
		button!.listeners.get('click')?.();
		expect(configure).toHaveBeenCalledOnce();
	});

});
