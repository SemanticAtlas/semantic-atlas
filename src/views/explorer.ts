/**
 * The explorer: every analysed note placed by meaning, coloured and sized by a chosen variable,
 * with the explicit links, suggested links (with their reasons and the three actions), a drift
 * through the closest notes, and the card of the selected note. Display choices are saved with
 * the view. Notes and exports are written only after an explicit action.
 */
import { Component, ItemView, Menu, Notice, Platform, TFile, normalizePath, setIcon, type App, type ViewStateResult, type WorkspaceLeaf } from 'obsidian';
import {
	ExplorerView,
	PhysicsClient,
	SpaceView,
	physicsEdges,
	similarityAtCentile,
	colourOf,
	cleanMarkdown,
	sizes,
	type AnalysisResult,
	type ExplorerEdge,
	type ExplorerEdgeKind,
	type ExplorerOptions,
	type SpaceOptions,
	type ProjectionMethod,
	type ProjectionResult,
} from '@semanticatlas/core';
import engineWasm from '@semanticatlas/engine/engine.wasm';
import physicsWorkerCode from 'virtual:physics-worker';
import type SemanticAtlasPlugin from '../main';
import { installGraphKeyboard } from './graph-keyboard';
import { zoomExplorer } from './explorer-navigation';
import { SPACE_WIDGETS, SpaceNavigation, readSpaceWidget, type SpaceWidget } from './space-navigation';
import { IndexProgress } from './index-progress';
import { performanceDefaults } from '../settings/performance';
import { DEFAULT_SPACE_DISPLAY, readSpaceDisplay, type SpaceDisplay } from './space-display';
import type { MessageKey } from '../i18n';
import { collectRelations } from '../adapter/collect';
import { linkResolver, readNotes } from '../adapter/vault';
import { SUBMAP_KINDS, SUBMAP_MAX, SUBMAP_MIN, subsetFor, type SubmapKind } from '../explorer/submap';
import { encodeColours } from '../explorer/encoding';
import { selectionCanvas, selectionOutline } from '../explorer/export';
import { CATEGORY_BY, NUMBER_BY, SIZE_BY, sizeValues, type ColourBy, type SizeBy, type VariableContext } from '../explorer/variables';
import { nextDriftStep } from '../explorer/drift';
import { EdgeInteraction } from '../explorer/edge-interaction';
import { SuggestedLinkModal } from './suggested-link-modal';
import { renderSuggestionsPanel } from './suggestions-panel';
import { landscapeGroups, titleMatches } from '../analysis/landscape-groups';
import { filterSpace } from '../explorer/space-filter';
import { FocusLinks } from '../explorer/focus-links';
import { focusZoom } from '../explorer/focus-zoom';
import { FocusOverlay, type FocusOverlayFrame } from './focus-overlay';
import type { FocusPositions } from '../explorer/focus-positions';

export const VIEW_TYPE_EXPLORER = 'semantic-atlas-explorer';

const EDGE_KINDS: ExplorerEdgeKind[] = ['link', 'embed', 'property', 'suggested'];
const PANELS = ['note', 'suggestions', 'collection', 'forces'] as const;
type Panel = (typeof PANELS)[number];

type Layout = 'landscape' | 'physics' | ProjectionMethod;
const LAYOUTS: readonly Layout[] = ['tsne', 'umap', 'pacmap', 'physics', 'landscape'];
const PROJECTIONS: readonly ProjectionMethod[] = ['tsne', 'umap', 'pacmap'];

/** Settings of the free physics, saved with the view. */
interface PhysicsState {
	/** Projection the notes start from and are anchored to. */
	anchorTo: ProjectionMethod;
	centre: number;
	repulsion: number;
	/** Stiffness of explicit links (0: not simulated). */
	links: number;
	/** Stiffness of semantic edges (0: not simulated). */
	semantic: number;
	/** Semantic edges above this centile of the neighbours' similarities. */
	semanticCentile: number;
	linkDistance: number;
	cohesion: number;
	anchor: number;
	damping: number;
	collide: number;
	halo: boolean;
}

const DEFAULT_PHYSICS: PhysicsState = {
	anchorTo: 'tsne',
	centre: 0.05,
	repulsion: 30,
	links: 1,
	semantic: 0.5,
	semanticCentile: 50,
	linkDistance: 30,
	cohesion: 0.3,
	anchor: 0.2,
	damping: 0.4,
	collide: 3,
	// Phones and tablets: no halo by default (drawing cost).
	halo: !Platform.isMobile,
};

/** Sliders of the forces panel: key, minimum, maximum, step. */
const SLIDERS: readonly [keyof PhysicsState, number, number, number][] = [
	['centre', 0, 0.3, 0.01],
	['repulsion', 0, 200, 5],
	['links', 0, 2, 0.1],
	['semantic', 0, 2, 0.1],
	['semanticCentile', 0, 100, 5],
	['linkDistance', 5, 120, 5],
	['cohesion', 0, 1, 0.05],
	['anchor', 0, 1, 0.05],
	['damping', 0.1, 0.9, 0.05],
	['collide', 0, 12, 1],
];
/** Settings that change the simulated edges: the simulation restarts from where it is. */
const EDGE_SETTINGS: readonly (keyof PhysicsState)[] = ['links', 'semantic', 'semanticCentile'];

type Mode = '2d' | '3d';
type HoverCallback = { onHover: (id: string | null) => void };
type SpaceEnvironment = { grid: boolean; stars: boolean };
/** Positions of the notes; `z` in 3D. */
interface Pos {
	x: Float32Array;
	y: Float32Array;
	z?: Float32Array;
}

interface ExplorerState extends Record<string, unknown> {
	/** Map (2D) or space (3D). */
	mode: Mode;
	layout: Layout;
	colourBy: ColourBy;
	sizeBy: SizeBy;
	edges: ExplorerEdgeKind[];
	/** Seconds between two steps of the drift (0.1 to 10). */
	delay: number;
	driftStyle: 'close' | 'adventurous';
	panel: Panel;
	/** Suggestions about the selected note only. */
	aroundSelection: boolean;
	filter: string;
	weakLinks: boolean;
	physics: PhysicsState;
	spaceEnvironment: SpaceEnvironment;
	spaceDisplay: SpaceDisplay;
	spaceWidget: SpaceWidget;
}

const DEFAULT_STATE: ExplorerState = { mode: '2d', layout: 'tsne', colourBy: 'cluster', sizeBy: 'pagerank', edges: ['link', 'embed', 'property'], delay: 1.5, driftStyle: 'close', panel: 'note', aroundSelection: false, filter: '', weakLinks: true, physics: { ...DEFAULT_PHYSICS }, spaceEnvironment: { grid: true, stars: true }, spaceDisplay: { ...DEFAULT_SPACE_DISPLAY }, spaceWidget: 'cube' };
const COLOUR_BY: readonly ColourBy[] = [...CATEGORY_BY, ...NUMBER_BY];

export class ExplorerController extends Component {
	private readonly app: App;
	private readonly containerEl: HTMLElement;
	private state: ExplorerState = { ...DEFAULT_STATE, edges: [...DEFAULT_STATE.edges], physics: { ...DEFAULT_STATE.physics }, spaceEnvironment: { ...DEFAULT_STATE.spaceEnvironment }, spaceDisplay: { ...DEFAULT_STATE.spaceDisplay } };
	private explorer: ExplorerView | null = null;
	private toolbar: HTMLElement | null = null;
	private message: HTMLElement | null = null;
	private side: HTMLElement | null = null;
	/** The analysis of the whole vault. */
	private main: AnalysisResult | null = null;
	/** Sub-maps opened from it, the last one shown. */
	private levels: { label: string; result: AnalysisResult }[] = [];
	private crumbs: HTMLElement | null = null;
	private ids: string[] = [];
	private edgeInteraction: EdgeInteraction | null = null;
	private focusLinks: FocusLinks | null = null;
	private focusPositions: FocusPositions | null = null;
	private focus2d: FocusOverlay | null = null;
	private focus3d: FocusOverlay | null = null;
	private focusVisible: ReadonlySet<string> = new Set();
	private spaceVisible: ReadonlySet<string> = new Set();
	private focusVisibleAt = 0;
	private selected: string | null = null;
	private readonly collection = new Set<string>();
	private exporting = false;
	private pendingFocus: string | null = null;
	private drift: { timer: number | null; path: { id: string; similarity: number }[] } = { timer: null, path: [] };
	private ticket = 0;
	private readyTicket = -1;
	/** Projections computed, by level and method, with the ids they were computed for. */
	private projections = new Map<string, { ids: string[]; result: AnalysisResult; projection: ProjectionResult }>();
	private quality: HTMLElement | null = null;
	private explorerOptions: (Partial<ExplorerOptions> & HoverCallback) | null = null;
	private mapHost: HTMLElement | null = null;
	private mainEl: HTMLElement | null = null;
	private navigationEl: HTMLElement | null = null;
	private expandedEl: HTMLElement | null = null;
	private expanded = false;
	private hoverPreview: HTMLElement | null = null;
	private hoverTicket = 0;
	private spaceHost: HTMLElement | null = null;
	private space: SpaceView | null = null;
	private spaceNavigation: SpaceNavigation | null = null;
	private physics: PhysicsClient | null = null;
	private physicsReady: Promise<PhysicsClient> | null = null;
	private physicsUrl: string | null = null;
	/** What the running simulation was started for, and its last positions. */
	private physicsFor: { result: AnalysisResult; ids: string[] } | null = null;
	private physicsPos: Pos | null = null;
	private physicsAnchors: Pos | null = null;
	private fitOnFrame = false;
	/** Fit the camera after the next map update (a new level). */
	private fitNext = false;

	constructor(
		private readonly leaf: WorkspaceLeaf,
		private readonly plugin: SemanticAtlasPlugin,
		private readonly contentEl: HTMLElement,
		private readonly onFilterChange?: (filter: string) => void,
		private readonly onColourChange?: (colour: ColourBy) => void,
	) {
		super();
		this.app = plugin.app;
		this.containerEl = contentEl;
		this.state.spaceDisplay.shadows = performanceDefaults(plugin.settings.index.performance, plugin.settings.index.threads, {
			mobile: Platform.isMobile, cores: navigator.hardwareConcurrency, sharedMemory: typeof SharedArrayBuffer !== 'undefined',
		}).shadows;
	}

	getState(): Record<string, unknown> {
		return { ...this.state };
	}

	setState(state: unknown): void {
		if (typeof state === 'object' && state !== null) {
			const s = state as Partial<ExplorerState> & { focus?: unknown };
			if (LAYOUTS.includes(s.layout as Layout)) this.state.layout = s.layout as Layout;
			if (s.mode === '2d' || s.mode === '3d') this.state.mode = s.mode;
			if (COLOUR_BY.includes(s.colourBy as ColourBy)) this.state.colourBy = s.colourBy as ColourBy;
			if (SIZE_BY.includes(s.sizeBy as SizeBy)) this.state.sizeBy = s.sizeBy as SizeBy;
			if (Array.isArray(s.edges)) this.state.edges = s.edges.filter((e): e is ExplorerEdgeKind => EDGE_KINDS.includes(e));
			if (typeof s.delay === 'number' && Number.isFinite(s.delay)) this.state.delay = Math.min(10, Math.max(0.1, s.delay));
			if (s.driftStyle === 'close' || s.driftStyle === 'adventurous') this.state.driftStyle = s.driftStyle;
			if (PANELS.includes(s.panel as Panel)) this.state.panel = s.panel as Panel;
			if (typeof s.aroundSelection === 'boolean') this.state.aroundSelection = s.aroundSelection;
			if (typeof s.filter === 'string') this.state.filter = s.filter;
			if (typeof s.weakLinks === 'boolean') this.state.weakLinks = s.weakLinks;
			if (typeof s.spaceEnvironment === 'object' && s.spaceEnvironment !== null) {
				if (typeof s.spaceEnvironment.grid === 'boolean') this.state.spaceEnvironment.grid = s.spaceEnvironment.grid;
				if (typeof s.spaceEnvironment.stars === 'boolean') this.state.spaceEnvironment.stars = s.spaceEnvironment.stars;
			}
			if (s.spaceDisplay !== undefined) this.state.spaceDisplay = readSpaceDisplay(s.spaceDisplay);
			if (s.spaceWidget !== undefined) this.state.spaceWidget = readSpaceWidget(s.spaceWidget);
			if (typeof s.physics === 'object' && s.physics !== null) {
				const p = { ...DEFAULT_PHYSICS };
				for (const [key, min, max] of SLIDERS) {
					const v = (s.physics as unknown as Record<string, unknown>)[key];
					if (typeof v === 'number' && Number.isFinite(v)) (p as unknown as Record<string, number>)[key] = Math.min(max, Math.max(min, v));
				}
				if (PROJECTIONS.includes(s.physics.anchorTo)) p.anchorTo = s.physics.anchorTo;
				if (typeof s.physics.halo === 'boolean') p.halo = s.physics.halo;
				this.state.physics = p;
			}
			if (typeof s.focus === 'string') this.pendingFocus = s.focus;
		}
		const enhanced: (SpaceView & { setEnvironment?: (environment: SpaceEnvironment) => void; setDisplay?: (display: SpaceDisplay) => void }) | null = this.space;
		enhanced?.setEnvironment?.(this.state.spaceEnvironment);
		enhanced?.setDisplay?.(this.state.spaceDisplay);
		this.spaceNavigation?.setEnvironment(this.state.spaceEnvironment);
		this.spaceNavigation?.setDisplay(this.state.spaceDisplay);
		this.update3dWidgetVisibility();
		this.render(true);
	}

	update3dWidgetVisibility(): void {
		const choice = this.state.spaceWidget;
		if (choice !== 'none') this.spaceNavigation?.setWidgetVariant(choice);
		this.spaceNavigation?.setWidgetVisible(this.plugin.settings.show3dWidget && choice !== 'none');
		this.renderToolbar(this.current() !== null);
	}

	/** Suspend animations when the containing tab is hidden. */
	pause(): void {
		if (this.expanded) this.setExpanded(false, false);
		this.stopDrift();
		this.physics?.freeze();
	}

	setFilter(filter: string): void {
		this.state.filter = filter;
		const input = this.toolbar?.querySelector<HTMLInputElement>('input[type="search"]');
		if (input) input.value = filter;
		this.explorer?.setFilter(filter);
		this.focusVisibleAt = 0;
		this.refreshFocus();
		if (this.state.mode === '3d') this.renderMap();
		this.onFilterChange?.(filter);
		this.save();
	}

	setColour(colour: ColourBy): void {
		this.state.colourBy = colour;
		this.onColourChange?.(colour);
		this.renderToolbar(this.current() !== null);
		this.renderMap();
		this.save();
	}

	/** Selects a note and centres the map on it (command "Open in the explorer"). */
	focusNote(id: string): void {
		this.pendingFocus = id;
		this.applyFocus();
	}

	/** Global views are distinct from semantic sub-maps opened around a note. */
	isGlobal(): boolean { return this.levels.length === 0; }
	selectedNote(): string | null { return this.selected; }

	/** Opens the shared suggestions panel, including its link decisions. */
	showSuggestions(): void {
		this.state.panel = 'suggestions';
		this.state.aroundSelection = false;
		this.save();
		this.render(false);
	}

	/** Creates an independent semantic sub-map around an open note. */
	openLocalResult(original: AnalysisResult, result: AnalysisResult, id: string): boolean {
		if (!this.mainEl || this.current() !== original) return false;
		this.selected = id;
		this.pendingFocus = id;
		this.levels.push({ label: this.t('explorer.localLabel', { note: this.label(id) }), result });
		this.renderLevel();
		return true;
	}

	async onOpen(): Promise<void> {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.addClass('semantic-atlas-explorer');
		this.toolbar = contentEl.createDiv({ cls: 'semantic-atlas-toolbar' });
		const progress = new IndexProgress(contentEl.createDiv(), this.plugin.t);
		progress.update(this.plugin.index.getState());
		this.register(this.plugin.index.onChange((state) => progress.update(state)));
		this.message = contentEl.createEl('p', { cls: 'semantic-atlas-message', attr: { 'aria-live': 'polite' } });
		this.quality = contentEl.createEl('p', { cls: 'semantic-atlas-message semantic-atlas-map-quality' });
		this.crumbs = contentEl.createEl('nav', { cls: 'semantic-atlas-crumbs', attr: { 'aria-label': this.plugin.t('explorer.submap.crumbs') } });
		this.crumbs.hide();
		const main = contentEl.createDiv({ cls: 'semantic-atlas-explorer-main' });
		this.mainEl = main;
		const host = main.createDiv({ cls: 'semantic-atlas-explorer-map' });
		this.navigationEl = host.createDiv({ cls: 'semantic-atlas-relations-navigation' });
		this.renderNavigation();
		this.hoverPreview = host.createDiv({ cls: 'semantic-atlas-explorer-hover', attr: { 'aria-hidden': 'true' } });
		this.hoverPreview.hide();
		this.mapHost = host.createDiv({ cls: 'semantic-atlas-explorer-mode' });
		this.spaceHost = host.createDiv({ cls: 'semantic-atlas-explorer-mode' });
		this.register(installGraphKeyboard(host, () => this.plugin.settings.graphKeys));
		this.spaceHost.hide();
		this.side = main.createDiv({ cls: 'semantic-atlas-explorer-side' });
		const t = this.plugin.t;
		this.explorerOptions = {
			neighbourHighlight: true,
			maxEdges: Platform.isMobile ? 800 : 3000,
			onAreaOpen: (index) => {
				const cluster = this.current()?.clusters[index];
				if (cluster) void this.openSubmapOf(cluster.members, cluster.name);
			},
			labels: {
				canvas: t('explorer.canvas'),
				legend: t('explorer.legend'),
				shown: (shown, total) => t('map.shown', { shown, total }),
				selected: (label) => t('map.selected', { label }),
			},
			onSelect: (id) => this.onSelect(id),
			onHover: (id) => void this.showHoverPreview(id),
			onViewChange: () => { this.focusVisibleAt = 0; this.invalidateFocus(100); },
			onOpen: (id) => {
				this.openNote(id);
			},
		};
		this.explorer = new ExplorerView(this.mapHost, this.explorerOptions);
		this.focus2d = new FocusOverlay(this.mapHost, () => this.focusFrame('2d'));
		this.focus3d = new FocusOverlay(this.spaceHost, () => this.focusFrame('3d'));

		this.edgeInteraction = new EdgeInteraction(this.mapHost, {
			view: this.explorer,
			maxEdges: Platform.isMobile ? 800 : 3000,
			enabled: () => this.state.mode === '2d',
			kinds: () => this.state.edges,
			selected: () => this.selected,
			open: (from, to) => {
				this.selected = this.explorer?.selectedId() ?? null;
				this.refreshFocus();
				this.renderSide();
				new SuggestedLinkModal(this.app, this.plugin, from, to).open();
			},
		});
		this.register(this.edgeInteraction.mount());
		this.registerDomEvent(contentEl.ownerDocument, 'keydown', (event) => {
			if (event.key === 'Escape' && this.expanded) {
				event.preventDefault();
				event.stopPropagation();
				this.setExpanded(false);
			}
		}, true);
		this.registerEvent(this.app.workspace.on('active-leaf-change', (leaf) => {
			if (this.expanded && leaf !== this.leaf) this.setExpanded(false, false);
		}));
		this.updateDragging();
		this.register(this.plugin.analysis.onChange(() => this.render(false)));
		// The simulation stops when the view is hidden.
		const doc = this.containerEl.doc;
		const hide = (): void => {
			if (!this.containerEl.isShown() || doc.hidden) this.physics?.freeze();
		};
		this.registerEvent(this.app.workspace.on('layout-change', hide));
		this.registerEvent(this.app.workspace.on('active-leaf-change', hide));
		this.registerDomEvent(doc, 'visibilitychange', hide);
		this.registerEvent(this.app.workspace.on('css-change', () => {
			this.explorer?.refreshTheme();
			this.space?.refreshTheme();
			this.spaceNavigation?.updateFor();
		}));
		this.registerEvent(this.app.vault.on('rename', (file, oldPath) => {
			const changed = [...this.collection].filter((id) => id === oldPath || id.startsWith(`${oldPath}/`));
			for (const id of changed) {
				this.collection.delete(id);
				this.collection.add(file.path + id.slice(oldPath.length));
			}
			if (changed.length) this.renderSide();
		}));
		this.registerEvent(this.app.vault.on('delete', (file) => {
			const changed = [...this.collection].filter((id) => id === file.path || id.startsWith(`${file.path}/`));
			for (const id of changed) this.collection.delete(id);
			if (changed.length) this.renderSide();
		}));
		this.render(true);
		await Promise.resolve();
	}

	onResize(): void {
		this.explorer?.notifyResize();
		this.space?.notifyResize();
		this.invalidateFocus(500);
	}

	async onClose(): Promise<void> {
		this.ticket++;
		this.hoverTicket++;
		if (this.expanded) this.setExpanded(false);
		this.stopDrift();
		this.spaceNavigation?.dispose();
		this.spaceNavigation = null;
		this.space?.dispose();
		this.space = null;
		this.physics?.terminate();
		this.physics = null;
		this.physicsReady = null;
		if (this.physicsUrl) URL.revokeObjectURL(this.physicsUrl);
		this.physicsUrl = null;
		this.focus2d?.dispose();
		this.focus3d?.dispose();
		this.focus2d = null;
		this.focus3d = null;
		this.explorer?.dispose();
		this.explorer = null;
		this.mainEl = null;
		this.navigationEl = null;
		this.hoverPreview = null;
		await Promise.resolve();
	}

	private async showHoverPreview(id: string | null): Promise<void> {
		const ticket = ++this.hoverTicket;
		const el = this.hoverPreview;
		if (!el) return;
		el.empty();
		if (!id) {
			el.hide();
			return;
		}
		const file = this.app.vault.getFileByPath(id);
		if (!(file instanceof TFile)) {
			el.hide();
			return;
		}
		el.createEl('strong', { text: file.basename });
		const excerpt = el.createEl('p', { cls: 'semantic-atlas-excerpt' });
		el.show();
		try {
			const content = await this.app.vault.cachedRead(file);
			if (ticket !== this.hoverTicket || this.hoverPreview !== el) return;
			const shift = this.app.metadataCache.getFileCache(file)?.frontmatterPosition?.end.offset ?? 0;
			const text = cleanMarkdown(content.slice(shift)).replace(/\s+/g, ' ').trim();
			excerpt.setText(text.length > 280 ? `${text.slice(0, 279)}…` : text || this.t('explorer.emptyPreview'));
		} catch (error) {
			if (ticket !== this.hoverTicket || this.hoverPreview !== el) return;
			this.plugin.log.error('explorer hover preview', error);
			excerpt.setText(this.t('explorer.previewError'));
		}
	}

	private setExpanded(expanded: boolean, restoreFocus = true): void {
		const main = this.mainEl;
		if (!main || this.expanded === expanded) return;
		this.expanded = expanded;
		if (expanded) {
			this.expandedEl = this.contentEl.ownerDocument.body.createDiv({ cls: 'semantic-atlas-explorer semantic-atlas-explorer-expanded' });
			this.expandedEl.append(main);
		} else {
			this.contentEl.append(main);
			this.expandedEl?.remove();
			this.expandedEl = null;
		}
		this.renderNavigation();
		this.onResize();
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
		const current = (): ExplorerView | SpaceView | null => this.state.mode === '3d' ? this.space : this.explorer;
		// These move the camera without an event on the map: the focus overlay follows them.
		button(this.t('relations.zoomIn'), 'zoom-in', () => { const view = current(); if (view) zoomExplorer(view, 1.25); this.invalidateFocus(100); });
		button(this.t('relations.zoomOut'), 'zoom-out', () => { const view = current(); if (view) zoomExplorer(view, 0.8); this.invalidateFocus(100); });
		button(this.t('explorer.fit'), 'scan', () => { current()?.fitAll(); this.invalidateFocus(100); });
		const drifting = this.drift.timer !== null;
		button(this.t(drifting ? 'explorer.driftStop' : 'explorer.driftStart'), drifting ? 'square' : 'play', () => {
			if (this.drift.timer !== null) this.stopDrift();
			else this.startDrift();
			this.renderToolbar(this.current() !== null);
			this.renderNavigation();
		});
		const expand = button(this.t(this.expanded ? 'relations.exitExpanded' : 'relations.expand'), this.expanded ? 'minimize-2' : 'maximize-2', () => this.setExpanded(!this.expanded));
		expand.setAttribute('data-expand', '');
		expand.setAttribute('aria-pressed', String(this.expanded));
	}

	private t(key: MessageKey, vars?: Record<string, string | number>): string {
		return this.plugin.t(key, vars);
	}

	private label(id: string): string {
		return this.app.vault.getFileByPath(id)?.basename ?? id;
	}

	private openNote(id: string): void {
		const file = this.app.vault.getFileByPath(id);
		if (!(file instanceof TFile)) return;
		if (!this.isGlobal() && this.plugin.isNoteOpen(id)) {
			void this.plugin.openExplorer(id);
			return;
		}
		const target = this.app.workspace.getLeaf('tab');
		void target.openFile(file).then(() => {
			this.plugin.rememberExplorerOrigin(file.path, this.leaf);
		}).catch((error: unknown) => {
			this.plugin.log.error('open explorer note', error);
			new Notice(this.t('explorer.openError'));
		});
	}

	private noteLink(parent: HTMLElement, id: string): HTMLElement {
		const a = parent.createEl('a', { cls: 'internal-link', text: this.label(id), href: '#' });
		a.addEventListener('click', (event) => {
			event.preventDefault();
			if (event.ctrlKey || event.metaKey) this.openNote(id);
			else this.selectNote(id);
		});
		a.addEventListener('dblclick', (event) => {
			event.preventDefault();
			this.openNote(id);
		});
		return a;
	}

	private selectNote(id: string): void {
		this.selected = id;
		this.explorer?.select(id);
		this.space?.select(id);
		this.focusCamera(id);
		this.refreshFocus();
		this.renderSide();
	}

	private onSelect(id: string | null): void {
		this.selected = id;
		if (id) this.focusCamera(id);
		this.refreshFocus();
		this.renderSide();
	}

	private focusCamera(id: string): void {
		const three = this.state.mode === '3d';
		const view = three ? this.space : this.explorer;
		const positions = this.focusPositions;
		if (!view || !positions) return;
		const canvas = (three ? this.spaceHost : this.mapHost)?.querySelector<HTMLCanvasElement>(three ? '.sa-space-gl' : '.sa-explorer-canvas');
		const visible = three ? this.spaceVisible : new Set(this.explorer?.visibleIds() ?? []);
		const state = view.getViewState();
		const zoom = focusZoom(state, positions, visible, canvas?.clientWidth ?? 0, canvas?.clientHeight ?? 0);
		view.centerOn(id, { zoom, animate: true });
		this.invalidateFocus(550);
	}

	private invalidateFocus(duration = 0): void {
		this.focus2d?.invalidate(duration);
		this.focus3d?.invalidate(duration);
	}

	private refreshFocus(): void {
		const data = this.selected ? this.focusLinks?.forNote(this.selected, this.state.edges) : undefined;
		const ids = this.focusPositions?.indices;
		if (data && ids && this.state.weakLinks) {
			this.explorer?.highlight([this.selected!, ...data.linked, ...data.weak.map((item) => item.id)].flatMap((id) => {
				const i = ids.get(id);
				return i === undefined ? [] : [i];
			}));
		} else if (this.selected) this.explorer?.select(this.selected);
		else this.explorer?.highlight(null);
		this.invalidateFocus(550);
	}

	private focusFrame(mode: Mode): FocusOverlayFrame | null {
		if (mode !== this.state.mode || !this.selected || !this.focusPositions || !this.focusLinks) return null;
		const view = mode === '2d' ? this.explorer : this.space;
		if (!view) return null;
		const now = performance.now();
		if (now - this.focusVisibleAt > 250 || this.focusVisibleAt === 0) {
			this.focusVisible = mode === '2d' ? new Set(this.explorer?.visibleIds() ?? []) : this.spaceVisible;
			this.focusVisibleAt = now;
		}
		const links = this.focusLinks.forNote(this.selected, this.state.edges);
		return { camera: view.getViewState(), positions: this.focusPositions, selected: this.selected,
			linked: links.linked, weak: this.state.weakLinks ? links.weak : [], visible: this.focusVisible,
			projection: this.state.spaceDisplay.projection };
	}

	private save(): void {
		this.app.workspace.requestSaveLayout();
	}

	/** The result shown: the last sub-map, or the whole vault. */
	private current(): AnalysisResult | null {
		return this.levels[this.levels.length - 1]?.result ?? this.main;
	}

	// ---- sub-maps ---------------------------------------------------------------------------

	private async openSubmap(kind: SubmapKind): Promise<void> {
		const result = this.current();
		if (!result) return;
		const label = kind === 'path' ? this.t('explorer.submap.pathLabel') : this.t('explorer.submap.shownLabel');
		const subset = subsetFor(kind, {
			selected: this.selected,
			result,
			facts: this.plugin.analysis.facts(),
			shown: this.explorer?.visibleIds() ?? [],
			path: this.drift.path.map((p) => p.id),
			label,
		});
		if ('error' in subset) {
			new Notice(
				subset.error === 'noSelection'
					? this.t('explorer.submap.noSelection')
					: this.t(subset.error === 'tooFew' ? 'explorer.submap.tooFew' : 'explorer.submap.tooMany', { count: subset.count ?? 0, min: SUBMAP_MIN, max: SUBMAP_MAX }),
			);
			return;
		}
		await this.openSubmapOf(subset.ids, subset.label);
	}

	/** Opens the sub-map of the given notes. */
	private async openSubmapOf(ids: readonly string[], label: string, minimum = SUBMAP_MIN): Promise<void> {
		if (ids.length < minimum || ids.length > SUBMAP_MAX) {
			new Notice(this.t(ids.length < minimum ? 'explorer.submap.tooFew' : 'explorer.submap.tooMany', { count: ids.length, min: minimum, max: SUBMAP_MAX }));
			return;
		}
		const original = this.current();
		const notice = new Notice(this.t('explorer.submap.computing', { count: ids.length }), 0);
		try {
			const sub = await this.plugin.analysis.analyseSubset(ids);
			if (!this.mainEl) return;
			if (this.current() !== original) {
				new Notice(this.t('explorer.submapChanged'));
				return;
			}
			if (sub.skipped) {
				new Notice(this.t('explorer.submap.tooFew', { count: ids.length, min: minimum, max: SUBMAP_MAX }));
				return;
			}
			this.stopDrift(false);
			this.drift.path = [];
			this.levels.push({ label, result: sub });
			if (this.selected && !sub.notes.has(this.selected)) this.selected = null;
			this.renderLevel();
		} catch (error) {
			new Notice(this.t('landscape.error', { message: error instanceof Error ? error.message : String(error) }));
		} finally {
			notice.hide();
		}
	}

	/** Goes back to level `depth` (0: the whole vault). */
	private goToLevel(depth: number): void {
		this.stopDrift(false);
		this.drift.path = [];
		this.levels = this.levels.slice(0, depth);
		this.renderLevel();
	}

	private renderLevel(): void {
		this.renderCrumbs();
		this.renderToolbar(this.current() !== null);
		this.fitNext = true;
		this.renderMap();
		this.renderSide();
	}

	private renderCrumbs(): void {
		const el = this.crumbs;
		if (!el) return;
		el.empty();
		el.toggle(this.levels.length > 0);
		if (this.levels.length === 0) return;
		const names = [this.t('explorer.submap.vault'), ...this.levels.map((l) => l.label)];
		names.forEach((name, depth) => {
			if (depth > 0) el.createSpan({ text: ' › ', attr: { 'aria-hidden': 'true' } });
			if (depth === names.length - 1) {
				el.createSpan({ text: name, attr: { 'aria-current': 'page' } });
			} else {
				const b = el.createEl('button', { text: name, cls: 'semantic-atlas-crumb' });
				b.addEventListener('click', () => {
					this.goToLevel(depth);
				});
			}
		});
	}

	// ---- rendering --------------------------------------------------------------------------

	private render(full: boolean): void {
		const result = this.plugin.analysis.result();
		const usable = result && !result.skipped ? result : null;
		this.renderMessage(usable);
		this.renderToolbar(usable !== null);
		if (full || usable !== this.main) {
			this.main = usable;
			this.renderMap();
		}
		this.renderSide();
		this.applyFocus();
	}

	private renderMessage(result: AnalysisResult | null): void {
		const el = this.message;
		if (!el) return;
		el.empty();
		const a = this.plugin.analysis.getState();
		if (!this.plugin.index.isReady() && !result) {
			el.setText(this.t(Platform.isMobile ? 'landscape.notReadyMobile' : 'landscape.notReady'));
			const b = el.createEl('button', { text: this.t('related.setUpButton'), cls: 'mod-cta' });
			b.addEventListener('click', () => void this.plugin.setUpIndex());
		} else if (a.phase === 'running') el.setText(this.t('landscape.running'));
		else if (!result && a.phase === 'waiting') el.setText(this.t('landscape.waiting'));
		else if (a.phase === 'error') el.setText(this.t('landscape.error', { message: a.message }));
		else if (this.plugin.analysis.result()?.skipped) el.setText(this.t('landscape.tooFew'));
		el.toggle(el.textContent !== '');
	}

	private renderToolbar(enabled: boolean): void {
		const bar = this.toolbar;
		if (!bar) return;
		bar.empty();
		if (!enabled) return;
		const select = <T extends string>(label: string, value: T, options: readonly T[], text: (o: T) => string, onChange: (v: T) => void): void => {
			const l = bar.createEl('label');
			l.appendText(`${label} `);
			const s = l.createEl('select', { cls: 'dropdown' });
			for (const o of options) s.createEl('option', { value: o, text: text(o) });
			s.value = value;
			s.addEventListener('change', () => {
				onChange(s.value as T);
			});
		};
		select(this.t('explorer.mode'), this.state.mode, ['2d', '3d'] as const, (o) => this.t(`explorer.mode.${o}`), (v) => {
			this.state.mode = v;
			this.save();
			this.switchMode();
		});
		select(this.t('space.widget'), this.state.spaceWidget, SPACE_WIDGETS, (o) => this.t(`space.widget.${o}`), (v) => {
			this.state.spaceWidget = v;
			this.update3dWidgetVisibility();
			this.save();
		});
		if (!this.plugin.settings.show3dWidget && this.state.spaceWidget !== 'none') {
			bar.createSpan({ cls: 'semantic-atlas-message', text: this.t('space.widgetHidden') });
		}
		select(this.t('explorer.layout'), this.state.layout, this.state.mode === '3d' ? LAYOUTS.filter((l) => l !== 'landscape') : LAYOUTS, (o) => this.t(`explorer.layout.${o}`), (v) => {
			this.state.layout = v;
			this.save();
			void this.changeLayout();
		});
		select(
			this.t('explorer.colourBy'),
			this.state.colourBy,
			COLOUR_BY,
			(o) => this.t(`explorer.by.${o}`),
			(v) => {
				this.setColour(v);
			},
		);
		if (['relevance', 'nearest', 'relevanceBands'].includes(this.state.colourBy) && this.plugin.settings.analysis.axes.length === 0) {
			bar.createSpan({ cls: 'semantic-atlas-message', text: this.t('relations.noAxes') });
		}
		select(this.t('explorer.sizeBy'), this.state.sizeBy, SIZE_BY, (o) => this.t(`explorer.size.${o}`), (v) => {
			this.state.sizeBy = v;
			this.save();
			this.renderMap();
		});
		const filter = bar.createEl('input', { type: 'search', attr: { placeholder: this.t('landscape.filter'), 'aria-label': this.t('landscape.filterLabel') } });
		filter.value = this.state.filter;
		filter.addEventListener('input', () => this.setFilter(filter.value));
		const sub = bar.createEl('button', { text: this.t('explorer.submap.button') });
		sub.addEventListener('click', (event) => {
			const menu = new Menu();
			for (const kind of SUBMAP_KINDS) {
				menu.addItem((item) =>
					item.setTitle(this.t(`explorer.submap.${kind}`)).onClick(() => {
						void this.openSubmap(kind);
					}),
				);
			}
			menu.showAtMouseEvent(event);
		});
		const fit = bar.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': this.t('explorer.fit') } });
		setIcon(fit, 'maximize');
		fit.addEventListener('click', () => {
			if (this.state.mode === '3d') this.space?.fitAll();
			else this.explorer?.fitAll();
			this.invalidateFocus(100);
		});

		const weakLabel = bar.createEl('label');
		const weak = weakLabel.createEl('input', { type: 'checkbox' });
		weak.checked = this.state.weakLinks;
		weakLabel.appendText(` ${this.t('explorer.weakLinks')}`);
		weak.addEventListener('change', () => {
			this.state.weakLinks = weak.checked;
			this.save();
			if (!weak.checked && this.selected) this.explorer?.select(this.selected);
			this.refreshFocus();
			this.renderSide();
		});
		const edges = bar.createDiv({ cls: 'semantic-atlas-explorer-edges', attr: { role: 'group', 'aria-label': this.t('explorer.edges') } });
		for (const kind of EDGE_KINDS) {
			const l = edges.createEl('label');
			const box = l.createEl('input', { type: 'checkbox' });
			box.checked = this.state.edges.includes(kind);
			l.appendText(this.t(`explorer.edge.${kind}`));
			box.addEventListener('change', () => {
				this.state.edges = EDGE_KINDS.filter((k) => (k === kind ? box.checked : this.state.edges.includes(k)));
				this.explorer?.setEdgeKinds(this.state.edges);
				this.refreshFocus();
				this.save();
			});
		}

		const drift = bar.createDiv({ cls: 'semantic-atlas-explorer-drift' });
		const go = drift.createEl('button', { text: this.t(this.drift.timer !== null ? 'explorer.driftStop' : 'explorer.driftStart') });
		go.addEventListener('click', () => {
			if (this.drift.timer !== null) this.stopDrift();
			else this.startDrift();
			this.renderToolbar(true);
			this.renderNavigation();
		});
		const styleLabel = drift.createEl('label', { text: `${this.t('explorer.driftStyle')} ` });
		const style = styleLabel.createEl('select', { cls: 'dropdown' });
		for (const value of ['close', 'adventurous'] as const) style.createEl('option', { value, text: this.t(`explorer.driftStyle.${value}`) });
		style.value = this.state.driftStyle;
		style.addEventListener('change', () => {
			this.state.driftStyle = style.value === 'adventurous' ? 'adventurous' : 'close';
			this.save();
		});
		const l = drift.createEl('label');
		l.appendText(`${this.t('explorer.delay')} `);
		// Logarithmic slider: 0.1 s to 10 s.
		const range = l.createEl('input', { type: 'range', attr: { min: '0', max: '100', step: '1' } });
		range.value = String(Math.round(50 * Math.log10(this.state.delay * 10)));
		const shown = l.createSpan({ text: this.t('explorer.seconds', { seconds: this.state.delay.toFixed(1) }) });
		range.addEventListener('input', () => {
			this.state.delay = Math.min(10, Math.max(0.1, 0.1 * 10 ** (Number(range.value) / 50)));
			shown.setText(this.t('explorer.seconds', { seconds: this.state.delay.toFixed(1) }));
			this.save();
			if (this.drift.timer !== null) {
				this.stopDrift(false);
				this.scheduleDrift();
			}
		});
	}

	/** Builds the map from the analysis and the chosen variables. */
	private renderMap(): void {
		const explorer = this.explorer;
		const result = this.current();
		if (!explorer) return;
		const ticket = ++this.ticket;
		if (!result) {
			this.ids = [];
			this.focusLinks = null;
			this.focusPositions = null;
			this.spaceVisible = new Set();
			this.invalidateFocus();
			this.edgeInteraction?.setData([], []);
			explorer.setData({ nodes: [], edges: [], legend: { type: 'categories', entries: [] } });
			return;
		}
		const ids = [...result.notes.keys()];
		this.ids = ids;
		const ctx = this.context(result);
		const three = this.state.mode === '3d';
		this.mapHost?.toggle(!three);
		this.spaceHost?.toggle(three);
		void Promise.all([this.relevance(), three ? Promise.resolve(null) : this.positions(result, ids), three ? this.positions3d(result, ids) : Promise.resolve(null), this.axisCategories(result)]).then(([relevance, pos, pos3, axisCategories]) => {
			if (ticket !== this.ticket) return;
			const full: VariableContext = { ...ctx, ...(relevance ? { relevance } : {}), ...(axisCategories ? { axisCategories } : {}) };
			const { colours, legend } = encodeColours(this.state.colourBy, ids, full, this.plugin.t);
			const size = sizes(sizeValues(this.state.sizeBy, ids, full), ids.length);
			const index = new Map(ids.map((id, i) => [id, i]));
			const edges: ExplorerEdge[] = [];
			const relations = collectRelations(
				readNotes(this.app).filter((n) => index.has(n.path)),
				linkResolver(this.app),
			);
			const seen = new Set<string>();
			for (const e of relations.edges) {
				if (e.kind === 'unresolved') continue;
				const a = index.get(e.from);
				const b = index.get(e.to);
				if (a === undefined || b === undefined || a === b) continue;
				const key = `${Math.min(a, b)}|${Math.max(a, b)}|${e.kind}`;
				if (seen.has(key)) continue;
				seen.add(key);
				edges.push({ a, b, kind: e.kind });
			}
			for (const s of result.suggestions.items.slice(0, 100)) {
				const a = index.get(s.a);
				const b = index.get(s.b);
				if (a !== undefined && b !== undefined) edges.push({ a, b, kind: 'suggested' });
			}
			this.focusLinks = new FocusLinks(ids, edges, result.knn);
			const positions: Pos | null = three ? pos3 : pos;
			this.focusPositions = {
				ids, indices: index,
				x: positions?.x ?? Float32Array.from(ids, (id) => three ? 0 : result.notes.get(id)!.x),
				y: positions?.y ?? Float32Array.from(ids, (id) => three ? 0 : result.notes.get(id)!.y),
				...(positions?.z ? { z: positions.z } : {}),
			};
			this.focusVisibleAt = 0;
			if (three) {
				this.renderSpace(result, ids, colours, size, edges, pos3);
				this.refreshFocus();
				this.readyTicket = ticket;
				this.applyFocus();
				return;
			}
			const nodes = ids.map((id, i) => {
					const n = result.notes.get(id)!;
					return { id, label: this.label(id), x: pos ? pos.x[i]! : n.x, y: pos ? pos.y[i]! : n.y, colour: colours[i]!, size: size[i]! };
				});
			this.edgeInteraction?.setData(nodes, edges);
			explorer.setData({
				nodes,
				edges,
				legend,
				areas:
					this.state.colourBy === 'cluster'
						? result.clusters.map((c) => ({ name: c.name, colour: colourOf(c.id), members: c.members.map((m) => index.get(m)).filter((i): i is number => i !== undefined) }))
						: [],
			});
			explorer.setFilter(this.state.filter);
			explorer.setEdgeKinds(this.state.edges);
			explorer.setHalo(this.state.layout === 'physics' && this.state.physics.halo);
			explorer.setPath(this.drift.path.map((p) => p.id));
			if (this.fitNext) {
				this.fitNext = false;
				explorer.fitAll();
			}
			this.readyTicket = ticket;
			this.applyFocus();
			this.refreshFocus();
		});
	}

	// ---- space (3D) ---------------------------------------------------------------------------

	private switchMode(): void {
		void this.showHoverPreview(null);
		const three = this.state.mode === '3d';
		// The simulation restarts in the new number of dimensions.
		this.stopPhysics();
		if (three && this.state.layout === 'landscape') this.state.layout = 'tsne';
		this.mapHost?.toggle(!three);
		this.spaceHost?.toggle(three);
		this.updateDragging();
		this.renderToolbar(this.current() !== null);
		this.fitNext = true;
		this.renderMap();
		this.renderSide();
	}

	/** 3D positions: the chosen projection in three dimensions, once per level and analysis. */
	private async positions3d(result: AnalysisResult, ids: string[]): Promise<Pos | null> {
		if (this.state.layout === 'physics') return this.physicsPositions(result, ids, 3);
		const method = PROJECTIONS.includes(this.state.layout as ProjectionMethod) ? (this.state.layout as ProjectionMethod) : 'tsne';
		return this.projection3d(result, ids, method, true);
	}

	private async projection3d(result: AnalysisResult, ids: string[], method: ProjectionMethod, show: boolean): Promise<ProjectionResult | null> {
		const key = `${this.levelKey(method)}|3d`;
		const cached = this.projections.get(key);
		if (cached?.result === result && cached.ids.length === ids.length && cached.ids.every((id, i) => id === ids[i])) {
			if (show) this.showQuality(cached.projection);
			return cached.projection;
		}
		const previous = cached ? new Map(cached.ids.map((id, i) => [id, [cached.projection.x[i]!, cached.projection.y[i]!, cached.projection.z[i]!]])) : undefined;
		this.showQuality(null, true, method);
		try {
			const projection = await this.plugin.analysis.project(ids, method, previous, 3);
			if (projection.skipped) return null;
			this.projections.set(key, { ids, result, projection });
			if (show) this.showQuality(projection);
			else this.showQuality(null);
			return projection;
		} catch (error) {
			this.plugin.log.error(`projection: ${error instanceof Error ? error.message : String(error)}`);
			this.showQuality(null);
			return null;
		}
	}

	private async axisCategories(result: AnalysisResult): Promise<Map<string, string> | undefined> {
		const by = this.state.colourBy;
		if (by !== 'nearest' && by !== 'relevanceBands') return undefined;
		try {
			const axes = await this.plugin.analysis.axes();
			const groups = landscapeGroups(result, by === 'nearest' ? 'nearest' : 'relevance', this.plugin.analysis.vectors(), axes, this.t('explorer.missing'));
			const names = new Map(groups.groups.map((g) => [g.id, g.name]));
			return new Map([...groups.byNote].flatMap(([id, group]) => names.has(group) ? [[id, names.get(group)!] as const] : []));
		} catch (error) {
			this.plugin.log.error('axis colours', error);
			if (this.state.colourBy === by) new Notice(this.t('relations.relevanceError', { message: String(error) }));
			return undefined;
		}
	}

	private renderSpace(result: AnalysisResult, ids: string[], colours: string[], size: number[], edges: ExplorerEdge[], pos: Pos | null): void {
		if (!this.spaceHost) return;
		if (!this.space) {
			const t = this.plugin.t;
			const options: Partial<SpaceOptions> & HoverCallback = {
				labels: {
					canvas: t('explorer.spaceCanvas'),
					noWebgl: t('explorer.noWebgl'),
					shown: (shown, total) => t('map.shown', { shown, total }),
					selected: (label) => t('map.selected', { label }),
				},
				onSelect: (id) => this.onSelect(id),
				onHover: (id) => void this.showHoverPreview(id),
				onOpen: (id) => {
					this.openNote(id);
				},
				onViewChange: () => { this.spaceNavigation?.updateFor(); this.invalidateFocus(100); },
			};
			this.space = new SpaceView(this.spaceHost, options);
			const enhanced: SpaceView & { setEnvironment?: (environment: SpaceEnvironment) => void; setDisplay?: (display: SpaceDisplay) => void } = this.space;
			if (this.space.supported()) {
				const environment = enhanced.setEnvironment ? {
					values: this.state.spaceEnvironment,
					change: (key: keyof SpaceEnvironment, value: boolean): void => {
						this.state.spaceEnvironment[key] = value;
						enhanced.setEnvironment?.(this.state.spaceEnvironment);
						this.save();
					},
				} : undefined;
				const display = enhanced.setDisplay ? {
					values: this.state.spaceDisplay,
					change: (values: SpaceDisplay): void => {
						this.state.spaceDisplay = values;
						enhanced.setDisplay?.(values);
						this.save();
					},
				} : undefined;
				enhanced.setEnvironment?.(this.state.spaceEnvironment);
				enhanced.setDisplay?.(this.state.spaceDisplay);
				this.spaceNavigation = new SpaceNavigation(
					this.spaceHost, this.space, this.plugin.t, environment, display,
					this.plugin.settings.show3dWidget && this.state.spaceWidget !== 'none',
					this.state.spaceWidget === 'none' ? 'cube' : this.state.spaceWidget,
				);
			}
		}
		const filtered = filterSpace(ids, (id) => this.label(id), this.state.filter, edges);
		const { visible, index } = filtered;
		this.spaceVisible = new Set(visible.map((i) => ids[i]!));
		this.focusVisibleAt = 0;
		this.space.setData({
			nodes: visible.map((i) => ({ id: ids[i]!, label: this.label(ids[i]!), x: pos ? pos.x[i]! : 0, y: pos ? pos.y[i]! : 0, z: pos?.z ? pos.z[i]! : 0, colour: colours[i]!, size: size[i]! })),
			edges: filtered.edges.filter((e) => this.state.edges.includes(e.kind)).map(({ a, b }) => ({ a, b })),
			areas: this.state.colourBy === 'cluster'
				? result.clusters.map((c) => ({ name: c.name, members: c.members.map((m) => index.get(m)).filter((i): i is number => i !== undefined) }))
				: [],
		});
		if (this.fitNext) {
			this.fitNext = false;
			this.space.fitAll();
		}
		if (this.selected) this.space.select(this.selected);
	}

	/** Key of the current level, for the projections cache. */
	private levelKey(method: ProjectionMethod): string {
		return `${this.levels.map((l) => l.label).join('\u0000')}|${method}`;
	}

	/**
	 * Positions of the notes for the chosen layout: the landscape's, or a projection computed
	 * once per level and analysis, warm-started from the previous one of the same level.
	 */
	private async positions(result: AnalysisResult, ids: string[]): Promise<{ x: Float32Array; y: Float32Array } | null> {
		const layout = this.state.layout;
		if (layout === 'landscape') {
			this.showQuality(null);
			return null;
		}
		if (layout === 'physics') return this.physicsPositions(result, ids);
		return this.projectionFor(result, ids, layout, true);
	}

	private async projectionFor(result: AnalysisResult, ids: string[], layout: ProjectionMethod, show: boolean): Promise<ProjectionResult | null> {
		if (!show) this.showQuality(null);
		const key = this.levelKey(layout);
		const cached = this.projections.get(key);
		if (cached?.result === result && cached.ids.length === ids.length && cached.ids.every((id, i) => id === ids[i])) {
			if (show) this.showQuality(cached.projection);
			return cached.projection;
		}
		const previous = cached ? new Map(cached.ids.map((id, i) => [id, [cached.projection.x[i]!, cached.projection.y[i]!] as [number, number]])) : undefined;
		this.showQuality(null, true, layout);
		try {
			const projection = await this.plugin.analysis.project(ids, layout, previous);
			if (projection.skipped) {
				this.showQuality(null);
				return null;
			}
			this.projections.set(key, { ids, result, projection });
			if (show) this.showQuality(projection);
			return projection;
		} catch (error) {
			this.plugin.log.error(`projection: ${error instanceof Error ? error.message : String(error)}`);
			this.showQuality(null);
			return null;
		}
	}

	/** Moves the notes to the chosen layout, animated. */
	private async changeLayout(): Promise<void> {
		if (this.state.mode === '3d') {
			if (this.state.layout !== 'physics') this.stopPhysics();
			this.renderMap();
			this.renderSide();
			return;
		}
		const result = this.current();
		this.updateDragging();
		if (this.state.layout !== 'physics') this.stopPhysics();
		if (this.state.layout === 'physics' || this.state.panel === 'forces') {
			if (this.state.layout !== 'physics') this.state.panel = 'note';
			this.renderSide();
		}
		this.explorer?.setHalo(this.state.layout === 'physics' && this.state.physics.halo);
		if (!result || !this.explorer) return;
		const ids = this.ids;
		const pos = await this.positions(result, ids);
		if (this.current() !== result || this.ids !== ids) return;
		const x = pos ? pos.x : Float32Array.from(ids, (id) => result.notes.get(id)!.x);
		const y = pos ? pos.y : Float32Array.from(ids, (id) => result.notes.get(id)!.y);
		this.explorer.setPositions(x, y);
		this.edgeInteraction?.setPositions(ids, x, y, true);
		this.updateFocusPositions({ x, y });
		this.focus2d?.pauseFor(500);
		this.explorer.fitAll();
	}

	// ---- free physics -----------------------------------------------------------------------

	private updateFocusPositions(pos: Pos): void {
		if (!this.focusPositions) return;
		this.focusPositions = { ...this.focusPositions, x: pos.x, y: pos.y, ...(pos.z ? { z: pos.z } : {}) };
		this.invalidateFocus();
	}

	/** Dragging notes moves them only in the free physics (the view reads the option each time). */
	private updateDragging(): void {
		const options = this.explorerOptions;
		if (!options) return;
		if (this.state.layout === 'physics') {
			options.onNodeDrag = (i, x, y, phase, pin) => {
				this.edgeInteraction?.moveNode(i, x, y);
				if (this.focusPositions) { this.focusPositions.x[i] = x; this.focusPositions.y[i] = y; this.invalidateFocus(); }
				if (!this.physics) return;
				if (phase === 'end' && !pin) this.physics.unpin(i);
				else this.physics.pin(i, x, y);
			};
		} else delete options.onNodeDrag;
	}

	private client(): Promise<PhysicsClient> {
		this.physicsReady ??= (async () => {
			this.physicsUrl = URL.createObjectURL(new Blob([physicsWorkerCode], { type: 'text/javascript' }));
			const client = new PhysicsClient(new Worker(this.physicsUrl));
			client.onFrame((frame) => {
				if (this.state.layout !== 'physics' || !this.physicsFor || frame.x.length !== this.ids.length) return;
				if (frame.z) {
					if (this.state.mode !== '3d') return;
					this.physicsPos = { x: frame.x, y: frame.y, z: frame.z };
					this.updateFocusPositions(this.physicsPos);
					this.space?.setLivePositions(frame.x, frame.y, frame.z);
					if (this.fitOnFrame) {
						this.fitOnFrame = false;
						this.space?.fitAll();
					}
					return;
				}
				if (this.state.mode !== '2d') return;
				this.physicsPos = { x: frame.x, y: frame.y };
				this.updateFocusPositions(this.physicsPos);
				this.edgeInteraction?.setPositions(this.ids, frame.x, frame.y);
				this.explorer?.setLivePositions(frame.x, frame.y);
				if (this.fitOnFrame) {
					this.fitOnFrame = false;
					this.explorer?.fitAll();
				}
			});
			client.onError((message) => {
				this.plugin.log.error(`physics: ${message}`);
			});
			await client.init(engineWasm.slice());
			this.physics = client;
			return client;
		})();
		return this.physicsReady;
	}

	/** Projection positions scaled to the physics (about `linkDistance × √n × 1.5` wide), centred. */
	private scaled(p: Pos): Pos {
		const n = p.x.length;
		const range = (a: Float32Array): [number, number] => {
			let lo = Infinity;
			let hi = -Infinity;
			for (const v of a) {
				lo = Math.min(lo, v);
				hi = Math.max(hi, v);
			}
			return [lo, hi];
		};
		const rx = range(p.x);
		const ry = range(p.y);
		const rz = p.z ? range(p.z) : null;
		const span = Math.max(rx[1] - rx[0], ry[1] - ry[0], rz ? rz[1] - rz[0] : 0, 1e-6);
		// In 3D the notes fill a volume: a smaller spread per axis.
		const k = (this.state.physics.linkDistance * (p.z ? Math.cbrt(n) * 2 : Math.sqrt(n) * 1.5)) / span;
		const scale = (a: Float32Array, r: [number, number]): Float32Array => Float32Array.from(a, (v) => (v - (r[0] + r[1]) / 2) * k);
		const out: Pos = { x: scale(p.x, rx), y: scale(p.y, ry) };
		if (p.z && rz) out.z = scale(p.z, rz);
		return out;
	}

	/** Anchors of the free physics: the chosen projection (2D or 3D), scaled. */
	private async anchorsFor(result: AnalysisResult, ids: string[], dims: 2 | 3): Promise<Pos> {
		const method = this.state.physics.anchorTo;
		const projection = dims === 3 ? await this.projection3d(result, ids, method, false) : await this.projectionFor(result, ids, method, false);
		const base: Pos = projection ?? { x: Float32Array.from(ids, (id) => result.notes.get(id)!.x), y: Float32Array.from(ids, (id) => result.notes.get(id)!.y) };
		if (dims === 3) base.z = projection?.z.length ? projection.z : new Float32Array(ids.length);
		return this.scaled(dims === 3 ? base : { x: base.x, y: base.y });
	}

	private async physicsPositions(result: AnalysisResult, ids: string[], dims: 2 | 3 = 2): Promise<Pos | null> {
		const same = this.physicsFor?.result === result && this.physicsFor.ids.length === ids.length && this.physicsFor.ids.every((id, i) => id === ids[i]);
		if (same && this.physicsPos && (dims === 3) === (this.physicsPos.z !== undefined)) {
			this.showQuality(null);
			return this.physicsPos;
		}
		const anchors = await this.anchorsFor(result, ids, dims);
		// Notes already simulated keep their place; new ones start at their anchor.
		const start: Pos = { x: Float32Array.from(anchors.x), y: Float32Array.from(anchors.y) };
		if (anchors.z) start.z = Float32Array.from(anchors.z);
		const prev = this.physicsPos;
		if (this.physicsFor && prev && (prev.z !== undefined) === (dims === 3)) {
			const at = new Map(this.physicsFor.ids.map((id, i) => [id, i]));
			ids.forEach((id, i) => {
				const j = at.get(id);
				if (j !== undefined) {
					start.x[i] = prev.x[j]!;
					start.y[i] = prev.y[j]!;
					if (start.z && prev.z) start.z[i] = prev.z[j]!;
				}
			});
		}
		this.showQuality(null);
		await this.startPhysics(result, ids, anchors, start);
		return start;
	}

	private async startPhysics(result: AnalysisResult, ids: string[], anchors: Pos, start: Pos): Promise<void> {
		const client = await this.client();
		const p = this.state.physics;
		const index = new Map(ids.map((id, i) => [id, i]));
		const pairs: [number, number][] = [];
		for (const e of collectRelations(readNotes(this.app).filter((nt) => index.has(nt.path)), linkResolver(this.app)).edges) {
			if (e.kind === 'unresolved') continue;
			const a = index.get(e.from);
			const b = index.get(e.to);
			if (a !== undefined && b !== undefined && a !== b) pairs.push([a, b]);
		}
		const groupOf = new Map(result.clusters.map((c, g) => [c.id, g]));
		const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		this.physicsFor = { result, ids };
		this.physicsAnchors = anchors;
		this.physicsPos = start;
		this.fitOnFrame = true;
		client.start({
			n: ids.length,
			dims: anchors.z ? 3 : 2,
			edges: physicsEdges(ids.length, pairs, result.knn, { links: p.links, semantic: p.semantic, minSimilarity: similarityAtCentile(result.knn, p.semanticCentile) }),
			groups: Uint32Array.from(ids, (id) => groupOf.get(result.notes.get(id)!.cluster) ?? 0),
			anchors,
			positions: start,
			params: { center: p.centre, charge: -p.repulsion, linkDistance: p.linkDistance, velocityDecay: p.damping },
			forces: { cohesion: p.cohesion, anchor: p.anchor, collide: p.collide },
			seed: 1,
			frames: !reduced,
		});
	}

	private stopPhysics(): void {
		this.physics?.stop();
		this.physicsFor = null;
		this.physicsPos = null;
		this.physicsAnchors = null;
	}

	/** Applies a change of the forces panel. */
	private async applyPhysics(key: keyof PhysicsState): Promise<void> {
		const p = this.state.physics;
		const client = this.physics;
		const result = this.current();
		this.save();
		if (!client || !result || !this.physicsFor) return;
		if (key === 'halo') this.explorer?.setHalo(p.halo);
		else if (key === 'anchorTo' || key === 'linkDistance') {
			// The anchors are the chosen projection, scaled on the link distance.
			this.physicsAnchors = await this.anchorsFor(result, this.ids, this.state.mode === '3d' ? 3 : 2);
			client.setAnchors(this.physicsAnchors.x, this.physicsAnchors.y, this.physicsAnchors.z);
			if (key === 'linkDistance') client.setParams({ linkDistance: p.linkDistance });
			this.showQuality(null);
		} else if (EDGE_SETTINGS.includes(key)) {
			await this.startPhysics(result, this.ids, this.physicsAnchors ?? this.physicsPos!, this.physicsPos!);
			this.fitOnFrame = false;
		} else if (key === 'cohesion' || key === 'anchor' || key === 'collide') client.setForces({ [key]: p[key] });
		else if (key === 'centre') client.setParams({ center: p.centre });
		else if (key === 'repulsion') client.setParams({ charge: -p.repulsion });
		else if (key === 'damping') client.setParams({ velocityDecay: p.damping });
	}

	private renderForces(el: HTMLElement): void {
		const p = this.state.physics;
		el.createEl('p', { cls: 'semantic-atlas-message', text: this.t('forces.hint') });
		const anchor = el.createEl('label', { cls: 'semantic-atlas-force' });
		anchor.createSpan({ text: this.t('forces.anchorTo') });
		const select = anchor.createEl('select', { cls: 'dropdown' });
		for (const m of PROJECTIONS) select.createEl('option', { value: m, text: this.t(`explorer.layout.${m}`) });
		select.value = p.anchorTo;
		select.addEventListener('change', () => {
			if (!PROJECTIONS.includes(select.value as ProjectionMethod)) return;
			p.anchorTo = select.value as ProjectionMethod;
			void this.applyPhysics('anchorTo');
		});
		for (const [key, min, max, step] of SLIDERS) {
			const row = el.createEl('label', { cls: 'semantic-atlas-force' });
			row.createSpan({ text: this.t(`forces.${key as Exclude<keyof PhysicsState, 'anchorTo' | 'halo'>}`) });
			const range = row.createEl('input', { type: 'range', attr: { min: String(min), max: String(max), step: String(step) } });
			range.value = String(p[key]);
			const value = row.createSpan({ cls: 'semantic-atlas-force-value', text: String(p[key]) });
			range.addEventListener('input', () => {
				(p as unknown as Record<string, number>)[key] = Number(range.value);
				value.setText(range.value);
				if (!EDGE_SETTINGS.includes(key)) void this.applyPhysics(key);
			});
			// Edges are rebuilt once the slider is released.
			if (EDGE_SETTINGS.includes(key)) range.addEventListener('change', () => void this.applyPhysics(key));
		}
		const halo = el.createEl('label', { cls: 'semantic-atlas-toggle' });
		const box = halo.createEl('input', { type: 'checkbox' });
		box.checked = p.halo;
		halo.appendText(this.t('forces.halo'));
		box.addEventListener('change', () => {
			p.halo = box.checked;
			void this.applyPhysics('halo');
		});
		const actions = el.createDiv({ cls: 'semantic-atlas-actions' });
		const reheat = actions.createEl('button', { text: this.t('forces.reheat') });
		reheat.addEventListener('click', () => this.physics?.reheat(1));
		const freeze = actions.createEl('button', { text: this.t('forces.freeze') });
		freeze.addEventListener('click', () => this.physics?.freeze());
		const reset = actions.createEl('button', { text: this.t('forces.reset') });
		reset.addEventListener('click', () => {
			this.state.physics = { ...DEFAULT_PHYSICS, anchorTo: p.anchorTo };
			this.save();
			const result = this.current();
			if (result && this.physicsAnchors) void this.startPhysics(result, this.ids, this.physicsAnchors, this.physicsAnchors);
			this.explorer?.setHalo(this.state.physics.halo);
			this.renderSide();
		});
		el.createEl('p', { cls: 'semantic-atlas-message', text: this.t('forces.dragHint') });
	}

	private showQuality(p: ProjectionResult | null, computing = false, method: Layout = this.state.layout): void {
		const el = this.quality;
		if (!el) return;
		el.empty();
		if (computing) el.setText(this.t('explorer.projecting', { method: this.t(`explorer.layout.${method}`) }));
		else if (this.state.layout === 'physics' && !p) el.setText(this.t(this.state.mode === '3d' ? 'explorer.physicsLine3d' : 'explorer.physicsLine', { method: this.t(`explorer.layout.${this.state.physics.anchorTo}`) }));
		else if (p) {
			const fmt = (x: number): string => x.toFixed(2);
			el.setText(
				this.t('explorer.quality', {
					method: this.t(`explorer.layout.${p.method}`),
					trust: fmt(p.quality.trustworthiness),
					continuity: fmt(p.quality.continuity),
					kept: Math.round(p.quality.knnPreservation * 100),
				}),
			);
			el.createSpan({ text: ` ${this.t(p.method === 'pacmap' ? 'explorer.readingPacmap' : 'explorer.reading')}` });
		}
		el.toggle(el.textContent !== '');
	}

	private context(result: AnalysisResult): VariableContext {
		return { result, facts: this.plugin.analysis.facts(), now: Date.now() };
	}

	/** Relevance centile on the interest axes, when the colour needs it. */
	private async relevance(): Promise<Map<string, number> | undefined> {
		if (this.state.colourBy !== 'relevance' || this.plugin.settings.analysis.axes.length === 0) return undefined;
		try {
			return await this.plugin.analysis.relevance();
		} catch {
			return undefined;
		}
	}

	private applyFocus(): void {
		const id = this.pendingFocus;
		if (!id || this.readyTicket !== this.ticket || !this.explorer || !this.current()) return;
		if (!this.current()?.notes.has(id) || !this.ids.includes(id) || (this.state.mode === '2d' ? !this.explorer.visibleIds().includes(id) : !titleMatches(this.label(id), this.state.filter))) {
			this.pendingFocus = null;
			new Notice(this.t('navigation.notVisible'));
			return;
		}
		this.pendingFocus = null;
		this.selectNote(id);
	}

	// ---- drift ------------------------------------------------------------------------------

	private startDrift(): void {
		const result = this.current();
		if (!result || this.ids.length === 0) return;
		const start = this.selected && result.notes.has(this.selected) ? this.selected : this.ids[Math.floor(Math.random() * this.ids.length)]!;
		this.drift.path = [{ id: start, similarity: 1 }];
		this.explorer?.setPath([start]);
		if (this.state.mode === '3d') this.space?.centerOn(start);
		else this.explorer?.follow(start);
		this.selected = start;
		this.refreshFocus();
		this.state.panel = 'note';
		this.renderSide();
		this.scheduleDrift();
	}

	private scheduleDrift(): void {
		this.drift.timer = window.setTimeout(() => {
			this.stepDrift();
		}, this.state.delay * 1000);
	}

	private stepDrift(): void {
		this.drift.timer = null;
		const result = this.current();
		if (!result) return;
		const step = nextDriftStep(this.ids, result.knn, this.drift.path, this.state.driftStyle === 'adventurous');
		if (!step) {
			this.renderToolbar(true);
			this.renderNavigation();
			return;
		}
		const { id } = step;
		this.drift.path.push(step);
		this.explorer?.setPath(this.drift.path.map((p) => p.id));
		if (this.state.mode === '3d') this.space?.centerOn(id);
		else this.explorer?.follow(id);
		this.selected = id;
		this.refreshFocus();
		this.renderSide();
		this.scheduleDrift();
	}

	private stopDrift(rerender = true): void {
		if (this.drift.timer !== null) window.clearTimeout(this.drift.timer);
		this.drift.timer = null;
		this.renderNavigation();
		if (rerender) this.renderSide();
	}

	private async copyPath(): Promise<void> {
		const links = this.drift.path
			.map((p) => this.app.vault.getFileByPath(p.id))
			.filter((f): f is TFile => f instanceof TFile)
			.map((f) => `- ${this.app.fileManager.generateMarkdownLink(f, '')}`);
		await navigator.clipboard.writeText(links.join('\n'));
		new Notice(this.t('related.copied', { count: links.length }));
	}

	// ---- side panel -------------------------------------------------------------------------

	private renderSide(): void {
		const side = this.side;
		if (!side) return;
		const scroll = side.scrollTop;
		side.empty();
		const result = this.current();
		if (!result) return;
		const tabs = side.createDiv({ cls: 'semantic-atlas-tabs', attr: { role: 'tablist' } });
		if (this.state.panel === 'forces' && this.state.layout !== 'physics') this.state.panel = 'note';
		for (const p of PANELS) {
			if (p === 'forces' && this.state.layout !== 'physics') continue;
			const b = tabs.createEl('button', { text: this.t(`explorer.panel.${p}`), attr: { role: 'tab', 'aria-selected': String(p === this.state.panel) } });
			b.toggleClass('is-active', p === this.state.panel);
			b.addEventListener('click', () => {
				this.state.panel = p;
				this.save();
				this.renderSide();
			});
		}
		const body = side.createDiv({ attr: { role: 'tabpanel' } });
		if (this.state.panel === 'note') this.renderCard(body, result);
		else if (this.state.panel === 'forces') this.renderForces(body);
		else if (this.state.panel === 'collection') this.renderCollection(body);
		else this.renderSuggestions(body, result);
		if (this.drift.path.length > 0) this.renderDrift(side);
		side.scrollTop = scroll;
	}

	private renderCard(el: HTMLElement, result: AnalysisResult): void {
		const id = this.selected;
		const n = id ? result.notes.get(id) : undefined;
		if (!id || !n) {
			el.createEl('p', { cls: 'semantic-atlas-message', text: this.t('explorer.noSelection') });
			return;
		}
		const head = el.createEl('h3');
		const a = head.createEl('a', { cls: 'internal-link', text: this.label(id), href: '#' });
		a.addEventListener('click', (e) => {
			e.preventDefault();
			this.openNote(id);
		});
		const excerpt = this.plugin.analysis.excerpt(id);
		if (excerpt) el.createEl('p', { cls: 'semantic-atlas-excerpt', text: excerpt });
		const focus = this.focusLinks?.forNote(id, this.state.edges);
		if (this.state.weakLinks && focus?.weak.length) {
			el.createEl('p', { cls: 'semantic-atlas-label', text: this.t('explorer.weakLinks') });
			el.createEl('p', { cls: 'semantic-atlas-message', text: this.t('explorer.weakHelp') });
			const weakList = el.createEl('ul');
			for (const item of focus.weak) {
				const li = weakList.createEl('li');
				this.noteLink(li, item.id);
				li.appendText(` (${Math.round(item.similarity * 100)} %)`);
			}
		}
		const cluster = result.clusters.find((c) => c.id === n.cluster);
		const facts = el.createEl('ul', { cls: 'semantic-atlas-facts' });
		if (cluster) facts.createEl('li', { text: this.t('explorer.cluster', { name: cluster.name }) });
		facts.createEl('li', { text: this.t('explorer.role', { role: this.t(`role.${n.role}`) }) });
		facts.createEl('li', { text: this.t('explorer.isolation', { centile: Math.round(n.isolationCentile) }) });

		el.createEl('p', { cls: 'semantic-atlas-label', text: this.t('explorer.neighbours') });
		const order = [...result.notes.keys()];
		const i = order.indexOf(id);
		const { k, neighbours, similarities } = result.knn;
		const ul = el.createEl('ul');
		for (let r = 0; r < Math.min(k, 6); r++) {
			const j = neighbours[i * k + r];
			if (j === undefined) continue;
			const li = ul.createEl('li');
			this.noteLink(li, order[j]!);
			li.appendText(` (${similarities[i * k + r]!.toFixed(2)})`);
		}
		const resolved = this.app.metadataCache.resolvedLinks;
		const out = Object.keys(resolved[id] ?? {}).filter((x) => x !== id && result.notes.has(x));
		const inc = Object.entries(resolved)
			.filter(([src, targets]) => src !== id && id in targets && result.notes.has(src))
			.map(([src]) => src);
		el.createEl('p', { cls: 'semantic-atlas-label', text: this.t('explorer.links', { out: out.length, in: inc.length }) });
		const links = el.createEl('ul');
		for (const x of [...new Set([...out, ...inc])].slice(0, 12)) this.noteLink(links.createEl('li'), x);
		const sub = el.createEl('button', { text: this.t('explorer.suggestionsHere') });
		sub.addEventListener('click', () => {
			this.state.panel = 'suggestions';
			this.state.aroundSelection = true;
			this.save();
			this.renderSide();
		});
		const inCollection = this.collection.has(id);
		const collect = el.createEl('button', { text: this.t(inCollection ? 'explorer.collectionRemove' : 'explorer.collectionAdd'), attr: { 'aria-pressed': String(inCollection) } });
		collect.addEventListener('click', () => {
			if (inCollection) this.collection.delete(id);
			else this.collection.add(id);
			this.renderSide();
		});
	}

	private renderCollection(el: HTMLElement): void {
		el.createEl('p', { cls: 'semantic-atlas-message', text: this.t('explorer.collectionHint', { count: this.collection.size }) });
		if (this.selected && !this.collection.has(this.selected)) {
			const add = el.createEl('button', { text: this.t('explorer.collectionAdd') });
			add.addEventListener('click', () => {
				if (this.selected) this.collection.add(this.selected);
				this.renderSide();
			});
		}
		if (this.drift.path.length) {
			const addPath = el.createEl('button', { text: this.t('explorer.collectionAddPath') });
			addPath.addEventListener('click', () => {
				for (const step of this.drift.path) this.collection.add(step.id);
				this.renderSide();
			});
		}
		const list = el.createEl('ul');
		for (const id of this.collection) {
			const row = list.createEl('li');
			this.noteLink(row, id);
			const remove = row.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': this.t('explorer.collectionRemoveNamed', { note: this.label(id) }) } });
			setIcon(remove, 'x');
			remove.addEventListener('click', () => { this.collection.delete(id); this.renderSide(); });
		}
		const actions = el.createDiv({ cls: 'semantic-atlas-actions' });
		for (const kind of ['canvas', 'outline'] as const) {
			const button = actions.createEl('button', { text: this.t(`explorer.collection.${kind}`) });
			button.disabled = this.collection.size === 0 || this.exporting;
			button.addEventListener('click', () => void this.exportCollection(kind));
		}
	}

	private async exportCollection(kind: 'canvas' | 'outline'): Promise<void> {
		if (this.exporting || this.collection.size === 0) return;
		this.exporting = true;
		this.renderSide();
		try {
			const ids = [...this.collection];
			const files = ids.map((id) => this.app.vault.getFileByPath(id));
			if (files.some((file) => !(file instanceof TFile))) throw new Error(this.t('explorer.collectionMissing'));
			const name = kind === 'canvas' ? 'Semantic Atlas selection.canvas' : 'Semantic Atlas outline.md';
			const folder = this.app.fileManager.getNewFileParent(this.app.workspace.getActiveFile()?.path ?? '', name).path;
			const ext = kind === 'canvas' ? '.canvas' : '.md';
			const base = name.slice(0, -ext.length);
			let path = normalizePath(`${folder}/${name}`);
			for (let n = 1; await this.app.vault.adapter.exists(path); n++) {
				path = normalizePath(`${folder}/${base} ${n}${ext}`);
			}
			let content: string;
			if (kind === 'canvas') {
				const chosen = new Set(ids);
				const relations = collectRelations(readNotes(this.app).filter((note) => chosen.has(note.path)), linkResolver(this.app));
				content = selectionCanvas(ids, relations.edges);
			} else {
				const entries = await Promise.all(files.map(async (file) => {
					if (!(file instanceof TFile)) throw new Error(this.t('explorer.collectionMissing'));
					const raw = await this.app.vault.cachedRead(file);
					const offset = this.app.metadataCache.getFileCache(file)?.frontmatterPosition?.end.offset ?? 0;
					const excerpt = cleanMarkdown(raw.slice(offset)).replace(/\s+/g, ' ').trim();
					return { link: this.app.fileManager.generateMarkdownLink(file, path), excerpt: excerpt.length > 400 ? `${excerpt.slice(0, 399)}…` : excerpt };
				}));
				content = selectionOutline(this.t('explorer.outlineTitle'), this.t('explorer.outlineSources'), entries);
			}
			if (ids.some((id, i) => this.app.vault.getFileByPath(id) !== files[i])) throw new Error(this.t('explorer.collectionMissing'));
			if (!this.mainEl) return;
			const file = await this.app.vault.create(path, content);
			try {
				await this.app.workspace.getLeaf('tab').openFile(file);
			} catch (error) {
				this.plugin.log.error('open exported selection', error);
				new Notice(this.t('explorer.collectionOpenError', { path: file.path }));
			}
		} catch (error) {
			this.plugin.log.error('export explorer selection', error);
			new Notice(this.t('explorer.collectionError', { message: error instanceof Error ? error.message : String(error) }));
		} finally {
			this.exporting = false;
			if (this.mainEl) this.renderSide();
		}
	}

	private renderSuggestions(el: HTMLElement, result: AnalysisResult): void {
		renderSuggestionsPanel(el, result, {
			t: this.plugin.t,
			selected: this.selected,
			aroundSelection: this.state.aroundSelection,
			setAroundSelection: (value) => { this.state.aroundSelection = value; this.save(); this.renderSide(); },
			label: (id) => this.label(id),
			noteLink: (parent, id) => { this.noteLink(parent, id); },
			sharedWords: (a, b) => this.plugin.analysis.sharedWords(a, b),
			closestPassages: (a, b) => this.plugin.index.closestPassages(a, b),
			passageText: (id, passage) => this.plugin.index.passageText(id, passage),
			openProperty: (a, b) => new SuggestedLinkModal(this.app, this.plugin, a, b).open(),
			link: (a, b) => {
				void this.plugin.analysis.link(a, b)
					.then(() => new Notice(this.t('suggest.linked', { from: this.label(a), to: this.label(b) })))
					.catch((error: unknown) => new Notice(String(error)));
			},
			judge: (a, b, verdict) => { void this.plugin.analysis.judge(a, b, verdict); },
		});
	}

	private renderDrift(side: HTMLElement): void {
		const box = side.createEl('section', { cls: 'semantic-atlas-drift' });
		box.createEl('h3', { text: this.t('explorer.driftTitle', { steps: this.drift.path.length }) });
		const ol = box.createEl('ol');
		for (const p of this.drift.path.slice(-15)) {
			const li = ol.createEl('li');
			this.noteLink(li, p.id);
			if (p !== this.drift.path[0]) li.appendText(` (${p.similarity.toFixed(2)})`);
		}
		const actions = box.createDiv({ cls: 'semantic-atlas-actions' });
		const copy = actions.createEl('button', { text: this.t('explorer.copyPath') });
		copy.addEventListener('click', () => void this.copyPath());
		const clear = actions.createEl('button', { text: this.t('explorer.clearPath') });
		clear.addEventListener('click', () => {
			this.stopDrift(false);
			this.drift.path = [];
			this.explorer?.setPath([]);
			this.renderToolbar(true);
			this.renderSide();
		});
	}
}

/** Obsidian leaf wrapper; the same controller can also be hosted in Landscape. */
export class ExplorerLeafView extends ItemView {
	private readonly controller: ExplorerController;

	constructor(leaf: WorkspaceLeaf, private readonly plugin: SemanticAtlasPlugin) {
		super(leaf);
		this.controller = new ExplorerController(leaf, plugin, this.contentEl);
		this.addChild(this.controller);
	}

	getViewType(): string { return VIEW_TYPE_EXPLORER; }
	getDisplayText(): string { return this.plugin.t('explorer.title'); }
	override getIcon(): string { return 'orbit'; }
	override getState(): Record<string, unknown> { return { ...super.getState(), ...this.controller.getState() }; }
	override async setState(state: unknown, result: ViewStateResult): Promise<void> {
		this.controller.setState(state);
		await super.setState(state, result);
	}
	override async onOpen(): Promise<void> { await this.controller.onOpen(); }
	override onResize(): void { this.controller.onResize(); }
	override async onClose(): Promise<void> { await this.controller.onClose(); }
	selectedNote(): string | null { return this.controller.selectedNote(); }
	focusNote(id: string): void { this.controller.focusNote(id); }
	isGlobal(): boolean { return this.controller.isGlobal(); }
	showSuggestions(): void { this.controller.showSuggestions(); }
	update3dWidgetVisibility(): void { this.controller.update3dWidgetVisibility(); }
	openLocalResult(original: AnalysisResult, result: AnalysisResult, id: string): boolean {
		return this.controller.openLocalResult(original, result, id);
	}
}
