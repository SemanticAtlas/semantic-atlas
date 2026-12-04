import { ItemView, Notice, TFile, setIcon, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import { RelationsView, type ClusterInfo, type ExplorerLegend, type LinkLayer, type OpenInfo } from '@semanticatlas/core';
import { collectRelations, relationOverlays, withSemanticGroups, type CollectedRelations } from '../adapter/collect';
import { linkResolver, readAttachments, readNotes } from '../adapter/vault';
import { CATEGORY_BY, NUMBER_BY, SIZE_BY, type SizeBy, type VariableContext } from '../explorer/variables';
import type SemanticAtlasPlugin from '../main';
import { relationsEncoding, type RelationsColourBy } from './relations-encoding';
import { fitRelations, installRelationsPinch, zoomRelations } from './relations-navigation';
import { DEFAULT_NODE_SCALE, DEFAULT_RELATIONS_FORCES, NODE_SCALE_LIMITS, RELATIONS_FORCE_LIMITS, readNodeScale, readRelationsForces, type RelationsForces } from './relations-settings';
import { installGraphKeyboard } from './graph-keyboard';
import { filterRelations } from './relations-filter';
import { applyRelationsGroups, readRelationsGroups, type RelationsGroup } from './relations-groups';
import { createRelationsOptions, updateRelationsOptionsDefault, wrapRelationsList } from './relations-options';

export const VIEW_TYPE_RELATIONS = 'semantic-atlas-relations';

export interface RelationsViewState extends Record<string, unknown> {
	local: boolean;
	depth: number;
	showUnresolved: boolean;
	showAttachments: boolean;
	colourBy: RelationsColourBy;
	sizeBy: SizeBy;
	/** Factor applied to every node radius. */
	nodeScale: number;
	layers: LinkLayer[];
	forces: RelationsForces;
	semanticNeighbours: boolean;
	suggestedLinks: boolean;
	neighbourCount: number;
	suggestionCount: number;
	query: string;
	hideOrphans: boolean;
	customGroups: RelationsGroup[];
}

const LINK_LAYERS: readonly LinkLayer[] = ['link', 'embed', 'property'];
const COLOUR_OPTIONS: readonly RelationsColourBy[] = ['theme', ...CATEGORY_BY, ...NUMBER_BY];
const isColour = (value: unknown): value is RelationsColourBy => typeof value === 'string' && (COLOUR_OPTIONS as readonly string[]).includes(value);
const isSize = (value: unknown): value is SizeBy => typeof value === 'string' && (SIZE_BY as readonly string[]).includes(value);
const NEIGHBOUR_COUNTS = [1, 3, 5, 10, 15] as const;
const SUGGESTION_COUNTS = [10, 25, 50, 100, 200] as const;
const DEFAULT_STATE: RelationsViewState = {
	local: false, depth: 1, showUnresolved: false, showAttachments: false, colourBy: 'cluster', sizeBy: 'degree', nodeScale: DEFAULT_NODE_SCALE,
	layers: [...LINK_LAYERS], forces: { ...DEFAULT_RELATIONS_FORCES },
	semanticNeighbours: false, suggestedLinks: false, neighbourCount: 3, suggestionCount: 50,
	query: '', hideOrphans: false, customGroups: [],
};
const REFRESH_DELAY_MS = 1000;

const isState = (value: unknown): value is Partial<RelationsViewState> & { colourByCluster?: unknown } => typeof value === 'object' && value !== null;

/** Graph of the explicit links between notes, global or around the active note. */
export class RelationsLeafView extends ItemView {
	private state: RelationsViewState = { ...DEFAULT_STATE, layers: [...DEFAULT_STATE.layers], forces: { ...DEFAULT_STATE.forces } };
	private graph: RelationsView | null = null;
	private host: HTMLElement | null = null;
	private toolbar: HTMLElement | null = null;
	private options: HTMLDetailsElement | null = null;
	private listOptions: HTMLDetailsElement | null = null;
	private listOpen: boolean | null = null;
	private legend: HTMLElement | null = null;
	private message: HTMLElement | null = null;
	private refreshTimer: number | null = null;
	private lastNote: string | null = null;
	private groupsKey = '';
	private data: CollectedRelations | null = null;
	private mountTicket = 0;
	private forcesOpen = false;
	private groupsOpen = false;
	private styleTicket = 0;
	private styleError = '';
	private navigationEl: HTMLElement | null = null;
	private pinchCleanup: (() => void) | null = null;
	private expanded = false;
	private expandedEl: HTMLElement | null = null;
	private filterTimer: number | null = null;
	private focusFiltered = false;
	private pendingSelection: string | null = null;

	constructor(
		leaf: WorkspaceLeaf,
		private readonly plugin: SemanticAtlasPlugin,
	) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_RELATIONS;
	}

	selectedNote(): string | null { return this.graph?.getViewState().selected ?? (this.state.local ? this.lastNote : null); }

	focusNote(id: string): void {
		this.pendingSelection = id;
		if (this.state.local && this.lastNote !== id) {
			this.lastNote = id;
			this.refresh();
			return;
		}
		this.applyPendingSelection();
	}

	private applyPendingSelection(): void {
		if (!this.graph || !this.data || !this.pendingSelection) return;
		const id = this.pendingSelection;
		this.pendingSelection = null;
		if (!this.graph.centerOn(id)) new Notice(this.plugin.t('navigation.notVisible'));
	}

	getDisplayText(): string {
		return this.plugin.t(this.state.local ? 'relations.localTitle' : 'relations.title');
	}

	override getIcon(): string {
		return 'git-fork';
	}

	override getState(): Record<string, unknown> {
		return { ...super.getState(), ...this.state };
	}

	override async setState(state: unknown, result: ViewStateResult): Promise<void> {
		const previousState = this.state;
		if (isState(state)) {
			this.state = {
				local: typeof state.local === 'boolean' ? state.local : this.state.local,
				depth: typeof state.depth === 'number' ? Math.min(3, Math.max(1, Math.round(state.depth))) : this.state.depth,
				showUnresolved: typeof state.showUnresolved === 'boolean' ? state.showUnresolved : this.state.showUnresolved,
				showAttachments: typeof state.showAttachments === 'boolean' ? state.showAttachments : this.state.showAttachments,
				colourBy: isColour(state.colourBy) ? state.colourBy : typeof state.colourByCluster === 'boolean' ? (state.colourByCluster ? 'cluster' : 'theme') : this.state.colourBy,
				sizeBy: isSize(state.sizeBy) ? state.sizeBy : this.state.sizeBy,
				nodeScale: state.nodeScale === undefined ? this.state.nodeScale : readNodeScale(state.nodeScale),
				layers: Array.isArray(state.layers) ? LINK_LAYERS.filter((layer) => state.layers?.includes(layer)) : this.state.layers,
				forces: state.forces === undefined ? this.state.forces : readRelationsForces(state.forces),
				semanticNeighbours: typeof state.semanticNeighbours === 'boolean' ? state.semanticNeighbours : this.state.semanticNeighbours,
				suggestedLinks: typeof state.suggestedLinks === 'boolean' ? state.suggestedLinks : this.state.suggestedLinks,
				neighbourCount: typeof state.neighbourCount === 'number' && (NEIGHBOUR_COUNTS as readonly number[]).includes(state.neighbourCount) ? state.neighbourCount : this.state.neighbourCount,
				suggestionCount: typeof state.suggestionCount === 'number' && (SUGGESTION_COUNTS as readonly number[]).includes(state.suggestionCount) ? state.suggestionCount : this.state.suggestionCount,
				query: typeof state.query === 'string' ? state.query : this.state.query,
				hideOrphans: typeof state.hideOrphans === 'boolean' ? state.hideOrphans : this.state.hideOrphans,
				customGroups: state.customGroups === undefined ? this.state.customGroups : readRelationsGroups(state.customGroups),
			};
		}
		if (previousState.local !== this.state.local) {
			if (this.options) updateRelationsOptionsDefault(this.options, this.state.local);
			this.listOpen = null;
		}
		await super.setState(state, result);
		if (this.graph && JSON.stringify(this.state) === JSON.stringify(previousState)) return;
		this.renderToolbar();
		await this.mountGraph();
	}

	override async onOpen(): Promise<void> {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass('semantic-atlas-relations');
		const options = createRelationsOptions(contentEl, this.plugin.t('relations.options'), this.plugin.t('relations.legend'), this.state.local, () => this.graph?.notifyResize());
		this.options = options.container;
		this.toolbar = options.toolbar;
		this.legend = options.legend;
		this.message = contentEl.createEl('p', { cls: 'semantic-atlas-message', text: this.plugin.t('relations.loading') });
		this.host = contentEl.createDiv({ cls: 'semantic-atlas-relations-host' });
		this.register(installGraphKeyboard(this.host, () => this.plugin.settings.graphKeys));
		this.navigationEl = this.host.createDiv({ cls: 'semantic-atlas-relations-navigation' });
		this.renderNavigation();
		this.registerDomEvent(contentEl.ownerDocument, 'keydown', (event) => {
			if (event.key === 'Escape' && this.expanded) {
				event.preventDefault();
				event.stopPropagation();
				this.setExpanded(false);
			}
		}, true);
		this.lastNote = this.app.workspace.getActiveFile()?.path ?? null;
		this.renderToolbar();

		this.registerEvent(this.app.metadataCache.on('resolved', () => this.scheduleRefresh()));
		this.registerEvent(this.app.vault.on('create', () => this.scheduleRefresh()));
		this.registerEvent(this.app.vault.on('delete', () => this.scheduleRefresh()));
		this.registerEvent(this.app.vault.on('rename', () => this.scheduleRefresh()));
		this.registerEvent(
			this.app.workspace.on('file-open', (file) => {
				if (!file) return;
				this.lastNote = file.path;
				if (this.state.local) this.refresh();
			}),
		);
		this.registerEvent(this.app.workspace.on('css-change', () => this.graph?.refreshTheme()));
		this.registerEvent(this.app.workspace.on('active-leaf-change', (leaf) => {
			if (this.expanded && leaf !== this.leaf) this.setExpanded(false, false);
		}));
		this.register(this.plugin.analysis.onChange(() => {
			if (this.semanticGroupsKey() !== this.groupsKey) this.refresh();
			else {
				this.updateOverlays();
				this.updateMessage();
				void this.updateStyles();
			}
		}));
		await this.mountGraph();
	}

	override async onClose(): Promise<void> {
		this.mountTicket++;
		this.styleTicket++;
		if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer);
		if (this.filterTimer !== null) window.clearTimeout(this.filterTimer);
		this.refreshTimer = null;
		this.filterTimer = null;
		this.graph?.dispose();
		this.pinchCleanup?.();
		this.pinchCleanup = null;
		this.graph = null;
		this.expandedEl?.remove();
		this.expandedEl = null;
		this.expanded = false;
		this.host = null;
		this.options = null;
		this.listOptions = null;
		this.listOpen = null;
		this.legend = null;
		this.navigationEl = null;
		this.data = null;
	}

	private setExpanded(expanded: boolean, restoreFocus = true): void {
		const host = this.host;
		if (!host || expanded === this.expanded) return;
		this.expanded = expanded;
		if (expanded) {
			this.expandedEl = this.contentEl.ownerDocument.body.createDiv({ cls: 'semantic-atlas-relations semantic-atlas-relations-expanded' });
			this.expandedEl.append(host);
		} else {
			this.contentEl.append(host);
			this.expandedEl?.remove();
			this.expandedEl = null;
		}
		this.renderNavigation();
		this.graph?.notifyResize();
		if (restoreFocus) this.navigationEl?.querySelector<HTMLButtonElement>('[data-expand]')?.focus();
	}

	private renderNavigation(): void {
		const nav = this.navigationEl;
		if (!nav) return;
		nav.empty();
		const button = (label: string, icon: string, action: () => void): HTMLButtonElement => {
			const el = nav.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': label, title: label } });
			setIcon(el, icon);
			el.addEventListener('click', action);
			return el;
		};
		button(this.plugin.t('relations.zoomIn'), 'zoom-in', () => { if (this.graph) zoomRelations(this.graph, 1.25); });
		button(this.plugin.t('relations.zoomOut'), 'zoom-out', () => { if (this.graph) zoomRelations(this.graph, 0.8); });
		button(this.plugin.t('relations.fit'), 'scan', () => { if (this.graph) fitRelations(this.graph); });
		const label = this.plugin.t(this.expanded ? 'relations.exitExpanded' : 'relations.expand');
		const expand = button(label, this.expanded ? 'minimize-2' : 'maximize-2', () => this.setExpanded(!this.expanded));
		expand.setAttribute('data-expand', '');
		expand.setAttribute('aria-pressed', String(this.expanded));
	}

	private renderToolbar(): void {
		const bar = this.toolbar;
		if (!bar) return;
		const t = this.plugin.t;
		bar.empty();

		const search = bar.createEl('input', { type: 'search', cls: 'semantic-atlas-relations-filter', attr: { placeholder: t('relations.filter'), 'aria-label': t('relations.filter') } });
		search.value = this.state.query;
		search.addEventListener('input', () => {
			this.state = { ...this.state, query: search.value };
			this.app.workspace.requestSaveLayout();
			if (this.filterTimer !== null) window.clearTimeout(this.filterTimer);
			this.filterTimer = window.setTimeout(() => {
				this.filterTimer = null;
				this.refresh();
			}, 250);
		});
		const orphansLabel = bar.createEl('label', { cls: 'semantic-atlas-toggle' });
		const orphans = orphansLabel.createEl('input', { type: 'checkbox' });
		orphans.checked = this.state.hideOrphans;
		orphansLabel.appendText(t('relations.hideOrphans'));
		orphans.addEventListener('change', () => void this.updateState({ hideOrphans: orphans.checked }));

		const localLabel = bar.createEl('label', { cls: 'semantic-atlas-toggle' });
		const local = localLabel.createEl('input', { type: 'checkbox' });
		local.checked = this.state.local;
		localLabel.appendText(t('relations.local'));
		local.addEventListener('change', () => void this.updateState({ local: local.checked }));

		const depthLabel = bar.createEl('label', { cls: 'semantic-atlas-depth' });
		depthLabel.appendText(t('relations.depth'));
		const depth = depthLabel.createEl('select');
		for (const d of [1, 2, 3]) depth.createEl('option', { text: String(d), value: String(d) });
		depth.value = String(this.state.depth);
		depth.disabled = !this.state.local;
		depth.addEventListener('change', () => void this.updateState({ depth: Number(depth.value) }));

		const ghostsLabel = bar.createEl('label', { cls: 'semantic-atlas-toggle' });
		const ghosts = ghostsLabel.createEl('input', { type: 'checkbox' });
		ghosts.checked = this.state.showUnresolved;
		ghostsLabel.appendText(t('relations.showUnresolved'));
		ghosts.addEventListener('change', () => void this.updateState({ showUnresolved: ghosts.checked }));

		const attachmentsLabel = bar.createEl('label', { cls: 'semantic-atlas-toggle' });
		const attachments = attachmentsLabel.createEl('input', { type: 'checkbox' });
		attachments.checked = this.state.showAttachments;
		attachmentsLabel.appendText(t('relations.showAttachments'));
		attachments.addEventListener('change', () => void this.updateState({ showAttachments: attachments.checked }));

		const colourLabel = bar.createEl('label', { cls: 'semantic-atlas-depth' });
		colourLabel.appendText(t('explorer.colourBy'));
		const colour = colourLabel.createEl('select');
		for (const value of COLOUR_OPTIONS) {
			if (value === 'relevance' && this.plugin.settings.analysis.axes.length === 0 && this.state.colourBy !== value) continue;
			colour.createEl('option', { value, text: value === 'theme' ? t('relations.themeColour') : t(`explorer.by.${value}`) });
		}
		colour.value = this.state.colourBy;
		colour.addEventListener('change', () => { if (isColour(colour.value)) void this.updateState({ colourBy: colour.value }); });

		const sizeLabel = bar.createEl('label', { cls: 'semantic-atlas-depth' });
		sizeLabel.appendText(t('explorer.sizeBy'));
		const size = sizeLabel.createEl('select');
		for (const value of SIZE_BY) size.createEl('option', { value, text: t(`explorer.size.${value}`) });
		size.value = this.state.sizeBy;
		size.addEventListener('change', () => { if (isSize(size.value)) void this.updateState({ sizeBy: size.value }); });

		const scaleLabel = bar.createEl('label', { cls: 'semantic-atlas-depth' });
		scaleLabel.appendText(t('relations.nodeSize'));
		const { min, max, step } = NODE_SCALE_LIMITS;
		const scale = scaleLabel.createEl('input', { type: 'range', attr: { min: String(min), max: String(max), step: String(step), 'aria-valuetext': `×${this.state.nodeScale}` } });
		scale.value = String(this.state.nodeScale);
		const scaleValue = scaleLabel.createSpan({ text: `×${this.state.nodeScale}` });
		// Live while dragging (a redraw only), kept in the view state when released.
		scale.addEventListener('input', () => {
			const value = readNodeScale(Number(scale.value));
			scaleValue.setText(`×${value}`);
			scale.setAttribute('aria-valuetext', `×${value}`);
			this.graph?.setNodeScale(value);
		});
		scale.addEventListener('change', () => void this.updateState({ nodeScale: readNodeScale(Number(scale.value)) }));

		const layers = bar.createDiv({ cls: 'semantic-atlas-explorer-edges', attr: { role: 'group', 'aria-label': t('explorer.edges') } });
		for (const layer of LINK_LAYERS) {
			const label = layers.createEl('label', { cls: 'semantic-atlas-toggle' });
			const input = label.createEl('input', { type: 'checkbox' });
			input.checked = this.state.layers.includes(layer);
			label.appendText(t(`explorer.edge.${layer}`));
			input.addEventListener('change', () => {
				const selected = LINK_LAYERS.filter((kind) => kind === layer ? input.checked : this.state.layers.includes(kind));
				void this.updateState({ layers: selected });
			});
		}

		for (const [key, countKey, options] of [
			['semanticNeighbours', 'neighbourCount', NEIGHBOUR_COUNTS],
			['suggestedLinks', 'suggestionCount', SUGGESTION_COUNTS],
		] as const) {
			const label = layers.createEl('label', { cls: 'semantic-atlas-toggle' });
			const input = label.createEl('input', { type: 'checkbox' });
			input.checked = this.state[key];
			label.appendText(t(`relations.${key}`));
			input.addEventListener('change', () => void this.updateState({ [key]: input.checked }));
			const countLabel = layers.createEl('label', { cls: 'semantic-atlas-depth' });
			countLabel.appendText(t(`relations.${countKey}`));
			const count = countLabel.createEl('select');
			for (const value of options) count.createEl('option', { text: String(value), value: String(value) });
			count.value = String(this.state[countKey]);
			count.disabled = !this.state[key];
			count.addEventListener('change', () => void this.updateState({ [countKey]: Number(count.value) }));
		}
		if (this.state.suggestedLinks) {
			const review = layers.createEl('button', { text: t('relations.reviewSuggestions') });
			review.addEventListener('click', () => void this.plugin.openExplorer(null, true));
		}

		const groups = bar.createEl('details', { cls: 'semantic-atlas-relations-groups' });
		groups.open = this.groupsOpen;
		groups.createEl('summary', { text: t('relations.customGroups') });
		groups.addEventListener('toggle', () => { this.groupsOpen = groups.open; });
		groups.createEl('p', { cls: 'semantic-atlas-message', text: t('relations.customGroupsHint') });
		this.state.customGroups.forEach((group, index) => {
			const row = groups.createDiv({ cls: 'semantic-atlas-relations-group' });
			const query = row.createEl('input', { type: 'search', attr: { placeholder: t('relations.groupQuery'), 'aria-label': t('relations.groupQuery') } });
			query.value = group.query;
			query.addEventListener('change', () => {
				const customGroups = this.state.customGroups.map((item, i) => i === index ? { ...item, query: query.value } : item);
				remove.setAttribute('aria-label', t('relations.removeGroupNamed', { query: query.value || String(index + 1) }));
				this.updateGroupValues(customGroups);
			});
			const colour = row.createEl('input', { type: 'color', attr: { 'aria-label': t('relations.groupColour') } });
			colour.value = group.colour;
			colour.addEventListener('change', () => {
				const customGroups = this.state.customGroups.map((item, i) => i === index ? { ...item, colour: colour.value } : item);
				this.updateGroupValues(customGroups);
			});
			const remove = row.createEl('button', { text: t('relations.removeGroup'), attr: { 'aria-label': t('relations.removeGroupNamed', { query: group.query || String(index + 1) }) } });
			remove.addEventListener('click', () => void this.updateState({ customGroups: this.state.customGroups.filter((_, i) => i !== index) }));
		});
		const addGroup = groups.createEl('button', { text: t('relations.addGroup') });
		addGroup.addEventListener('click', () => void this.updateState({ customGroups: [...this.state.customGroups, { query: '', colour: '#7c3aed' }] }));

		const details = bar.createEl('details', { cls: 'semantic-atlas-relations-forces' });
		details.open = this.forcesOpen;
		details.createEl('summary', { text: t('explorer.panel.forces') });
		details.addEventListener('toggle', () => { this.forcesOpen = details.open; });
		const controls = details.createDiv({ cls: 'semantic-atlas-relations-force-controls' });
		for (const [key, min, max, step] of RELATIONS_FORCE_LIMITS) {
			const label = controls.createEl('label');
			label.appendText(t(`forces.${key}`));
			const slider = label.createEl('input', { type: 'range', attr: { min: String(min), max: String(max), step: String(step) } });
			slider.value = String(this.state.forces[key]);
			const value = label.createSpan({ text: slider.value });
			slider.addEventListener('input', () => value.setText(slider.value));
			slider.addEventListener('change', () => {
				void this.updateState({ forces: readRelationsForces({ ...this.state.forces, [key]: Number(slider.value) }) });
			});
		}
		const reset = controls.createEl('button', { text: t('forces.reset') });
		reset.addEventListener('click', () => void this.updateState({ forces: { ...DEFAULT_RELATIONS_FORCES } }));
		details.createEl('p', { cls: 'semantic-atlas-message', text: t('relations.forcesHint') });
	}

	private updateGroupValues(customGroups: RelationsGroup[]): void {
		this.state = { ...this.state, customGroups };
		this.app.workspace.requestSaveLayout();
		void this.updateStyles();
	}

	private async updateState(change: Partial<RelationsViewState>): Promise<void> {
		const remount = (change.showUnresolved !== undefined && change.showUnresolved !== this.state.showUnresolved)
			|| (change.showAttachments !== undefined && change.showAttachments !== this.state.showAttachments)
			|| change.layers !== undefined || change.forces !== undefined;
		this.state = { ...this.state, ...change };
		if (change.local !== undefined && this.listOptions) this.listOptions.open = !change.local;
		this.renderToolbar();
		// Persist the state in the workspace layout.
		this.app.workspace.requestSaveLayout();
		if (remount) await this.mountGraph();
		else if (change.colourBy !== undefined || change.sizeBy !== undefined || change.customGroups !== undefined) void this.updateStyles();
		else if (change.nodeScale !== undefined) this.graph?.setNodeScale(this.state.nodeScale);
		else if (change.local !== undefined || change.depth !== undefined || change.hideOrphans !== undefined) this.refresh();
		else {
			this.updateOverlays();
			this.updateMessage();
		}
		// The tab title depends on the mode.
		(this.leaf as WorkspaceLeaf & { updateHeader?: () => void }).updateHeader?.();
	}

	private async mountGraph(): Promise<void> {
		const host = this.host;
		if (!host) return;
		const ticket = ++this.mountTicket;
		try {
			const atlas = await this.plugin.atlas();
			if (ticket !== this.mountTicket || this.host !== host) return;
			const previous = this.graph?.getViewState();
			this.pinchCleanup?.();
			this.pinchCleanup = null;
			this.graph?.dispose();
			const t = this.plugin.t;
			this.graph = new RelationsView(host, atlas, {
				labels: {
					list: t(this.state.showAttachments ? 'relations.fileList' : 'relations.list'),
					note: t(this.state.showAttachments ? 'relations.file' : 'relations.note'),
					outgoing: t('relations.outgoing'),
					incoming: t('relations.incoming'),
					canvas: t(this.state.showAttachments ? 'relations.fileCanvas' : 'relations.canvas'),
					summary: (notes, links, unresolved) => t(this.state.showAttachments ? 'relations.fileSummary' : 'relations.summary', { notes, links, unresolved }),
					selected: (label) => t('relations.selected', { label }),
					unresolvedNote: t('relations.unresolvedNote'),
					group: t('relations.group'),
					semantic: t('relations.semanticNeighbours'),
					suggested: t('relations.suggestedLinks'),
					colour: t('relations.colourValue'),
					size: t('relations.sizeValue'),
				},
				onOpen: (id, info) => void this.openNote(id, info),
				showUnresolved: this.state.showUnresolved,
				layers: this.state.layers,
				params: {
					center: this.state.forces.centre,
					charge: -this.state.forces.repulsion,
					linkStrength: this.state.forces.links,
					linkDistance: this.state.forces.linkDistance,
				},
			});
			this.graph.setNodeScale(this.state.nodeScale);
			this.listOptions = wrapRelationsList(host, t(this.state.showAttachments ? 'relations.fileList' : 'relations.list'), this.listOpen ?? !this.state.local, () => {
				if (this.listOptions) this.listOpen = this.listOptions.open;
				this.graph?.notifyResize();
			});
			const canvas = host.querySelector<HTMLCanvasElement>('.sa-relations-canvas');
			if (!canvas) throw new Error('Link graph canvas not found');
			this.pinchCleanup = installRelationsPinch(canvas, this.graph);
			this.refresh(false);
			if (previous) this.graph.setViewState({ ...previous, focus: this.state.local ? this.lastNote : null, depth: this.state.depth }, { animate: false });
			this.applyPendingSelection();
		} catch (error) {
			if (ticket !== this.mountTicket) return;
			this.plugin.log.error('relations view', error);
			this.message?.setText(this.plugin.t('relations.error', { message: error instanceof Error ? error.message : String(error) }));
		}
	}

	private scheduleRefresh(): void {
		if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer);
		this.refreshTimer = window.setTimeout(() => {
			this.refreshTimer = null;
			this.refresh();
		}, REFRESH_DELAY_MS);
	}

	private refresh(selectPending = true): void {
		if (!this.graph) return;
		const started = performance.now();
		const previous = this.graph.getViewState();
		let data = filterRelations(collectRelations(readNotes(this.app), linkResolver(this.app), this.state.showAttachments ? readAttachments(this.app) : []), {
			query: this.state.query,
			hideOrphans: this.state.hideOrphans,
			showUnresolved: this.state.showUnresolved,
			layers: this.state.layers,
		});
		this.focusFiltered = this.state.local && this.lastNote !== null && !data.nodes.some((node) => node.id === this.lastNote);
		if (this.focusFiltered) data = { ...data, nodes: [], edges: [] };
		this.data = data;
		const analysis = this.plugin.analysis.result();
		const clusters = analysis && !analysis.skipped ? analysis.clusters : null;
		this.groupsKey = this.semanticGroupsKey();
		this.graph.setData({ ...(clusters ? withSemanticGroups(data, clusters) : data), overlays: this.overlays() });
		this.applyFocus();
		const current = this.graph.getViewState();
		if (!this.focusFiltered && previous.selected !== null && previous.focus === current.focus && previous.selected !== current.selected) {
			this.graph.setViewState({ ...current, selected: previous.selected }, { animate: false });
		}
		if (selectPending) this.applyPendingSelection();
		void this.updateStyles();
		this.plugin.log.debug(`relations: ${data.nodes.length} notes, ${data.edges.length} edges in ${Math.round(performance.now() - started)} ms`);
	}

	private applyFocus(): void {
		if (!this.graph) return;
		const note = this.state.local ? this.lastNote : null;
		this.updateMessage();
		this.graph.setFocus(note, this.state.depth);
	}

	private updateMessage(): void {
		const messages = [
			this.state.local && !this.lastNote ? this.plugin.t('relations.noActiveNote') : '',
			this.focusFiltered ? this.plugin.t('relations.focusFiltered') : '',
			(this.state.colourBy !== 'theme' || (this.state.sizeBy !== 'degree' && this.state.sizeBy !== 'fixed') || this.state.semanticNeighbours || this.state.suggestedLinks) && !this.semanticGroups() ? this.plugin.t('relations.noClusters') : '',
			this.state.colourBy === 'relevance' && this.plugin.settings.analysis.axes.length === 0 ? this.plugin.t('relations.noAxes') : '',
			this.styleError,
		].filter(Boolean);
		this.message?.setText(messages.join(' '));
	}

	private overlays(): ReturnType<typeof relationOverlays> {
		const result = this.plugin.analysis.result();
		if (!this.data || !result || result.skipped) return [];
		return relationOverlays(
			this.data, result,
			this.state.semanticNeighbours ? this.state.neighbourCount : 0,
			this.state.suggestedLinks ? this.state.suggestionCount : 0,
		);
	}

	private updateOverlays(): void {
		this.graph?.setOverlays(this.overlays());
	}

	private async updateStyles(): Promise<void> {
		const graph = this.graph;
		const data = this.data;
		const ticket = ++this.styleTicket;
		if (!graph || !data) return;
		const result = this.plugin.analysis.result();
		const usable = result && !result.skipped ? result : null;
		const empty: VariableContext['result'] = { clusters: [], notes: new Map(), knn: { k: 0, neighbours: new Uint32Array(0), similarities: new Float32Array(0) } };
		const ctx: VariableContext = { result: usable ?? empty, facts: usable ? this.plugin.analysis.facts() : new Map(), now: Date.now() };
		const ids = data.nodes.map((node) => node.id);
		const apply = (): void => {
			const encoded = relationsEncoding(ids, this.state.colourBy, this.state.sizeBy, ctx, this.plugin.t);
			const counts = applyRelationsGroups(data.nodes, encoded.styles, this.state.customGroups, (query) => this.plugin.t('relations.customGroupValue', { query }), data.tagsByNode);
			graph.setNodeStyles(encoded.styles);
			this.renderLegend(encoded.legend, counts);
		};
		this.styleError = '';
		this.updateMessage();
		apply();
		if (this.state.colourBy !== 'relevance' || !usable || this.plugin.settings.analysis.axes.length === 0) return;
		try {
			const relevance = await this.plugin.analysis.relevance();
			if (ticket !== this.styleTicket || graph !== this.graph || data !== this.data) return;
			ctx.relevance = relevance;
			apply();
		} catch (error) {
			if (ticket !== this.styleTicket || graph !== this.graph || data !== this.data) return;
			const message = error instanceof Error ? error.message : String(error);
			this.plugin.log.error('relations relevance', error);
			this.styleError = this.plugin.t('relations.relevanceError', { message });
			this.updateMessage();
		}
	}

	private renderLegend(legend: ExplorerLegend | null, groupCounts: readonly number[]): void {
		const el = this.legend;
		if (!el) return;
		el.empty();
		const entry = (colour: string, label: string): void => {
			const item = el.createSpan();
			const swatch = item.createSpan({ cls: 'semantic-atlas-swatch', attr: { 'aria-hidden': 'true' } });
			swatch.setCssProps({ '--sa-swatch': colour });
			item.appendText(label);
		};
		if (legend && groupCounts.some((count) => count > 0)) el.createSpan({ text: this.plugin.t('relations.baseLegend') });
		if (legend?.type === 'categories') {
			for (const item of legend.entries) entry(item.colour, `${item.label} (${item.count})`);
		} else if (legend) {
			el.createSpan({ text: legend.minLabel });
			const scale = el.createSpan({ cls: 'semantic-atlas-relations-scale', attr: { 'aria-hidden': 'true' } });
			for (const colour of legend.colours) scale.createSpan().setCssProps({ '--sa-swatch': colour });
			el.createSpan({ text: legend.maxLabel });
			if (legend.missing) entry(legend.missing.colour, legend.missing.label);
		}
		groupCounts.forEach((count, i) => {
			const group = this.state.customGroups[i];
			if (count > 0 && group) entry(group.colour, `${this.plugin.t('relations.customGroupValue', { query: group.query.trim() })} (${count})`);
		});
	}

	private semanticGroups(): ClusterInfo[] | null {
		const result = this.plugin.analysis.result();
		return result && !result.skipped ? result.clusters : null;
	}

	private semanticGroupsKey(): string {
		return JSON.stringify(this.semanticGroups()?.map(({ id, name, members }) => [id, name, members]) ?? null);
	}

	private async openNote(id: string, info?: OpenInfo): Promise<void> {
		// From a tab in the main area, open notes in a new tab; from a sidebar, in the main area.
		const inMainArea = this.leaf.getRoot() === this.app.workspace.rootSplit;
		if (info?.unresolved) {
			// Same behaviour as clicking an unresolved link: Obsidian creates the note.
			await this.app.workspace.openLinkText(id, this.lastNote ?? '', inMainArea ? 'tab' : false);
			return;
		}
		const file = this.app.vault.getFileByPath(id);
		if (file instanceof TFile && this.state.local && this.plugin.isNoteOpen(id)) {
			await this.plugin.openRelations({ local: false }, 'tab', id);
		} else if (file instanceof TFile) await this.app.workspace.getLeaf(inMainArea ? 'tab' : false).openFile(file);
	}
}
