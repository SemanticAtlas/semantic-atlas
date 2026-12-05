/**
 * The landscape: the vault seen by meaning. Five tabs (map, clusters, over time, axes, structure) and the
 * "Quality of the analysis" panel. Everything comes from the last analysis; nothing here writes
 * to a note.
 */
import { ItemView, Platform, TFile, setIcon, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import { colourOf, type AnalysisResult, type Period } from '@semanticatlas/core';
import type SemanticAtlasPlugin from '../main';
import { IndexProgress } from './index-progress';
import { ExplorerController } from './explorer';
import type { MessageKey } from '../i18n';
import { qualityReport } from '../analysis/quality';
import { axisTable } from '../analysis/tables';
import { TimeDetails, extendToPeriod, timePeriod } from '../analysis/time-details';
import { TimeDetailModal } from './time-detail-modal';
import { renderTimeTable } from './time-table';
import { renderTimeChart } from './time-chart';
import { renderMeter } from './visual-meter';
import { buildFocusMatrix } from '../analysis/focus-matrix';
import { renderAxesSettingsAction, renderFocusMatrix } from './focus-matrix-view';
import { FocusDetailModal } from './focus-detail-modal';
import { inDateRange, landscapeGroups, landscapeGrowth, titleMatches, type LandscapeColour } from '../analysis/landscape-groups';
import type { DateSource } from '../settings/schema';

export const VIEW_TYPE_LANDSCAPE = 'semantic-atlas-landscape';

const TABS = ['map', 'clusters', 'time', 'axes', 'structure'] as const;
type Tab = (typeof TABS)[number];
const PERIODS: Period[] = ['year', 'quarter', 'month'];
const MEMBERS_SHOWN = 10;

interface LandscapeState extends Record<string, unknown> {
	tab: Tab;
	period: Period;
	dateSource: DateSource | 'default';
	dateProperty: string | null;
	colour: LandscapeColour;
	filter: string;
	from: string;
	to: string;
	explorer?: Record<string, unknown>;
}

const isTab = (x: unknown): x is Tab => typeof x === 'string' && (TABS as readonly string[]).includes(x);
const isPeriod = (x: unknown): x is Period => typeof x === 'string' && (PERIODS as string[]).includes(x);
const isDateSource = (x: unknown): x is DateSource | 'default' => x === 'default' || x === 'created' || x === 'modified' || x === 'property';

export class LandscapeView extends ItemView {
	private state: LandscapeState = { tab: 'map', period: 'month', dateSource: 'default', dateProperty: null, colour: 'cluster', filter: '', from: '', to: '' };
	private toolbar: HTMLElement | null = null;
	private tabBar: HTMLElement | null = null;
	private message: HTMLElement | null = null;
	private body: HTMLElement | null = null;
	private quality: HTMLDetailsElement | null = null;
	private map: ExplorerController | null = null;
	private mapHost: HTMLElement | null = null;
	private mapState: Record<string, unknown> = { layout: 'landscape' };
	private shown: AnalysisResult | null = null;
	private pendingSelection: string | null = null;
	private ticket = 0;

	constructor(
		leaf: WorkspaceLeaf,
		private readonly plugin: SemanticAtlasPlugin,
	) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_LANDSCAPE;
	}

	selectedNote(): string | null { return this.map?.selectedNote() ?? this.pendingSelection; }

	focusNote(id: string): void {
		this.pendingSelection = id;
		this.state.tab = 'map';
		this.app.workspace.requestSaveLayout();
		this.render(true);
	}

	getDisplayText(): string {
		return this.plugin.t('landscape.title');
	}

	override getIcon(): string {
		return 'map';
	}

	override getState(): Record<string, unknown> {
		return { ...super.getState(), ...this.state, explorer: this.map?.getState() ?? this.mapState };
	}

	override async setState(state: unknown, result: ViewStateResult): Promise<void> {
		if (typeof state === 'object' && state !== null) {
			const s = state as Partial<LandscapeState>;
			if (typeof s.explorer === 'object' && s.explorer !== null) {
				this.mapState = s.explorer;
				this.map?.setState(s.explorer);
			}
			if (isTab(s.tab)) this.state.tab = s.tab;
			if (isPeriod(s.period)) this.state.period = s.period;
			if (isDateSource(s.dateSource)) this.state.dateSource = s.dateSource;
			if (typeof s.dateProperty === 'string' || s.dateProperty === null) this.state.dateProperty = s.dateProperty;
			if (s.colour === 'cluster' || s.colour === 'nearest' || s.colour === 'relevance') this.state.colour = s.colour;
			if (typeof s.filter === 'string') this.state.filter = s.filter;
			if (!s.explorer) {
				this.mapState.filter = this.state.filter;
				this.mapState.colourBy = s.colour === 'nearest' ? 'nearest' : s.colour === 'relevance' ? 'relevanceBands' : 'cluster';
			}
			if (typeof s.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.from)) this.state.from = s.from;
			if (typeof s.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.to)) this.state.to = s.to;
		}
		await super.setState(state, result);
		this.render(true);
	}

	override async onOpen(): Promise<void> {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass('semantic-atlas-landscape');
		this.toolbar = contentEl.createDiv({ cls: 'semantic-atlas-toolbar' });
		const progress = new IndexProgress(contentEl.createDiv(), this.plugin.t);
		progress.update(this.plugin.index.getState());
		this.tabBar = contentEl.createDiv({ cls: 'semantic-atlas-tabs', attr: { role: 'tablist', 'aria-label': this.plugin.t('landscape.tabs') } });
		this.message = contentEl.createEl('p', { cls: 'semantic-atlas-message', attr: { 'aria-live': 'polite' } });
		this.mapHost = contentEl.createDiv({ cls: 'semantic-atlas-landscape-map', attr: { role: 'tabpanel' } });
		this.body = contentEl.createDiv({ cls: 'semantic-atlas-landscape-body', attr: { role: 'tabpanel' } });
		this.quality = contentEl.createEl('details', { cls: 'semantic-atlas-quality' });
		this.quality.open = false;
		this.register(this.plugin.analysis.onChange(() => this.render(false)));
		this.register(this.plugin.index.onChange((s) => {
			progress.update(s);
			if (s.phase !== 'indexing' && s.phase !== 'downloading') this.renderMessage();
		}));
		this.render(true);
		await Promise.resolve();
	}

	override onResize(): void {
		this.map?.onResize();
	}

	override async onClose(): Promise<void> {
		this.ticket++;
		if (this.map) {
			await this.map.onClose();
			this.removeChild(this.map);
			this.map = null;
		}
		await Promise.resolve();
	}

	private t(key: MessageKey, vars?: Record<string, string | number>): string {
		return this.plugin.t(key, vars);
	}

	private openNote(id: string, newLeaf = false): void {
		const file = this.app.vault.getFileByPath(id);
		if (file instanceof TFile) void this.app.workspace.getLeaf(newLeaf).openFile(file);
	}

	private noteLink(parent: HTMLElement, id: string, text?: string): HTMLElement {
		const label = text ?? this.app.vault.getFileByPath(id)?.basename ?? id;
		const a = parent.createEl('a', { cls: 'internal-link', text: label, href: '#' });
		a.addEventListener('click', (event) => {
			event.preventDefault();
			this.openNote(id, event.ctrlKey || event.metaKey);
		});
		return a;
	}

	/** Re-renders; `full` also rebuilds the current tab when the result did not change. */
	private render(full: boolean): void {
		if (!this.body) return;
		const result = this.plugin.analysis.result();
		this.renderToolbar();
		this.renderTabs();
		this.renderMessage();
		const usable = result && !result.skipped ? result : null;
		if (full || usable !== this.shown || this.state.tab !== 'map') {
			const scroll = this.body.scrollTop;
			this.renderBody(usable, full || usable !== this.shown);
			this.body.scrollTop = scroll;
		}
		this.shown = usable;
		this.renderQuality(usable);
	}

	private renderToolbar(): void {
		const bar = this.toolbar;
		if (!bar) return;
		bar.empty();
		const update = bar.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': this.t('landscape.update') } });
		setIcon(update, 'refresh-cw');
		update.disabled = !this.plugin.index.isReady() || this.plugin.analysis.getState().phase === 'running';
		update.addEventListener('click', () => void this.plugin.analysis.run());
		if (this.state.tab === 'time' && this.plugin.analysis.result()) {
			const filter = bar.createEl('input', {
				type: 'search',
				attr: { placeholder: this.t('landscape.filter'), 'aria-label': this.t('landscape.filterLabel') },
			});
			filter.value = this.state.filter;
			filter.addEventListener('input', () => {
				this.state.filter = filter.value;
				this.map?.setFilter(filter.value);
				this.mapState.filter = filter.value;
				this.app.workspace.requestSaveLayout();
				this.renderBody(this.plugin.analysis.result(), true);
			});
			const label = bar.createEl('label');
			label.appendText(`${this.t('explorer.colourBy')} `);
			const select = label.createEl('select', { cls: 'dropdown' });
			for (const value of ['cluster', 'nearest', 'relevance'] as const) select.createEl('option', { value, text: this.t(`landscape.colour.${value}`) });
			select.value = this.state.colour;
			select.addEventListener('change', () => {
				if (select.value !== 'cluster' && select.value !== 'nearest' && select.value !== 'relevance') return;
				this.state.colour = select.value;
				const colour = select.value === 'relevance' ? 'relevanceBands' : select.value;
				this.map?.setColour(colour);
				this.mapState.colourBy = colour;
				this.app.workspace.requestSaveLayout();
				this.render(true);
			});
			if (this.state.colour !== 'cluster' && this.plugin.settings.analysis.axes.length === 0) {
				bar.createSpan({ cls: 'semantic-atlas-message', text: this.t('relations.noAxes') });
			}
		}
	}

	private renderTabs(): void {
		const bar = this.tabBar;
		if (!bar) return;
		bar.empty();
		TABS.forEach((tab, i) => {
			const selected = tab === this.state.tab;
			const b = bar.createEl('button', {
				text: this.t(`landscape.tab.${tab}`),
				attr: { role: 'tab', 'aria-selected': String(selected), tabindex: selected ? '0' : '-1' },
			});
			b.toggleClass('is-active', selected);
			b.addEventListener('click', () => this.selectTab(tab));
			b.addEventListener('keydown', (event) => {
				const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
				if (step === 0) return;
				event.preventDefault();
				const next = TABS[(i + step + TABS.length) % TABS.length]!;
				this.selectTab(next);
				this.tabBar?.querySelectorAll('button')[TABS.indexOf(next)]?.focus();
			});
		});
	}

	private selectTab(tab: Tab): void {
		if (tab === this.state.tab) return;
		this.state.tab = tab;
		this.app.workspace.requestSaveLayout();
		this.render(true);
	}

	private renderMessage(): void {
		const el = this.message;
		if (!el) return;
		el.empty();
		const a = this.plugin.analysis.getState();
		const result = this.plugin.analysis.result();
		if (!this.plugin.index.isReady() && !result) {
			el.setText(this.t(Platform.isMobile ? 'landscape.notReadyMobile' : 'landscape.notReady'));
			const b = el.createEl('button', { text: this.t('related.setUpButton'), cls: 'mod-cta' });
			b.addEventListener('click', () => void this.plugin.setUpIndex());
			return;
		}
		if (a.phase === 'running') el.setText(this.t('landscape.running'));
		else if (a.phase === 'waiting' && !result) el.setText(this.t('landscape.waiting'));
		else if (a.phase === 'error') el.setText(this.t('landscape.error', { message: a.message }));
		else if (result?.skipped) el.setText(this.t('landscape.tooFew'));
		else if (result) el.setText(this.t('landscape.summary', { notes: result.notes.size, clusters: result.clusters.length, seconds: (a.ms / 1000).toFixed(1) }));
	}

	private renderBody(result: AnalysisResult | null, _changed: boolean): void {
		const body = this.body;
		const host = this.mapHost;
		if (!body || !host) return;
		this.ticket++;
		const mapTab = this.state.tab === 'map';
		host.toggle(mapTab);
		body.toggle(!mapTab);
		if (mapTab) {
			body.empty();
			if (!this.map) {
				this.map = this.addChild(new ExplorerController(this.leaf, this.plugin, host,
					(filter) => { this.state.filter = filter; },
					(colour) => {
						if (colour === 'cluster' || colour === 'nearest') this.state.colour = colour;
						else if (colour === 'relevanceBands') this.state.colour = 'relevance';
					},
				));
				this.map.setState(this.mapState);
				void this.map.onOpen();
			}
			if (this.pendingSelection) {
				this.map.focusNote(this.pendingSelection);
				this.pendingSelection = null;
			}
			this.map.onResize();
			return;
		}
		this.map?.pause();
		body.empty();
		if (!result) return;
		body.dataset.tab = this.state.tab;
		if (this.state.tab === 'clusters') this.renderClusters(body, result);
		else if (this.state.tab === 'time') void this.renderTime(body, result);
		else if (this.state.tab === 'axes') void this.renderAxes(body, result);
		else void this.renderStructure(body, result);
	}

	/** Refresh axis-dependent views after their settings change. */
	refreshInterestAxes(): void { this.render(true); }

	openMap(): void { this.selectTab('map'); }

	showSuggestions(): void {
		this.selectTab('map');
		this.map?.showSuggestions();
	}

	update3dWidgetVisibility(): void { this.map?.update3dWidgetVisibility(); }

	// ---- clusters -------------------------------------------------------------------------

	private renderClusters(body: HTMLElement, result: AnalysisResult): void {
		if (this.plugin.settings.llm.provider !== 'off') {
			const bar = body.createDiv({ cls: 'semantic-atlas-toolbar' });
			const b = bar.createEl('button', { text: this.t('llm.button') });
			b.addEventListener('click', () => {
				this.plugin.nameWithLlm();
			});
		}
		const summaries = this.plugin.analysis.summaries();
		const list = body.createDiv({ cls: 'semantic-atlas-clusters' });
		for (const c of result.clusters) {
			const card = list.createEl('section', { cls: 'semantic-atlas-cluster' });
			card.style.setProperty('--sa-swatch', colourOf(c.id));
			const head = card.createDiv({ cls: 'semantic-atlas-cluster-head' });
			head.createSpan({ cls: 'semantic-atlas-swatch', attr: { 'aria-hidden': 'true' } });
			const title = head.createEl('h3', { text: c.name });
			if (c.manual) head.createSpan({ cls: 'semantic-atlas-badge', text: this.t('clusters.manual') });
			const rename = head.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': this.t('clusters.rename') } });
			setIcon(rename, 'pencil');
			rename.addEventListener('click', () => {
				this.editName(head, title, c.id, c.name, c.manual);
			});

			const summary = summaries.get(c.id);
			if (summary) card.createEl('p', { cls: 'semantic-atlas-cluster-summary', text: summary });
			const facts = card.createEl('p', { cls: 'semantic-atlas-cluster-facts' });
			facts.appendText(`${this.t('clusters.notes', { count: c.size })} · ${this.t('clusters.stability', { percent: Math.round(c.stability * 100) })}`);
			renderMeter(card, c.stability * 100, 0, 100, this.t('clusters.stabilityMeter'), this.t('visual.unavailable'));
			const connectors = c.members.filter((id) => result.notes.get(id)?.role === 'connector').length;
			if (connectors > 0) facts.appendText(` · ${this.t('clusters.connectors', { count: connectors })}`);
			if (c.stability < 0.6) card.createEl('p', { cls: 'semantic-atlas-warning', text: this.t('clusters.unstable') });
			if (c.terms.length > 0) {
				card.createEl('p', { cls: 'semantic-atlas-label', text: this.t('clusters.terms') });
				card.createEl('p', { cls: 'semantic-atlas-cluster-terms', text: c.terms.join(', ') });
			}
			card.createEl('p', { cls: 'semantic-atlas-label', text: this.t('clusters.members') });
			card.createEl('p', { cls: 'semantic-atlas-message', text: this.t('clusters.membersHelp') });
			const member = (parent: HTMLElement, id: string): void => {
				const li = parent.createEl('li');
				this.noteLink(li, id);
				renderMeter(li, result.notes.get(id)?.centrality ?? Number.NaN, -1, 1, this.t('clusters.centrality', { note: this.app.vault.getFileByPath(id)?.basename ?? id }), this.t('visual.unavailable'));
			};
			const ul = card.createEl('ul');
			for (const id of c.members.slice(0, MEMBERS_SHOWN)) member(ul, id);
			if (c.members.length > MEMBERS_SHOWN) {
				const more = card.createEl('details');
				more.createEl('summary', { text: this.t('clusters.more', { count: c.members.length - MEMBERS_SHOWN }) });
				const rest = more.createEl('ul');
				for (const id of c.members.slice(MEMBERS_SHOWN)) member(rest, id);
			}
		}
	}

	private editName(head: HTMLElement, title: HTMLElement, id: number, name: string, manual: boolean): void {
		if (head.querySelector('form')) return;
		title.hide();
		const form = head.createEl('form', { cls: 'semantic-atlas-rename' });
		head.insertAfter(form, title);
		const input = form.createEl('input', { type: 'text', value: name, attr: { 'aria-label': this.t('clusters.renameLabel') } });
		form.createEl('button', { type: 'submit', text: this.t('clusters.save'), cls: 'mod-cta' });
		const cancel = form.createEl('button', { type: 'button', text: this.t('clusters.cancel') });
		if (manual) {
			const reset = form.createEl('button', { type: 'button', text: this.t('clusters.reset') });
			reset.addEventListener('click', () => void this.plugin.analysis.rename(id, ''));
		}
		const close = (): void => {
			form.remove();
			title.show();
		};
		cancel.addEventListener('click', close);
		input.addEventListener('keydown', (event) => {
			if (event.key === 'Escape') {
				event.preventDefault();
				close();
			}
		});
		form.addEventListener('submit', (event) => {
			event.preventDefault();
			void this.plugin.analysis.rename(id, input.value);
		});
		input.focus();
		input.select();
	}

	// ---- over time ------------------------------------------------------------------------

	private async renderTime(body: HTMLElement, result: AnalysisResult): Promise<void> {
		const ticket = this.ticket;
		const dateSource = this.state.dateSource === 'default' ? this.plugin.settings.analysis.dateSource : this.state.dateSource;
		const property = this.state.dateSource === 'default'
			? this.plugin.settings.index.dateProperty
			: this.state.dateProperty ?? this.plugin.settings.index.dateProperty;
		const source =
			dateSource === 'property'
				? property
					? this.t('time.source.property', { name: property })
					: this.t('time.source.propertyMissing')
				: this.t(`time.source.${dateSource}`);
		const controls = body.createDiv({ cls: 'semantic-atlas-toolbar' });
		const sourceLabel = controls.createEl('label');
		sourceLabel.appendText(`${this.t('time.dateSource')} `);
		const sourceSelect = sourceLabel.createEl('select', { cls: 'dropdown' });
		for (const value of ['default', 'created', 'modified', 'property'] as const) {
			sourceSelect.createEl('option', { value, text: this.t(`time.dateSource.${value}`) });
		}
		sourceSelect.value = this.state.dateSource;
		sourceSelect.addEventListener('change', () => {
			if (!isDateSource(sourceSelect.value)) return;
			this.state.dateSource = sourceSelect.value;
			this.app.workspace.requestSaveLayout();
			this.render(true);
		});
		if (this.state.dateSource === 'property') {
			const propertyLabel = controls.createEl('label');
			propertyLabel.appendText(`${this.t('time.dateProperty')} `);
			const input = propertyLabel.createEl('input', { type: 'text', attr: { placeholder: 'created' } });
			input.value = property;
			input.addEventListener('change', () => {
				this.state.dateProperty = input.value.trim();
				this.app.workspace.requestSaveLayout();
				this.render(true);
			});
		}
		const label = controls.createEl('label');
		label.appendText(`${this.t('time.period')} `);
		const select = label.createEl('select', { cls: 'dropdown' });
		for (const p of PERIODS) select.createEl('option', { value: p, text: this.t(`time.${p}`) });
		select.value = this.state.period;
		select.addEventListener('change', () => {
			if (!isPeriod(select.value)) return;
			this.state.period = select.value;
			this.app.workspace.requestSaveLayout();
			this.render(true);
		});
		for (const key of ['from', 'to'] as const) {
			const rangeLabel = controls.createEl('label');
			rangeLabel.appendText(`${this.t(`time.${key}`)} `);
			const input = rangeLabel.createEl('input', { type: 'date' });
			input.value = this.state[key];
			input.addEventListener('change', () => {
				this.state[key] = input.value;
				this.app.workspace.requestSaveLayout();
				this.render(true);
			});
		}
		body.createEl('p', { cls: 'semantic-atlas-message', text: `${source} ${this.t('time.utc')}` });

		let axes;
		try { axes = this.state.colour === 'cluster' ? [] : await this.plugin.analysis.axes(); }
		catch (error) { if (ticket === this.ticket) body.createEl('p', { text: this.t('relations.relevanceError', { message: String(error) }) }); return; }
		if (ticket !== this.ticket) return;
		const dates = this.plugin.analysis.dates(dateSource, property);
		const allowed = new Set([...result.notes.keys()].filter((id) => titleMatches(this.app.vault.getFileByPath(id)?.basename ?? id, this.state.filter) && inDateRange(dates.get(id), this.state.from, this.state.to)));
		const groups = landscapeGroups(result, this.state.colour, this.plugin.analysis.vectors(), axes, this.t('explorer.missing'));
		// The view reaches today (unless the date range ends earlier), shown at the right edge.
		const today = new Date().toISOString().slice(0, 10);
		const endsEarlier = this.state.to !== '' && this.state.to < today && Number.isFinite(Date.parse(this.state.to));
		const current = timePeriod(Date.parse(endsEarlier ? this.state.to : today), this.state.period);
		const table = extendToPeriod(landscapeGrowth(groups, dates, this.state.period, allowed), current, this.state.period);
		if (table.periods.length === 0) body.createEl('p', { text: this.t('time.noDates') });
		const details = new TimeDetails(groups, dates, this.state.period, allowed);
		const now = endsEarlier ? undefined : current;
		renderTimeChart(body, table, this.plugin.t, now);
		renderTimeTable(body, table, this.plugin.t, (group, period) => {
			new TimeDetailModal(this.app, this.plugin.t, { result, groups, mode: this.state.colour, details, group, period }).open();
		}, now);
	}

	// ---- axes -----------------------------------------------------------------------------

	// ---- structure ------------------------------------------------------------------------

	private async renderStructure(body: HTMLElement, result: AnalysisResult): Promise<void> {
		const ticket = ++this.ticket;
		const matrix = body.createDiv();
		void this.renderStructureFocus(matrix, result, ticket);
		const loading = body.createEl('p', { cls: 'semantic-atlas-message', text: this.t('structure.loading') });
		let report;
		try {
			report = await this.plugin.analysis.structure();
		} catch (error) {
			loading.setText(this.t('landscape.error', { message: error instanceof Error ? error.message : String(error) }));
			return;
		}
		if (ticket !== this.ticket || this.state.tab !== 'structure' || !report) return;
		loading.remove();
		body.createEl('p', { cls: 'semantic-atlas-message', text: this.t('structure.intro') });
		const fmt = (x: number): string => x.toLocaleString(undefined, { maximumFractionDigits: 2, minimumFractionDigits: 2 });
		const level = (ami: number): string => this.t(ami >= 0.5 ? 'structure.level.strong' : ami >= 0.2 ? 'structure.level.partial' : 'structure.level.weak');
		const name = (p: 'semantic' | 'links' | 'folders' | 'tags'): string => this.t(`structure.part.${p}`);

		body.createEl('h3', { text: this.t('structure.agreementTitle') });
		if (report.agreement.length === 0) body.createEl('p', { text: this.t('structure.noAgreement') });
		else {
			const wrap = body.createDiv({ cls: 'semantic-atlas-table-wrap' });
			const table = wrap.createEl('table', { cls: 'semantic-atlas-axes' });
			table.createEl('caption', { text: this.t('structure.agreementCaption') });
			const head = table.createEl('thead').createEl('tr');
			for (const h of ['structure.pair', 'structure.ami', 'structure.ari', 'structure.notes', 'structure.reading'] as const) head.createEl('th', { text: this.t(h), attr: { scope: 'col' } });
			const tbody = table.createEl('tbody');
			for (const a of report.agreement) {
				const tr = tbody.createEl('tr');
				tr.createEl('th', { text: `${name(a.a)} / ${name(a.b)}`, attr: { scope: 'row' } });
				const ami = tr.createEl('td', { cls: 'semantic-atlas-heat', text: fmt(a.ami) });
				ami.style.setProperty('--sa-heat', String(Math.max(0, Math.min(1, a.ami))));
				tr.createEl('td', { text: fmt(a.ari) });
				tr.createEl('td', { text: String(a.n) });
				tr.createEl('td', { text: level(a.ami) });
			}
		}
		body.createEl('p', { cls: 'semantic-atlas-message', text: this.t('structure.agreementHelp') });

		body.createEl('h3', { text: this.t('structure.modularityTitle') });
		const m = report.linkModularity;
		body.createEl('p', {
			text: m && !(m.nullSd > 0)
				? this.t('structure.modularityFlat', { links: m.links })
				: m
				? this.t(m.z >= 2 ? 'structure.modularityYes' : 'structure.modularityNo', { observed: fmt(m.observed), mean: fmt(m.nullMean), z: Number.isFinite(m.z) ? m.z.toFixed(1) : '–', links: m.links })
				: this.t('structure.fewLinks'),
		});

		const names = new Map(result.clusters.map((c) => [c.id, c.name]));
		const section = (title: MessageKey, empty: MessageKey, fill: (ul: HTMLElement) => number): void => {
			body.createEl('h3', { text: this.t(title) });
			const ul = body.createEl('ul');
			if (fill(ul) === 0) {
				ul.remove();
				body.createEl('p', { cls: 'semantic-atlas-message', text: this.t(empty) });
			}
		};
		section('structure.unlinkedTitle', report.linkModularity ? 'structure.unlinkedNone' : 'structure.fewLinks', (ul) => {
			for (const c of report.clustersWithoutLinks) ul.createEl('li', { text: this.t('structure.unlinked', { name: names.get(c.cluster) ?? String(c.cluster), size: c.size }) });
			return report.clustersWithoutLinks.length;
		});
		section('structure.scatteredTitle', 'structure.scatteredNone', (ul) => {
			for (const f of report.scatteredFolders.slice(0, 20)) {
				const parts = f.clusters.slice(0, 4).map((c) => `${names.get(c.cluster) ?? c.cluster} (${c.count})`).join(', ');
				ul.createEl('li', { text: this.t('structure.scattered', { folder: f.folder || '/', size: f.size, clusters: parts }) });
			}
			return report.scatteredFolders.length;
		});
		section('structure.misplacedTitle', 'structure.misplacedNone', (ul) => {
			for (const x of report.misplaced.slice(0, 30)) {
				const li = ul.createEl('li');
				this.noteLink(li, x.id);
				li.appendText(` ${this.t('structure.misplaced', { folder: x.folder || '/', other: x.neighbourFolder || '/', percent: Math.round(x.share * 100) })}`);
			}
			return report.misplaced.length;
		});
		body.createEl('p', { cls: 'semantic-atlas-message', text: this.t('structure.hint') });
	}

	private async renderStructureFocus(body: HTMLElement, result: AnalysisResult, ticket: number): Promise<void> {
		const showGroups = (message: string, configure = false): void => {
			body.empty();
			const matrix = buildFocusMatrix(result, new Map(), []);
			renderFocusMatrix(body, matrix, result, this.plugin.t, (detail) => new FocusDetailModal(this.app, this.plugin.t, detail).open(), { emptyMessage: message, ...(configure ? { configure: () => void this.plugin.openInterestAxisSettings() } : {}) });
		};
		if (this.plugin.settings.analysis.axes.length === 0) {
			showGroups(this.t('axes.none'), true);
			return;
		}
		if (this.plugin.index.isReadOnly()) {
			showGroups(this.t('axes.needsModel'));
			return;
		}
		showGroups(this.t('axes.loading'));
		try {
			const axes = await this.plugin.analysis.axes();
			if (ticket !== this.ticket || this.state.tab !== 'structure') return;
			if (!axes.length) { showGroups(this.t('axes.none'), true); return; }
			const matrix = buildFocusMatrix(result, this.plugin.analysis.vectors(), axes);
			body.empty();
			renderFocusMatrix(body, matrix, result, this.plugin.t, (detail) => new FocusDetailModal(this.app, this.plugin.t, detail).open());
		} catch (error) {
			if (ticket === this.ticket && this.state.tab === 'structure') showGroups(this.t('landscape.error', { message: error instanceof Error ? error.message : String(error) }));
		}
	}

	private async renderAxes(body: HTMLElement, result: AnalysisResult): Promise<void> {
		if (this.plugin.settings.analysis.axes.length === 0) {
			body.createEl('p', { text: this.t('axes.none') });
			renderAxesSettingsAction(body, this.plugin.t, () => void this.plugin.openInterestAxisSettings());
			return;
		}
		if (this.plugin.index.isReadOnly()) {
			body.createEl('p', { text: this.t('axes.needsModel') });
			return;
		}
		const ticket = ++this.ticket;
		const loading = body.createEl('p', { cls: 'semantic-atlas-message', text: this.t('axes.loading') });
		let axes;
		try {
			axes = await this.plugin.analysis.axes();
		} catch (error) {
			loading.setText(this.t('landscape.error', { message: error instanceof Error ? error.message : String(error) }));
			return;
		}
		if (ticket !== this.ticket || this.state.tab !== 'axes') return;
		loading.remove();
		const table = axisTable(result, this.plugin.analysis.vectors(), axes);
		body.createEl('p', { cls: 'semantic-atlas-message', text: this.t('axes.centileHelp') });
		const wrap = body.createDiv({ cls: 'semantic-atlas-table-wrap' });
		const el = wrap.createEl('table', { cls: 'semantic-atlas-axes' });
		el.createEl('caption', { text: this.t('axes.caption') });
		const headRow = el.createEl('thead').createEl('tr');
		headRow.createEl('th', { text: this.t('axes.cluster'), attr: { scope: 'col' } });
		for (const a of table.axes) headRow.createEl('th', { text: a, attr: { scope: 'col' } });
		const tbody = el.createEl('tbody');
		for (const row of table.rows) {
			const tr = tbody.createEl('tr');
			tr.style.setProperty('--sa-swatch', colourOf(row.cluster));
			const th = tr.createEl('th', { attr: { scope: 'row' } });
			th.createSpan({ cls: 'semantic-atlas-swatch', attr: { 'aria-hidden': 'true' } });
			th.appendText(row.name);
			for (const c of row.centiles) {
				const td = tr.createEl('td', { cls: 'semantic-atlas-heat', text: String(Math.round(c)) });
				td.style.setProperty('--sa-heat', String(Math.max(0, (c - 50) / 50)));
			}
		}
		for (const axis of table.axes) {
			const section = body.createEl('section', { cls: 'semantic-atlas-axis' });
			section.createEl('h3', { text: this.t('axes.top', { axis }) });
			section.createEl('p', { cls: 'semantic-atlas-message', text: this.t('axes.nearest', { count: table.nearest.get(axis) ?? 0 }) });
			const ul = section.createEl('ul');
			for (const hit of table.top.get(axis) ?? []) {
				const li = ul.createEl('li');
				this.noteLink(li, hit.id);
				renderMeter(li, hit.centile, 0, 100, this.t('axes.centileMeter', { note: this.app.vault.getFileByPath(hit.id)?.basename ?? hit.id, axis }), this.t('visual.unavailable'));
			}
		}
	}

	// ---- quality --------------------------------------------------------------------------

	private renderQuality(result: AnalysisResult | null): void {
		const el = this.quality;
		if (!el) return;
		const open = el.open;
		el.empty();
		el.toggle(result !== null);
		if (!result) return;
		el.open = open;
		el.createEl('summary', { text: this.t('quality.title') });
		const q = qualityReport(result);
		const fmt = (x: number): string => x.toLocaleString(undefined, { maximumFractionDigits: 2, minimumFractionDigits: 2 });
		el.createEl('p', { cls: 'semantic-atlas-message', text: this.t('quality.help') });
		const ul = el.createEl('ul');
		const item = (text: string, help?: string): HTMLElement => {
			const li = ul.createEl('li', { text });
			if (help) li.createDiv({ cls: 'semantic-atlas-message', text: help });
			return li;
		};
		item(this.t('quality.notes', { count: q.notes }));
		item(this.t('quality.clusters', { count: q.clusters, merged: q.mergedClusters }));
		const qualityLevel = (value: number, level: 'weak' | 'fair' | 'good'): string => Number.isFinite(value) ? this.t(`quality.level.${level}`) : this.t('visual.unavailable');
		renderMeter(item(this.t('quality.modularityLabel', { level: qualityLevel(q.modularity.value, q.modularity.level) }), this.t('quality.modularity.help')), q.modularity.value, -1, 1, this.t('quality.modularityMeter'), this.t('visual.unavailable'));
		renderMeter(item(this.t('quality.silhouetteLabel', { level: qualityLevel(q.silhouette.value, q.silhouette.level) }), this.t('quality.silhouette.help')), q.silhouette.value, -1, 1, this.t('quality.silhouetteMeter'), this.t('visual.unavailable'));
		renderMeter(item(this.t('quality.stability', { percent: Math.round(q.meanStability * 100) })), q.meanStability * 100, 0, 100, this.t('quality.stabilityMeter'), this.t('visual.unavailable'));
		const names = new Map(result.clusters.map((c) => [c.id, c.name]));
		item(q.unstable.length > 0 ? this.t('quality.unstable', { names: q.unstable.map((id) => names.get(id) ?? String(id)).join(', ') }) : this.t('quality.noUnstable'));
		item(this.t(q.hubs.correction === 'none' ? 'quality.hubsNone' : 'quality.hubs', { k: q.hubs.k, skewness: fmt(q.hubs.skewness) }));
		item(this.t('quality.duplicates', { count: q.nearDuplicates }));
		if (result.nearDuplicates.length > 0) {
			const dl = el.createEl('ul', { cls: 'semantic-atlas-pairs' });
			for (const p of result.nearDuplicates.slice(0, 10)) {
				const li = dl.createEl('li');
				this.noteLink(li, p.a);
				li.appendText(' ↔ ');
				this.noteLink(li, p.b);
				li.appendText(` (${fmt(p.similarity)})`);
			}
		}
		el.createEl('p', { cls: 'semantic-atlas-label', text: this.t('quality.isolated') });
		const iso = el.createEl('ul');
		for (const n of q.mostIsolated) {
			const li = iso.createEl('li');
			this.noteLink(li, n.id);
			renderMeter(li, n.isolation, 0, 2, this.t('quality.isolationMeter', { note: this.app.vault.getFileByPath(n.id)?.basename ?? n.id }), this.t('visual.unavailable'));
		}
		const at = this.plugin.analysis.getState().at;
		if (at > 0) el.createEl('p', { cls: 'semantic-atlas-message', text: this.t('quality.when', { date: new Date(at).toLocaleString() }) });
	}
}
