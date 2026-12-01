import { ItemView, Notice, TFile, setIcon, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import type SemanticAtlasPlugin from '../main';
import { SearchHistory } from './search-history';
import { SearchSelection } from './search-selection';
import { passageResultKey } from '../indexing/passage-results';
import type { NoteHit } from '../indexing/service';
import { HydeModal } from './hyde-modal';
import { IndexProgress } from './index-progress';
import { AnswerModal } from './answer-modal';

export const VIEW_TYPE_SEARCH = 'semantic-atlas-search';
const MAX_HISTORY = 30;

interface SearchState extends Record<string, unknown> {
	query: string;
	history: string[];
	mode: 'notes' | 'passages';
	limit: 20 | 50 | 100;
}

interface SearchResult { key: string; hit: NoteHit; file: TFile }

/** Persistent, query-first search alongside the editor. */
export class SemanticSearchView extends ItemView {
	private state: SearchState = { query: '', history: [], mode: 'notes', limit: 20 };
	private history = new SearchHistory([], '');
	private readonly selection = new SearchSelection();
	private input: HTMLInputElement | null = null;
	private modeInput: HTMLSelectElement | null = null;
	private limitInput: HTMLSelectElement | null = null;
	private body: HTMLElement | null = null;
	private timer: number | null = null;
	private ticket = 0;
	private hyde: { query: string; text: string; id: number } | null = null;
	private hydeId = 0;
	private hydeRequestId = 0;
	private previousButton: HTMLButtonElement | null = null;
	private nextButton: HTMLButtonElement | null = null;

	constructor(leaf: WorkspaceLeaf, private readonly plugin: SemanticAtlasPlugin) {
		super(leaf);
	}

	getViewType(): string { return VIEW_TYPE_SEARCH; }
	getDisplayText(): string { return this.plugin.t('search.title'); }
	override getIcon(): string { return 'search'; }

	override getState(): Record<string, unknown> {
		return { ...super.getState(), ...this.state };
	}

	override async setState(value: unknown, result: ViewStateResult): Promise<void> {
		if (typeof value === 'object' && value !== null) {
			const state = value as Partial<SearchState>;
			this.state = {
				query: typeof state.query === 'string' ? state.query : '',
				history: Array.isArray(state.history) ? state.history.filter((item): item is string => typeof item === 'string').slice(-MAX_HISTORY) : [],
				mode: state.mode === 'passages' ? 'passages' : 'notes',
				limit: state.limit === 50 || state.limit === 100 ? state.limit : 20,
			};
			this.history = new SearchHistory(this.state.history, this.state.query, MAX_HISTORY);
			if (this.hyde?.query !== this.state.query.trim()) this.hyde = null;
		}
		await super.setState(value, result);
		if (this.input) this.input.value = this.state.query;
		if (this.modeInput) this.modeInput.value = this.state.mode;
		if (this.limitInput) this.limitInput.value = String(this.state.limit);
		this.updateHistoryButtons();
		this.scheduleSearch();
	}

	override async onOpen(): Promise<void> {
		this.contentEl.empty();
		this.contentEl.addClass('semantic-atlas-search');
		const bar = this.contentEl.createDiv({ cls: 'semantic-atlas-search-controls' });
		const button = (label: string, icon: string, callback: () => void): HTMLButtonElement => {
			const el = bar.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': label, title: label } });
			setIcon(el, icon);
			el.addEventListener('click', callback);
			return el;
		};
		this.previousButton = button(this.plugin.t('search.previous'), 'arrow-left', () => this.navigateHistory(-1));
		this.nextButton = button(this.plugin.t('search.next'), 'arrow-right', () => this.navigateHistory(1));
		this.input = bar.createEl('input', { type: 'search', attr: { 'aria-label': this.plugin.t('search.title'), placeholder: this.plugin.t('search.placeholder') } });
		this.input.value = this.state.query;
		this.input.addEventListener('input', () => {
			this.state.query = this.input?.value ?? '';
			if (this.hyde?.query !== this.state.query.trim()) this.hyde = null;
			this.hydeRequestId++;
			this.history.edit(this.state.query);
			this.updateHistoryButtons();
			this.scheduleSearch();
		});
		this.input.addEventListener('keydown', (event) => {
			if (event.key === 'Enter') {
				event.preventDefault();
				this.rememberQuery();
				this.scheduleSearch(0);
			}
		});
		const options = this.contentEl.createDiv({ cls: 'semantic-atlas-toolbar' });
		const modeLabel = options.createEl('label', { text: this.plugin.t('search.mode') });
		const mode = modeLabel.createEl('select', { cls: 'dropdown' });
		this.modeInput = mode;
		for (const value of ['notes', 'passages'] as const) mode.createEl('option', { value, text: this.plugin.t(`search.mode.${value}`) });
		mode.value = this.state.mode;
		mode.addEventListener('change', () => {
			this.state.mode = mode.value === 'passages' ? 'passages' : 'notes';
			this.scheduleSearch(0);
		});
		const limitLabel = options.createEl('label', { text: this.plugin.t('search.limit') });
		const limit = limitLabel.createEl('select', { cls: 'dropdown' });
		this.limitInput = limit;
		for (const value of [20, 50, 100] as const) limit.createEl('option', { value: String(value), text: String(value) });
		limit.value = String(this.state.limit);
		limit.addEventListener('change', () => {
			this.state.limit = limit.value === '100' ? 100 : limit.value === '50' ? 50 : 20;
			this.scheduleSearch(0);
		});
		const hyde = options.createEl('button', { text: this.plugin.t('hyde.action') });
		hyde.addEventListener('click', () => {
			const query = this.state.query.trim();
			if (!query) {
				new Notice(this.plugin.t('search.prompt'));
				return;
			}
			const requestId = ++this.hydeRequestId;
			new HydeModal(this.app, this.plugin, query, (original, text) => {
				if (!this.body || this.state.query.trim() !== original || requestId !== this.hydeRequestId) {
					new Notice(this.plugin.t('hyde.queryChanged'));
					return;
				}
				this.hyde = { query: original, text, id: ++this.hydeId };
				this.scheduleSearch(0);
			}).open();
		});
		const progress = new IndexProgress(this.contentEl.createDiv(), this.plugin.t);
		progress.update(this.plugin.index.getState());
		this.body = this.contentEl.createDiv({ cls: 'semantic-atlas-search-results', attr: { 'aria-live': 'polite' } });
		let lastPhase = this.plugin.index.getState().phase;
		this.register(this.plugin.index.onChange((state) => {
			progress.update(state);
			if (state.phase !== lastPhase && this.state.query) this.scheduleSearch();
			lastPhase = state.phase;
		}));
		this.updateHistoryButtons();
		this.scheduleSearch();
		await Promise.resolve();
	}

	override async onClose(): Promise<void> {
		this.ticket++;
		this.hydeRequestId++;
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.timer = null;
		this.input = null;
		this.modeInput = null;
		this.limitInput = null;
		this.body = null;
		this.hyde = null;
		this.selection.reset('');
		await Promise.resolve();
	}

	setQuery(query: string): void {
		this.hydeRequestId++;
		this.state.query = query.trim();
		if (this.hyde?.query !== this.state.query) this.hyde = null;
		if (this.input) this.input.value = this.state.query;
		this.rememberQuery();
		this.scheduleSearch(0);
	}

	private rememberQuery(): void {
		const query = this.state.query.trim();
		if (!query) return;
		this.history.remember(query);
		this.state.history = this.history.history;
		this.updateHistoryButtons();
		this.app.workspace.requestSaveLayout();
	}

	private updateHistoryButtons(): void {
		if (this.previousButton) this.previousButton.disabled = !this.history.canPrevious;
		if (this.nextButton) this.nextButton.disabled = !this.history.canNext;
	}

	private navigateHistory(direction: -1 | 1): void {
		const query = this.history.move(direction);
		if (query === null) return;
		this.hydeRequestId++;
		this.state.query = query;
		if (this.hyde?.query !== query.trim()) this.hyde = null;
		if (this.input) this.input.value = this.state.query;
		this.updateHistoryButtons();
		this.app.workspace.requestSaveLayout();
		this.scheduleSearch(0);
	}

	private scheduleSearch(delay = 250): void {
		this.ticket++;
		if (this.selection.reset(`${this.state.mode}\u0000${this.state.query.trim()}\u0000${this.hyde?.id ?? 0}`)) this.body?.empty();
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.timer = window.setTimeout(() => {
			this.timer = null;
			this.app.workspace.requestSaveLayout();
			void this.search(this.ticket);
		}, delay);
	}

	private renderHyde(body: HTMLElement, query: string): void {
		if (!this.hyde || this.hyde.query !== query) return;
		const details = body.createEl('details');
		details.createEl('summary', { text: this.plugin.t('hyde.used') });
		details.createEl('p', { text: this.hyde.text });
		const clear = details.createEl('button', { text: this.plugin.t('hyde.disable') });
		clear.addEventListener('click', () => { this.hyde = null; this.hydeRequestId++; this.scheduleSearch(0); });
	}

	private async search(ticket: number): Promise<void> {
		const body = this.body;
		if (!body) return;
		body.empty();
		const query = this.state.query.trim();
		if (!query) {
			body.createEl('p', { cls: 'semantic-atlas-message', text: this.plugin.t('search.prompt') });
			return;
		}
		this.renderHyde(body, query);
		if (!this.plugin.index.isReady()) {
			body.createEl('p', { cls: 'semantic-atlas-message', text: this.plugin.t('search.notReady') });
			return;
		}
		if (this.state.mode === 'passages' && !this.plugin.index.canSearchPassages()) {
			body.createEl('p', { cls: 'semantic-atlas-message', text: this.plugin.t('search.passagesUnavailable') });
			return;
		}
		body.createEl('p', { cls: 'semantic-atlas-message', text: this.plugin.t('search.searching') });
		try {
			const revision = this.plugin.index.revision();
			const semanticQuery = this.hyde?.query === query ? this.hyde.text : undefined;
			const hits = this.state.mode === 'passages'
				? await this.plugin.index.searchPassages(query, this.state.limit, semanticQuery)
				: await this.plugin.index.search(query, this.state.limit, semanticQuery);
			if (ticket !== this.ticket || this.body !== body) return;
			if (revision !== this.plugin.index.revision()) {
				this.scheduleSearch(0);
				return;
			}
			body.empty();
			this.renderHyde(body, query);
			const results = hits.flatMap((hit) => {
				const file = this.app.vault.getFileByPath(hit.id);
				if (!(file instanceof TFile)) return [];
				const key = this.state.mode === 'passages' && hit.passage ? passageResultKey(hit.id, hit.passage.start, hit.passage.end) : hit.id;
				return [{ key, hit, file }];
			});
			const resultIds = results.map(({ key }) => key);
			this.selection.retain(resultIds);
			if (results.length === 0) {
				body.createEl('p', { cls: 'semantic-atlas-message', text: this.plugin.t('search.empty') });
				return;
			}
			const copy = body.createEl('button', { text: this.plugin.t('search.copySelected') });
			const copySources = body.createEl('button', { text: this.plugin.t('search.copySources') });
			const answer = body.createEl('button', { text: this.plugin.t('answer.action') });
			answer.addEventListener('click', () => {
				if (revision !== this.plugin.index.revision()) {
					new Notice(this.plugin.t('answer.changed'));
					this.scheduleSearch(0);
					return;
				}
				const selected = results.filter(({ key }) => this.selection.has(key));
				const sources = (selected.length ? selected : results).slice(0, 5);
				new AnswerModal(this.app, this.plugin, query, sources.map(({ hit }) => hit)).open();
			});
			const updateCopy = (): void => {
				copy.disabled = this.selection.ordered(resultIds).length === 0;
				copySources.disabled = copy.disabled;
			};
			updateCopy();
			copy.addEventListener('click', () => void this.copySelection(results, false));
			copySources.addEventListener('click', () => void this.copySelection(results, true));
			copySources.title = this.plugin.t('search.copySourcesHint');
			if (this.state.mode === 'passages') body.createEl('p', { cls: 'semantic-atlas-message', text: this.plugin.t('search.passagesRanking') });
			const list = body.createEl('ol', { cls: 'semantic-atlas-related-items' });
			for (const { key, hit, file } of results) {
				const item = list.createEl('li');
				const row = item.createDiv({ cls: 'semantic-atlas-related-row' });
				const label = hit.passage?.headings.length ? `${file.path} — ${hit.passage.headings.join(' › ')}` : file.path;
				const select = row.createEl('input', { type: 'checkbox', attr: { 'aria-label': this.plugin.t('search.selectResult', { note: label }) } });
				select.checked = this.selection.has(key);
				select.addEventListener('change', () => {
					this.selection.set(key, select.checked);
					updateCopy();
				});
				const title = row.createEl('a', { cls: 'internal-link semantic-atlas-related-title', text: file.basename, href: '#' });
				title.draggable = true;
				title.setAttribute('data-href', file.path);
				title.addEventListener('click', (event) => {
					event.preventDefault();
					this.rememberQuery();
					void this.app.workspace.getLeaf(event.ctrlKey || event.metaKey ? 'tab' : false).openFile(file);
				});
				title.addEventListener('dragstart', (event) => {
					const source = this.app.workspace.getActiveFile()?.path ?? '';
					event.dataTransfer?.setData('text/plain', this.app.fileManager.generateMarkdownLink(file, source));
				});
				if (hit.passage) {
					const passage = hit.passage;
					const details = item.createEl('details');
					details.createEl('summary', { text: passage.headings.length ? passage.headings.join(' › ') : this.plugin.t('search.preview') });
					const text = await this.plugin.index.passageText(hit.id, passage, 800);
					if (ticket !== this.ticket || this.body !== body) return;
					details.createDiv({ cls: 'semantic-atlas-related-excerpt', text });
				}
			}
		} catch (error) {
			if (ticket !== this.ticket || this.body !== body) return;
			this.plugin.log.error('semantic search', error);
			body.empty();
			this.renderHyde(body, query);
			body.createEl('p', { cls: 'semantic-atlas-message', text: this.plugin.t('search.error') });
			new Notice(this.plugin.t('search.error'));
		}
	}

	private async copySelection(results: readonly SearchResult[], includeSources: boolean): Promise<void> {
		const ticket = this.ticket;
		const revision = this.plugin.index.revision();
		const source = this.app.workspace.getActiveFile()?.path ?? '';
		const selected = results.filter(({ key }) => this.selection.has(key));
		if (selected.length === 0) {
			new Notice(this.plugin.t('search.noSelection'));
			return;
		}
		try {
			const entries: string[] = [];
			for (const { hit, file } of selected) {
				if (this.app.vault.getFileByPath(file.path) !== file) throw new Error(`Note no longer available: ${file.path}`);
				const heading = hit.passage?.headings.at(-1);
				const headings = this.app.metadataCache.getFileCache(file)?.headings ?? [];
				const subpath = heading && headings.filter((entry) => entry.heading === heading).length === 1 ? `#${heading}` : '';
				const link = this.app.fileManager.generateMarkdownLink(file, source, subpath);
				if (!includeSources) {
					entries.push(`- ${link}`);
					continue;
				}
				let excerpt: string;
				if (hit.passage) excerpt = await this.plugin.index.passageText(file.path, hit.passage, 4000);
				else {
					const text = await this.app.vault.cachedRead(file);
					excerpt = text.length > 4000 ? `${text.slice(0, 3999)}…` : text;
				}
				const quoted = excerpt.split(/\r?\n/).map((line) => `> ${line}`).join('\n');
				entries.push(`- ${link}\n\n${quoted}`);
			}
			if (ticket !== this.ticket || (includeSources && revision !== this.plugin.index.revision())
				|| selected.some(({ key }) => !this.selection.has(key))
				|| results.filter(({ key }) => this.selection.has(key)).length !== selected.length) {
				new Notice(this.plugin.t('search.selectionChanged'));
				return;
			}
			await navigator.clipboard.writeText(entries.join(includeSources ? '\n\n' : '\n'));
			new Notice(this.plugin.t('related.copied', { count: selected.length }));
		} catch (error) {
			this.plugin.log.error('copy search results', error);
			new Notice(this.plugin.t('search.copyError'));
		}
	}
}
