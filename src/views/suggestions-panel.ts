import type { AnalysisResult, Suggestion } from '@semanticatlas/core';
import type { Translate } from '../i18n';
import type { Passage } from '../indexing/query-types';

/** Operations supplied by the host; this panel does not own application or view lifecycle. */
export interface SuggestionsPanelOptions {
	t: Translate;
	selected: string | null;
	aroundSelection: boolean;
	setAroundSelection(value: boolean): void;
	label(id: string): string;
	noteLink(parent: HTMLElement, id: string): void;
	sharedWords(a: string, b: string): string[];
	closestPassages(a: string, b: string): { a: Passage; b: Passage; similarity: number } | null;
	passageText(id: string, passage: Passage): Promise<string>;
	openProperty(a: string, b: string): void;
	link(a: string, b: string): void;
	judge(a: string, b: string, verdict: 'unrelated' | 'ignored'): void;
}

const SUGGESTIONS_SHOWN = 40;

export function renderSuggestionsPanel(el: HTMLElement, result: AnalysisResult, options: SuggestionsPanelOptions): void {
	const { t, selected, aroundSelection } = options;
	const { evaluation, items } = result.suggestions;
	const fmt = (value: number): string => value.toFixed(2);
	const summary = evaluation.status === 'insufficient'
		? t('suggest.insufficient', { links: evaluation.links })
		: evaluation.kept
			? t('suggest.kept', { links: evaluation.positives, combined: fmt(evaluation.combined.auc), cosine: fmt(evaluation.cosine.auc) })
			: t('suggest.notKept', { links: evaluation.positives, combined: fmt(evaluation.combined.auc), cosine: fmt(evaluation.cosine.auc) });
	el.createEl('p', { cls: 'semantic-atlas-message', text: summary });
	el.createEl('p', { cls: 'semantic-atlas-message', text: t('suggest.hint') });
	const around = el.createEl('label', { cls: 'semantic-atlas-toggle' });
	const box = around.createEl('input', { type: 'checkbox' });
	box.checked = aroundSelection;
	box.disabled = !selected;
	around.appendText(t('suggest.around'));
	box.addEventListener('change', () => options.setAroundSelection(box.checked));
	const list = aroundSelection && selected ? items.filter((s) => s.a === selected || s.b === selected) : items;
	if (!list.length) { el.createEl('p', { text: t('suggest.none') }); return; }
	for (const suggestion of list.slice(0, SUGGESTIONS_SHOWN)) renderSuggestion(el, suggestion, options);
}

function renderSuggestion(parent: HTMLElement, suggestion: Suggestion, options: SuggestionsPanelOptions): void {
	const { t } = options;
	const { a, b } = suggestion;
	const card = parent.createDiv({ cls: 'semantic-atlas-suggestion' });
	const head = card.createDiv({ cls: 'semantic-atlas-suggestion-head' });
	options.noteLink(head, a);
	head.appendText(' ↔ ');
	options.noteLink(head, b);
	const facts = card.createEl('p', { cls: 'semantic-atlas-message' });
	facts.appendText(t('suggest.similarity', { value: suggestion.cosine.toFixed(2) }));
	if (suggestion.twoHop) facts.appendText(` · ${t('suggest.twoHop')}`);
	const words = options.sharedWords(a, b);
	const reasons = card.createEl('ul', { cls: 'semantic-atlas-reasons' });
	if (words.length) reasons.createEl('li', { text: t('suggest.words', { words: words.join(', ') }) });
	if (suggestion.commonNeighbours.length) {
		const li = reasons.createEl('li');
		li.appendText(`${t('suggest.common')} `);
		suggestion.commonNeighbours.slice(0, 4).forEach((id, i) => {
			if (i) li.appendText(', ');
			options.noteLink(li, id);
		});
	}
	if (suggestion.sharedTags.length) reasons.createEl('li', { text: t('suggest.tags', { tags: suggestion.sharedTags.map((tag) => `#${tag}`).join(' ') }) });
	const passages = card.createEl('details');
	passages.createEl('summary', { text: t('suggest.passages') });
	passages.addEventListener('toggle', () => {
		if (!passages.open || passages.dataset.loaded) return;
		passages.dataset.loaded = '1';
		void showPassages(passages, a, b, options);
	});
	const actions = card.createDiv({ cls: 'semantic-atlas-actions' });
	actions.createEl('button', { text: t('suggest.propertyButton') }).addEventListener('click', () => options.openProperty(a, b));
	actions.createEl('button', { text: t('suggest.link'), cls: 'mod-cta', attr: { 'aria-label': t('suggest.linkLabel', { from: options.label(a), to: options.label(b) }) } }).addEventListener('click', () => options.link(a, b));
	actions.createEl('button', { text: t('suggest.unrelated') }).addEventListener('click', () => options.judge(a, b, 'unrelated'));
	actions.createEl('button', { text: t('suggest.ignore') }).addEventListener('click', () => options.judge(a, b, 'ignored'));
}

async function showPassages(el: HTMLElement, a: string, b: string, options: SuggestionsPanelOptions): Promise<void> {
	const best = options.closestPassages(a, b);
	if (!best) { el.createEl('p', { text: options.t('suggest.noPassages') }); return; }
	const [left, right] = await Promise.all([options.passageText(a, best.a), options.passageText(b, best.b)]);
	for (const [id, text] of [[a, left], [b, right]] as const) {
		const quote = el.createEl('blockquote', { cls: 'semantic-atlas-passage' });
		quote.createEl('strong', { text: options.label(id) });
		quote.createDiv({ text });
	}
	el.createEl('p', { cls: 'semantic-atlas-message', text: options.t('suggest.similarity', { value: best.similarity.toFixed(2) }) });
}
