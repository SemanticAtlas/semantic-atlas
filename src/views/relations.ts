import { ItemView, TFile, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import { RelationsView, type ClusterInfo, type LinkLayer, type OpenInfo } from '@semanticatlas/core';
import { collectRelations, relationOverlays, withSemanticGroups, type CollectedRelations } from '../adapter/collect';
import { linkResolver, readNotes } from '../adapter/vault';
import type SemanticAtlasPlugin from '../main';
import { DEFAULT_RELATIONS_FORCES, RELATIONS_FORCE_LIMITS, readRelationsForces, type RelationsForces } from './relations-settings';

export const VIEW_TYPE_RELATIONS = 'semantic-atlas-relations';

export interface RelationsViewState extends Record<string, unknown> {
	local: boolean;
	depth: number;
	showUnresolved: boolean;
	colourByCluster: boolean;
	layers: LinkLayer[];
	forces: RelationsForces;
	semanticNeighbours: boolean;
	suggestedLinks: boolean;
	neighbourCount: number;
	suggestionCount: number;
}

const LINK_LAYERS: readonly LinkLayer[] = ['link', 'embed', 'property'];
const NEIGHBOUR_COUNTS = [1, 3, 5, 10, 15] as const;
const SUGGESTION_COUNTS = [10, 25, 50, 100, 200] as const;
const DEFAULT_STATE: RelationsViewState = {
	local: false, depth: 1, showUnresolved: false, colourByCluster: true,
	layers: [...LINK_LAYERS], forces: { ...DEFAULT_RELATIONS_FORCES },
	semanticNeighbours: false, suggestedLinks: false, neighbourCount: 3, suggestionCount: 50,
};
const REFRESH_DELAY_MS = 1000;

const isState = (value: unknown): value is Partial<RelationsViewState> => typeof value === 'object' && value !== null;

/** Graph of the explicit links between notes, global or around the active note. */
export class RelationsLeafView extends ItemView {
	private state: RelationsViewState = { ...DEFAULT_STATE, layers: [...DEFAULT_STATE.layers], forces: { ...DEFAULT_STATE.forces } };
	private graph: RelationsView | null = null;
	private host: HTMLElement | null = null;
	private toolbar: HTMLElement | null = null;
	private message: HTMLElement | null = null;
	private refreshTimer: number | null = null;
	private lastNote: string | null = null;
	private groupsKey = '';
	private data: CollectedRelations | null = null;
	private mountTicket = 0;
	private forcesOpen = false;

	constructor(
		leaf: WorkspaceLeaf,
		private readonly plugin: SemanticAtlasPlugin,
	) {
		super(leaf);
	}

	getViewType(): string {
		return VIEW_TYPE_RELATIONS;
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
		if (isState(state)) {
			this.state = {
				local: typeof state.local === 'boolean' ? state.local : this.state.local,
				depth: typeof state.depth === 'number' ? Math.min(3, Math.max(1, Math.round(state.depth))) : this.state.depth,
				showUnresolved: typeof state.showUnresolved === 'boolean' ? state.showUnresolved : this.state.showUnresolved,
				colourByCluster: typeof state.colourByCluster === 'boolean' ? state.colourByCluster : this.state.colourByCluster,
				layers: Array.isArray(state.layers) ? LINK_LAYERS.filter((layer) => state.layers?.includes(layer)) : this.state.layers,
				forces: state.forces === undefined ? this.state.forces : readRelationsForces(state.forces),
				semanticNeighbours: typeof state.semanticNeighbours === 'boolean' ? state.semanticNeighbours : this.state.semanticNeighbours,
				suggestedLinks: typeof state.suggestedLinks === 'boolean' ? state.suggestedLinks : this.state.suggestedLinks,
				neighbourCount: typeof state.neighbourCount === 'number' && (NEIGHBOUR_COUNTS as readonly number[]).includes(state.neighbourCount) ? state.neighbourCount : this.state.neighbourCount,
				suggestionCount: typeof state.suggestionCount === 'number' && (SUGGESTION_COUNTS as readonly number[]).includes(state.suggestionCount) ? state.suggestionCount : this.state.suggestionCount,
			};
		}
		await super.setState(state, result);
		this.renderToolbar();
		await this.mountGraph();
	}

	override async onOpen(): Promise<void> {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass('semantic-atlas-relations');
		this.toolbar = contentEl.createDiv({ cls: 'semantic-atlas-toolbar' });
		this.message = contentEl.createEl('p', { cls: 'semantic-atlas-message', text: this.plugin.t('relations.loading') });
		this.host = contentEl.createDiv({ cls: 'semantic-atlas-relations-host' });
		this.lastNote = this.app.workspace.getActiveFile()?.path ?? null;
		this.renderToolbar();

		this.registerEvent(this.app.metadataCache.on('resolved', () => this.scheduleRefresh()));
		this.registerEvent(
			this.app.workspace.on('file-open', (file) => {
				if (!file) return;
				this.lastNote = file.path;
				if (this.state.local) this.applyFocus();
			}),
		);
		this.registerEvent(this.app.workspace.on('css-change', () => this.graph?.refreshTheme()));
		this.register(this.plugin.analysis.onChange(() => {
			if (this.state.colourByCluster && this.semanticGroupsKey() !== this.groupsKey) this.refresh();
			else {
				this.updateOverlays();
				this.updateMessage();
			}
		}));
		await this.mountGraph();
	}

	override async onClose(): Promise<void> {
		this.mountTicket++;
		if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer);
		this.refreshTimer = null;
		this.graph?.dispose();
		this.graph = null;
		this.host = null;
		this.data = null;
	}

	private renderToolbar(): void {
		const bar = this.toolbar;
		if (!bar) return;
		const t = this.plugin.t;
		bar.empty();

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

		const clustersLabel = bar.createEl('label', { cls: 'semantic-atlas-toggle' });
		const clusters = clustersLabel.createEl('input', { type: 'checkbox' });
		clusters.checked = this.state.colourByCluster;
		clustersLabel.appendText(t('relations.colourByCluster'));
		clusters.addEventListener('change', () => void this.updateState({ colourByCluster: clusters.checked }));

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

	private async updateState(change: Partial<RelationsViewState>): Promise<void> {
		const remount = (change.showUnresolved !== undefined && change.showUnresolved !== this.state.showUnresolved)
			|| change.layers !== undefined || change.forces !== undefined;
		this.state = { ...this.state, ...change };
		this.renderToolbar();
		// Persist the state in the workspace layout.
		this.app.workspace.requestSaveLayout();
		if (remount) await this.mountGraph();
		else if (change.colourByCluster !== undefined) this.refresh();
		else if (change.local !== undefined || change.depth !== undefined) this.applyFocus();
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
			this.graph?.dispose();
			const t = this.plugin.t;
			this.graph = new RelationsView(host, atlas, {
				labels: {
					list: t('relations.list'),
					note: t('relations.note'),
					outgoing: t('relations.outgoing'),
					incoming: t('relations.incoming'),
					canvas: t('relations.canvas'),
					summary: (notes, links, unresolved) => t('relations.summary', { notes, links, unresolved }),
					selected: (label) => t('relations.selected', { label }),
					unresolvedNote: t('relations.unresolvedNote'),
					group: t('relations.group'),
					semantic: t('relations.semanticNeighbours'),
					suggested: t('relations.suggestedLinks'),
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
			this.refresh();
			if (previous) this.graph.setViewState({ ...previous, focus: this.state.local ? this.lastNote : null, depth: this.state.depth }, { animate: false });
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

	private refresh(): void {
		if (!this.graph) return;
		const started = performance.now();
		const data = collectRelations(readNotes(this.app), linkResolver(this.app));
		this.data = data;
		const analysis = this.plugin.analysis.result();
		const clusters = this.state.colourByCluster && analysis && !analysis.skipped ? analysis.clusters : null;
		this.groupsKey = this.semanticGroupsKey();
		this.graph.setData({ ...(clusters ? withSemanticGroups(data, clusters) : data), overlays: this.overlays() });
		this.applyFocus();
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
			(this.state.colourByCluster || this.state.semanticNeighbours || this.state.suggestedLinks) && !this.semanticGroups() ? this.plugin.t('relations.noClusters') : '',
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
		const leaf = this.app.workspace.getLeaf(inMainArea ? 'tab' : false);
		if (info?.unresolved) {
			// Same behaviour as clicking an unresolved link: Obsidian creates the note.
			await this.app.workspace.openLinkText(id, this.lastNote ?? '', inMainArea ? 'tab' : false);
			return;
		}
		const file = this.app.vault.getFileByPath(id);
		if (file instanceof TFile) await leaf.openFile(file);
	}
}
