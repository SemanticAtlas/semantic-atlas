import { MarkdownView, Menu, Notice, Platform, Plugin, TFile, getLanguage, type Events, type WorkspaceLeaf } from 'obsidian';
import { createAtlas, type Atlas } from '@semanticatlas/core';
import engineWasm from '@semanticatlas/engine/engine.wasm';
import { createTranslator, pickLocale, type Translate } from './i18n';
import { createLogger, type Logger } from './log';
import { DEFAULT_SETTINGS, RIBBON_ACTIONS, migrateSettings, type RibbonAction, type SemanticAtlasSettings } from './settings/schema';
import { SemanticAtlasSettingTab } from './settings/tab';
import { openPluginSettings } from './settings/navigation';
import { IndexingService, type IndexState } from './indexing/service';
import { indexingConfiguration } from './indexing/plan';
import { AnalysisService } from './analysis/service';
import { LandscapeView, VIEW_TYPE_LANDSCAPE } from './views/landscape';
import { ExplorerLeafView, VIEW_TYPE_EXPLORER } from './views/explorer';
import { ClearDataModal, ModelModal } from './views/model-modal';
import { LlmNamingModal } from './views/llm-modal';
import { RelatedNotesView, VIEW_TYPE_RELATED } from './views/related';
import { RelationsLeafView, VIEW_TYPE_RELATIONS, type RelationsViewState } from './views/relations';
import { SemanticSearchModal } from './views/search-modal';
import { SemanticSearchView, VIEW_TYPE_SEARCH } from './views/search';
import { moveRelatedPreferences, type RelatedPreference } from './indexing/related-preferences';
import { localSemanticIds } from './explorer/local';
import { SUBMAP_MAX } from './explorer/submap';
import { EditorSuggestions } from './views/editor-suggestions';
import { BASES_VIEW_TYPE, SemanticBasesView } from './views/bases';
import { IndexProgress } from './views/index-progress';
import { performanceDefaults } from './settings/performance';
import { DiscoveryModal } from './views/discovery';
import { StatisticsView, VIEW_TYPE_STATISTICS } from './views/statistics';
import { ResearchView, VIEW_TYPE_RESEARCH } from './views/research';
import { CLIPSTRAL_ID } from './indexing/clipstral-model';
import { mobileIndexNotice } from './indexing/snapshot-watch';
import { isDesktopProvider, PROVIDER_DISCOVER, PROVIDER_OFFER, PROVIDER_WITHDRAW } from './indexing/desktop-provider';
import { createReadApi, READ_API_DISCOVER } from './integration/read-api';

export default class SemanticAtlasPlugin extends Plugin {
	override settings: SemanticAtlasSettings = { ...DEFAULT_SETTINGS };
	/** Settings saved by a newer release: used, never overwritten. */
	settingsReadOnly = false;
	t: Translate = createTranslator('en');
	log: Logger = createLogger(() => this.settings.debug);
	private atlasPromise: Promise<Atlas> | null = null;
	private settingsTab!: SemanticAtlasSettingTab;
	index!: IndexingService;
	analysis!: AnalysisService;
	private statusProgress: IndexProgress | null = null;
	private changeTimers = new Map<string, number>();
	private readonly ribbon = new Map<RibbonAction, HTMLElement>();
	private readonly noteActions = new Map<MarkdownView, HTMLElement>();
	private readonly explorerOrigins = new Map<string, WorkspaceLeaf>();
	private layoutReady = false;
	private navigationLeaf: WorkspaceLeaf | null = null;
	private navigationTransitions = 0;

	override async onload(): Promise<void> {
		this.t = createTranslator(pickLocale(getLanguage()));
		await this.loadSettings();
		this.settingsTab = new SemanticAtlasSettingTab(this.app, this);
		this.addSettingTab(this.settingsTab);
		this.registerView(VIEW_TYPE_RELATIONS, (leaf) => new RelationsLeafView(leaf, this));
		this.addCommand({
			id: 'open-link-graph',
			name: this.t('commands.openGraph'),
			callback: () => void this.openRelations({ local: false }, 'tab'),
		});
		this.addCommand({
			id: 'open-local-link-graph',
			name: this.t('commands.openLocalGraph'),
			callback: () => void this.openRelations({ local: true }, 'sidebar'),
		});
		this.index = new IndexingService(this.app, () => this.settings.index, this.log);
		const events: Events = this.app.workspace;
		this.registerEvent(events.on(PROVIDER_OFFER, (value) => {
			if (!isDesktopProvider(value) || !this.index.registerProvider(value)) return;
			if (this.layoutReady && this.index.allowedHere() && this.settings.index.model === CLIPSTRAL_ID &&
				['off', 'no-model', 'snapshot'].includes(this.index.getState().phase) && value.configured()) void this.index.start();
		}));
		this.registerEvent(events.on(PROVIDER_WITHDRAW, (value) => {
			if (isDesktopProvider(value)) void this.index.withdrawProvider(value);
		}));
		events.trigger(PROVIDER_DISCOVER);
		const basesRegistered = this.registerBasesView(BASES_VIEW_TYPE, {
			name: this.t('bases.viewName'),
			icon: 'network',
			factory: (controller, container) => new SemanticBasesView(controller, container, this),
			options: () => [{
				type: 'file', key: 'source', displayName: this.t('bases.source'),
				placeholder: this.t('bases.chooseSource'), filter: (file) => file.extension === 'md',
			}],
		});
		if (!basesRegistered) this.log.debug('Bases is disabled; the semantic Bases view is not registered');
		this.registerView(VIEW_TYPE_RELATED, (leaf) => new RelatedNotesView(leaf, this));
		this.registerView(VIEW_TYPE_SEARCH, (leaf) => new SemanticSearchView(leaf, this));
		this.registerView(VIEW_TYPE_RESEARCH, (leaf) => new ResearchView(leaf, this));
		this.registerView(VIEW_TYPE_STATISTICS, (leaf) => new StatisticsView(leaf, this));
		this.addCommand({ id: 'open-vault-statistics', name: this.t('stats.command'), callback: () => void this.openStatistics() });
		this.addCommand({ id: 'set-up-semantic-index', name: this.t('commands.setUpIndex'), callback: () => void this.setUpIndex() });
		this.addCommand({
			id: 'search-by-meaning',
			name: this.t('commands.searchByMeaning'),
			callback: () => {
				new SemanticSearchModal(this.app, this.index, this.t).open();
			},
		});
		this.addCommand({ id: 'open-semantic-search', name: this.t('commands.openSearch'), callback: () => void this.openSearch() });
		this.addCommand({ id: 'question-vault', name: this.t('research.command'), callback: () => void this.openResearch() });
		this.addCommand({
			id: 'question-current-note', name: this.t('research.noteCommand'),
			editorCallback: (_editor, info) => { if (info.file) void this.openResearch(info.file); },
		});
		this.addCommand({
			id: 'search-selection-by-meaning',
			name: this.t('commands.searchSelection'),
			editorCheckCallback: (checking, editor) => {
				const selection = editor.getSelection().trim();
				if (!selection) return false;
				if (!checking) void this.openSearch(selection);
				return true;
			},
		});
		this.addCommand({ id: 'open-related-notes', name: this.t('commands.openRelated'), callback: () => void this.openRelated() });
		this.addCommand({
			id: 'related-to-selection',
			name: this.t('commands.relatedSelection'),
			editorCheckCallback: (checking, editor, info) => {
				const text = editor.getSelection().trim();
				const file = info.file;
				if (!text || !file) return false;
				if (!checking) void this.openRelated({ text, path: file.path });
				return true;
			},
		});
		this.addCommand({
			id: 'insert-related-link',
			name: this.t('commands.insertRelatedLink'),
			editorCheckCallback: (checking, editor, info) => {
				const file = info.file;
				if (!file || !this.index.isReady() || !this.index.hasNote(file.path)) return false;
				if (!checking) new EditorSuggestions(this, editor, file).open();
				return true;
			},
		});
		this.addCommand({
			id: 'open-random-close-note',
			name: this.t('commands.randomClose'),
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (!file || !this.index.hasNote(file.path)) return false;
				if (!checking) void this.openRandomClose(file);
				return true;
			},
		});
		this.addCommand({
			id: 'discover-notes',
			name: this.t('discovery.command'),
			callback: () => new DiscoveryModal(this.app, this).open(),
		});
		this.addCommand({
			id: 'pause-indexing',
			name: this.t('commands.pauseIndex'),
			checkCallback: (checking) => {
				if (this.index.getState().phase !== 'indexing') return false;
				if (!checking) this.index.pause();
				return true;
			},
		});
		this.addCommand({
			id: 'resume-indexing',
			name: this.t('commands.resumeIndex'),
			checkCallback: (checking) => {
				if (this.index.getState().phase !== 'paused') return false;
				if (!checking) this.index.resume();
				return true;
			},
		});
		this.registerEvent(events.on(READ_API_DISCOVER, (offer: unknown) => {
			if (typeof offer === 'function') (offer as (api: ReturnType<typeof createReadApi>) => void)(createReadApi(this.index));
		}));
		this.analysis = new AnalysisService({
			app: this.app,
			index: this.index,
			settings: () => this.settings.analysis,
			indexSettings: () => this.settings.index,
			saveNames: async (names) => {
				this.settings.analysis.names = names;
				await this.saveSettings();
			},
			saveJudged: async (judged) => {
				this.settings.analysis.judged = judged;
				await this.saveSettings();
			},
			llm: () => this.settings.llm,
			language: () => pickLocale(getLanguage()),
			log: this.log,
		});
		this.registerView(VIEW_TYPE_LANDSCAPE, (leaf) => new LandscapeView(leaf, this));
		this.addCommand({ id: 'open-landscape', name: this.t('commands.openLandscape'), callback: () => void this.openLandscape() });
		this.registerView(VIEW_TYPE_EXPLORER, (leaf) => new ExplorerLeafView(leaf, this));
		this.navigationLeaf = this.activeNavigationView()?.leaf ?? null;
		this.registerEvent(this.app.workspace.on('active-leaf-change', (leaf) => {
			const previous = this.navigationLeaf;
			this.navigationLeaf = leaf;
			if (!leaf || leaf === previous || this.navigationTransitions) return;
			const note = this.noteInLeaf(previous);
			if (!note) return;
			const type = leaf.getViewState().type;
			if (type !== VIEW_TYPE_EXPLORER && type !== VIEW_TYPE_RELATIONS && type !== VIEW_TYPE_LANDSCAPE) return;
			void leaf.loadIfDeferred().then(() => {
				if (this.navigationLeaf !== leaf) return;
				const view = leaf.view;
				if (view instanceof ExplorerLeafView || view instanceof RelationsLeafView || view instanceof LandscapeView) view.focusNote(note);
			});
		}));
		this.addCommand({ id: 'open-explorer', name: this.t('commands.openExplorer'), callback: () => void this.openExplorer(null) });
		this.createRibbon();
		this.addCommand({
			id: 'open-explorer-here',
			name: this.t('commands.openExplorerHere'),
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (!file || !this.analysis.result()?.notes.has(file.path)) return false;
				if (!checking) void this.openExplorer(file.path);
				return true;
			},
		});
		this.addCommand({
			id: 'return-to-explorer',
			name: this.t('commands.returnExplorer'),
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				const origin = file ? this.explorerOrigin(file.path) : null;
				if (!origin) return false;
				if (!checking) void this.app.workspace.revealLeaf(origin);
				return true;
			},
		});
		this.addCommand({
			id: 'open-local-semantic-graph',
			name: this.t('commands.openLocalExplorer'),
			checkCallback: (checking) => {
				const file = this.app.workspace.getActiveFile();
				if (!file || !this.index.hasNote(file.path) || !this.analysis.result()?.notes.has(file.path)) return false;
				if (!checking) void this.openLocalExplorer(file);
				return true;
			},
		});
		this.registerEvent(this.app.workspace.on('editor-menu', (menu, _editor, info) => {
			const origin = info.file ? this.explorerOrigin(info.file.path) : null;
			if (origin) menu.addItem((item) => item.setTitle(this.t('commands.returnExplorer')).setIcon('orbit').onClick(() => void this.app.workspace.revealLeaf(origin)));
			const file = info.file;
			if (file) menu.addItem((item) => item.setTitle(this.t('research.noteCommand')).setIcon('messages-square').onClick(() => void this.openResearch(file)));
			if (file && this.index.hasNote(file.path) && this.analysis.result()?.notes.has(file.path)) {
				menu.addItem((item) => item.setTitle(this.t('commands.openLocalExplorer')).setIcon('orbit').onClick(() => void this.openLocalExplorer(file)));
			}
		}));
		this.registerEvent(this.app.workspace.on('file-menu', (menu, file) => {
			if (file instanceof TFile && file.extension === 'md') menu.addItem((item) => item.setTitle(this.t('research.noteCommand')).setIcon('messages-square').onClick(() => void this.openResearch(file)));
		}));
		this.registerEvent(this.app.workspace.on('layout-change', () => this.updateNoteActions()));
		this.registerEvent(this.app.workspace.on('file-open', () => this.updateNoteActions()));
		this.register(() => { for (const action of this.noteActions.values()) action.remove(); this.noteActions.clear(); });
		this.addCommand({
			id: 'name-clusters-with-llm',
			name: this.t('commands.nameWithLlm'),
			checkCallback: (checking) => {
				if (this.settings.llm.provider === 'off' || !this.analysis.namingRequest()) return false;
				if (!checking) this.nameWithLlm();
				return true;
			},
		});
		this.addCommand({
			id: 'update-analysis',
			name: this.t('commands.updateAnalysis'),
			checkCallback: (checking) => {
				if (!this.index.isReady()) return false;
				if (!checking) void this.analysis.run();
				return true;
			},
		});
		this.addCommand({ id: 'clear-all-data', name: this.t('commands.clearData'), callback: () => this.confirmClearData() });

		if (!Platform.isMobile) {
			const statusBar = this.addStatusBarItem();
			statusBar.addClass('semantic-atlas-status');
			this.statusProgress = new IndexProgress(statusBar, this.t);
		}
		this.register(
			this.index.onChange((s) => {
				this.showStatus(s);
				this.analysis.indexChanged();
			}),
		);

		// Start-up work waits for the layout, and 'create' fires for every file while loading.
		this.app.workspace.onLayoutReady(() => {
			this.layoutReady = true;
			this.updateNoteActions();
			void this.index.start();
			this.registerEvent(this.app.metadataCache.on('changed', (file) => this.onNoteChanged(file)));
			this.registerEvent(
				this.app.vault.on('rename', (file, oldPath) => {
					const origin = this.explorerOrigins.get(oldPath);
					if (origin) {
						this.explorerOrigins.delete(oldPath);
						this.explorerOrigins.set(file.path, origin);
					}
					void this.index.remove(oldPath);
					void this.moveJudged(oldPath, file.path);
					this.moveRelatedPreferences(oldPath, file.path);
					if (file instanceof TFile) this.onNoteChanged(file);
				}),
			);
			// The analysis shared by the computer: taken at once when it matches the snapshot in use.
			this.index.onSharedAnalysis = () => void this.analysis.run(true);
			// A snapshot shared by another device may arrive after start-up (sync, copy).
			this.registerEvent(this.app.vault.on('create', (file) => this.index.onVaultFile(file.path)));
			this.registerEvent(this.app.vault.on('modify', (file) => this.index.onVaultFile(file.path)));
			this.registerEvent(
				this.app.vault.on('delete', (file) => {
					this.explorerOrigins.delete(file.path);
					void this.index.remove(file.path);
					void this.moveJudged(file.path, null);
					this.moveRelatedPreferences(file.path, null);
				}),
			);
		});
		this.log.debug('loaded');
	}

	override onunload(): void {
		this.layoutReady = false;
		for (const timer of this.changeTimers.values()) window.clearTimeout(timer);
		this.changeTimers.clear();
		this.analysis.stop();
		void this.index.stop();
		this.log.debug('unloaded');
	}

	/** Re-embeds a note two seconds after its last change. */
	private onNoteChanged(file: TFile): void {
		if (file.extension !== 'md') return;
		const previous = this.changeTimers.get(file.path);
		if (previous !== undefined) window.clearTimeout(previous);
		this.changeTimers.set(
			file.path,
			window.setTimeout(() => {
				this.changeTimers.delete(file.path);
				this.index.enqueue(file.path);
			}, 2000),
		);
	}

	private showStatus(s: IndexState): void {
		this.statusProgress?.update(s);
		const busy = ['loading', 'scanning', 'downloading', 'indexing'].includes(s.phase);
		for (const [action, element] of this.ribbon) {
			element.classList.toggle('semantic-atlas-ribbon-busy', busy);
			element.setAttribute('aria-label', this.t(`settings.ribbon.${action}`) + (busy ? ` — ${this.t('index.busy')}` : ''));
		}
	}

	/** Turns the index on, asking before the model is downloaded. */
	async setUpIndex(): Promise<void> {
		if (Platform.isMobile && !this.settings.index.onMobile) {
			const notice = mobileIndexNotice(this.index.snapshotStatus());
			new Notice(this.t(notice.key, notice.params), 10_000);
			return;
		}
		const enable = async (): Promise<void> => {
			if (!this.settings.index.enabled) {
				this.settings.index.enabled = true;
				await this.saveSettings();
			}
		};
		await this.index.useChosenModel();
		if (await this.index.hasModel()) {
			await enable();
			await this.index.start();
			return;
		}
		if (this.index.model.id === CLIPSTRAL_ID) this.configureClipstral();
		else new ModelModal(this.app, this.index, this.t, enable).open();
	}

	configureClipstral(): void {
		if (Platform.isMobile || this.settingsReadOnly) return;
		const provider = this.index.provider();
		if (!provider) {
			new Notice(this.t('clipstral.needDesktop'));
			return;
		}
		provider.configure(async () => {
			if (!this.layoutReady || this.index.provider() !== provider || this.settings.index.model !== CLIPSTRAL_ID) {
				throw new Error(this.t('clipstral.needDesktop'));
			}
			await this.index.useChosenModel();
			this.settings.index.enabled = true;
			await this.saveSettings();
			await this.index.start();
			const state = this.index.getState();
			if (state.phase === 'error') throw new Error(state.message);
			if (state.phase === 'no-model') throw new Error(this.t('clipstral.needDesktop'));
		});
	}

	confirmClearData(): void {
		new ClearDataModal(this.app, this.t, this.index.model.totalBytes, async (models) => {
			this.settings.index.enabled = false;
			await this.saveSettings();
			await this.index.clearAll(models);
			this.analysis.reset();
		}, this.settings.index.model === CLIPSTRAL_ID).open();
	}

	async openRelated(selection?: { text: string; path: string }): Promise<void> {
		const { workspace } = this.app;
		const leaf = workspace.getLeavesOfType(VIEW_TYPE_RELATED)[0] ?? workspace.getRightLeaf(false);
		if (!leaf) return;
		if (leaf.view.getViewType() !== VIEW_TYPE_RELATED) await leaf.setViewState({ type: VIEW_TYPE_RELATED, active: true });
		if (selection && leaf.view instanceof RelatedNotesView) await leaf.view.setSourceSelection(selection.text, selection.path);
		await workspace.revealLeaf(leaf);
	}

	async openSearch(query?: string): Promise<void> {
		const { workspace } = this.app;
		const leaf = workspace.getLeavesOfType(VIEW_TYPE_SEARCH)[0] ?? workspace.getRightLeaf(false);
		if (!leaf) return;
		if (leaf.view.getViewType() !== VIEW_TYPE_SEARCH) await leaf.setViewState({ type: VIEW_TYPE_SEARCH, active: true });
		if (query !== undefined && leaf.view instanceof SemanticSearchView) leaf.view.setQuery(query);
		await workspace.revealLeaf(leaf);
	}

	private updateNoteActions(): void {
		const open = new Set<MarkdownView>();
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			if (!(leaf.view instanceof MarkdownView)) continue;
			const view = leaf.view;
			open.add(view);
			if (this.noteActions.has(view)) continue;
			const action = view.addAction('messages-square', this.t('research.noteCommand'), () => {
				if (view.file) void this.openResearch(view.file);
			});
			this.noteActions.set(view, action);
		}
		for (const [view, action] of this.noteActions) if (!open.has(view)) { action.remove(); this.noteActions.delete(view); }
	}

	async openResearch(file?: TFile): Promise<void> {
		const { workspace } = this.app;
		const existing = workspace.getLeavesOfType(VIEW_TYPE_RESEARCH)[0];
		if (existing) await existing.loadIfDeferred();
		// A view left over from an older plugin instance cannot accept this instance's note context.
		const leaf = existing?.view instanceof ResearchView ? existing : workspace.getLeaf('tab');
		if (!(leaf.view instanceof ResearchView)) await leaf.setViewState({ type: VIEW_TYPE_RESEARCH, active: true });
		if (leaf.view instanceof ResearchView) leaf.view.setNoteContext(file?.path ?? null);
		await workspace.revealLeaf(leaf);
	}

	refreshInterestAxisViews(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_LANDSCAPE)) {
			if (leaf.view instanceof LandscapeView) leaf.view.refreshInterestAxes();
		}
	}

	async openInterestAxisSettings(): Promise<void> {
		const opened = await openPluginSettings(this.app, this.manifest.id, () => this.settingsTab.focusInterestAxes());
		if (!opened) new Notice(this.t('axes.openSettingsFallback', { path: `Semantic Atlas → ${this.t('settings.analysisHeading')} → ${this.t('settings.axes.name')}` }));
	}

	async openStatistics(): Promise<void> {
		const { workspace } = this.app;
		const leaf = workspace.getLeavesOfType(VIEW_TYPE_STATISTICS)[0] ?? workspace.getLeaf('tab');
		if (leaf.view.getViewType() !== VIEW_TYPE_STATISTICS) await leaf.setViewState({ type: VIEW_TYPE_STATISTICS, active: true });
		await workspace.revealLeaf(leaf);
	}

	setRelatedPreferences(preferences: RelatedPreference[]): boolean {
		if (this.settingsReadOnly) {
			new Notice(this.t('related.readOnly'));
			return false;
		}
		this.settings.relatedPreferences = preferences;
		void this.saveSettings().catch((error: unknown) => {
			this.log.error('saving related note preferences', error);
			new Notice(this.t('related.saveError'));
		});
		this.refreshRelatedViews();
		return true;
	}

	private refreshRelatedViews(): void {
		for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_RELATED)) {
			if (leaf.view instanceof RelatedNotesView) leaf.view.refreshPreferences();
		}
	}

	private moveRelatedPreferences(oldPath: string, newPath: string | null): void {
		const previous = this.settings.relatedPreferences;
		const updated = moveRelatedPreferences(previous, oldPath, newPath);
		if (JSON.stringify(previous) !== JSON.stringify(updated)) this.setRelatedPreferences(updated);
	}

	/** Asks before sending the cluster titles to the language model, then shows the proposals. */
	nameWithLlm(): void {
		new LlmNamingModal(this.app, this).open();
	}

	private noteInLeaf(leaf: WorkspaceLeaf | null): string | null {
		const view = leaf?.view;
		if (view instanceof MarkdownView) return view.file?.path ?? null;
		if (view instanceof ExplorerLeafView || view instanceof RelationsLeafView || view instanceof LandscapeView) return view.selectedNote();
		return null;
	}

	private activeNavigationView(): MarkdownView | ExplorerLeafView | RelationsLeafView | LandscapeView | null {
		const workspace = this.app.workspace;
		return workspace.getActiveViewOfType(MarkdownView) ?? workspace.getActiveViewOfType(ExplorerLeafView) ??
			workspace.getActiveViewOfType(RelationsLeafView) ?? workspace.getActiveViewOfType(LandscapeView);
	}

	private async navigate(action: () => Promise<void>): Promise<void> {
		this.navigationTransitions++;
		try { await action(); } finally { this.navigationTransitions--; }
	}

	/** The active graph selection takes precedence over Obsidian's last active note. */
	private currentNote(): string | null {
		const view = this.activeNavigationView();
		if (view instanceof ExplorerLeafView || view instanceof RelationsLeafView || view instanceof LandscapeView) {
			const selected = view.selectedNote();
			if (selected) return selected;
		}
		return this.app.workspace.getActiveFile()?.path ?? null;
	}

	isNoteOpen(path: string): boolean {
		return this.app.workspace.getLeavesOfType('markdown').some((leaf) => {
			if (leaf.view instanceof MarkdownView) return leaf.view.file?.path === path;
			const state: unknown = leaf.getViewState().state;
			return typeof state === 'object' && state !== null && 'file' in state && state.file === path;
		});
	}

	/** Opens the unified landscape map, optionally centred on a note. */
	async openExplorer(focus: string | null, suggestions = false): Promise<void> {
		const { workspace } = this.app;
		const target = focus ?? this.currentNote();
		await this.navigate(async () => {
			const leaf = workspace.getLeavesOfType(VIEW_TYPE_LANDSCAPE)[0] ?? workspace.getLeaf('tab');
			await leaf.loadIfDeferred();
			if (leaf.view.getViewType() !== VIEW_TYPE_LANDSCAPE) await leaf.setViewState({ type: VIEW_TYPE_LANDSCAPE, active: true });
			if (leaf.view instanceof LandscapeView) {
				leaf.view.openMap();
				if (target) leaf.view.focusNote(target);
				if (suggestions) leaf.view.showSuggestions();
			}
			await workspace.revealLeaf(leaf);
			workspace.setActiveLeaf(leaf, { focus: true });
		});
	}

	async openLocalExplorer(file: TFile): Promise<void> {
		const id = file.path;
		const original = this.analysis.result();
		if (!this.index.hasNote(id) || !original || !original.notes.has(id)) {
			new Notice(this.t('explorer.localUnavailable'));
			return;
		}
		const ids = localSemanticIds(id, this.index.related(id, 19).map((hit) => hit.id), original.notes);
		if (ids.length < 10) {
			new Notice(this.t('explorer.submap.tooFew', { count: ids.length, min: 10, max: SUBMAP_MAX }));
			return;
		}
		const notice = new Notice(this.t('explorer.submap.computing', { count: ids.length }), 0);
		try {
			const sub = await this.analysis.analyseSubset(ids);
			if (this.analysis.result() !== original || file.path !== id || this.app.vault.getFileByPath(id) !== file || !this.index.hasNote(id)) {
				new Notice(this.t('explorer.submapChanged'));
				return;
			}
			if (sub.skipped || !sub.notes.has(id)) {
				new Notice(this.t('explorer.localUnavailable'));
				return;
			}
			const leaf = this.app.workspace.getLeaf('tab');
			await leaf.setViewState({ type: VIEW_TYPE_EXPLORER, active: true });
			if (!(leaf.view instanceof ExplorerLeafView) || !leaf.view.openLocalResult(original, sub, id)) {
				leaf.detach();
				new Notice(this.t('explorer.submapChanged'));
				return;
			}
			await this.app.workspace.revealLeaf(leaf);
		} catch (error) {
			this.log.error('open local semantic graph', error);
			new Notice(this.t('landscape.error', { message: error instanceof Error ? error.message : String(error) }));
		} finally {
			notice.hide();
		}
	}

	rememberExplorerOrigin(path: string, leaf: WorkspaceLeaf): void {
		this.explorerOrigins.set(path, leaf);
	}

	private explorerOrigin(path: string): WorkspaceLeaf | null {
		const leaf = this.explorerOrigins.get(path);
		if (!leaf) return null;
		if (this.app.workspace.getLeavesOfType(VIEW_TYPE_EXPLORER).includes(leaf) || this.app.workspace.getLeavesOfType(VIEW_TYPE_LANDSCAPE).includes(leaf)) return leaf;
		this.explorerOrigins.delete(path);
		return null;
	}

	private createRibbon(): void {
		const icons: Record<RibbonAction, string> = {
			menu: 'orbit', explorer: 'orbit', localExplorer: 'scan-eye', graph: 'git-fork', localGraph: 'network',
			landscape: 'map', search: 'search', related: 'link', research: 'messages-square',
		};
		const open = (action: Exclude<RibbonAction, 'menu'>): void => {
			switch (action) {
				case 'explorer': void this.openExplorer(null); break;
				case 'localExplorer': {
					const file = this.app.workspace.getActiveFile();
					if (file) void this.openLocalExplorer(file);
					else new Notice(this.t('relations.noActiveNote'));
					break;
				}
				case 'graph': void this.openRelations({ local: false }, 'tab'); break;
				case 'localGraph': void this.openRelations({ local: true }, 'sidebar'); break;
				case 'landscape': void this.openLandscape(); break;
				case 'search': void this.openSearch(); break;
				case 'research': void this.openResearch(); break;
				case 'related': void this.openRelated(); break;
			}
		};
		for (const action of RIBBON_ACTIONS) {
			const element = this.addRibbonIcon(icons[action], this.t(`settings.ribbon.${action}`), (event) => {
				if (action !== 'menu') {
					open(action);
					return;
				}
				const menu = new Menu();
				for (const item of RIBBON_ACTIONS) {
					if (item === 'menu') continue;
					menu.addItem((entry) => entry.setTitle(this.t(`settings.ribbon.${item}`)).setIcon(icons[item]).onClick(() => open(item)));
				}
				if (event.detail === 0) {
					const rect = element.getBoundingClientRect();
					menu.showAtPosition({ x: rect.right, y: rect.top });
				} else menu.showAtMouseEvent(event);
			});
			this.ribbon.set(action, element);
		}
		this.updateRibbonVisibility();
	}

	updateRibbonVisibility(): void {
		for (const [action, element] of this.ribbon) element.toggle(this.settings.ribbon[action]);
	}

	update3dWidgetVisibility(): void {
		for (const leaf of [...this.app.workspace.getLeavesOfType(VIEW_TYPE_EXPLORER), ...this.app.workspace.getLeavesOfType(VIEW_TYPE_LANDSCAPE)]) {
			if (leaf.view instanceof ExplorerLeafView || leaf.view instanceof LandscapeView) leaf.view.update3dWidgetVisibility();
		}
	}

	/** Keeps the judged suggestions in step with renamed and deleted notes. */
	private async moveJudged(oldPath: string, newPath: string | null): Promise<void> {
		const before = this.settings.analysis.judged;
		const after = before
			.filter((j) => newPath !== null || (j.a !== oldPath && j.b !== oldPath))
			.map((j) => {
				const a = j.a === oldPath ? newPath! : j.a;
				const b = j.b === oldPath ? newPath! : j.b;
				return a <= b ? { a, b, verdict: j.verdict } : { a: b, b: a, verdict: j.verdict };
			});
		if (JSON.stringify(after) === JSON.stringify(before)) return;
		this.settings.analysis.judged = after;
		await this.saveSettings();
	}

	async openLandscape(): Promise<void> {
		const { workspace } = this.app;
		const focus = this.currentNote();
		await this.navigate(async () => {
			const leaf = workspace.getLeavesOfType(VIEW_TYPE_LANDSCAPE)[0] ?? workspace.getLeaf('tab');
			await leaf.loadIfDeferred();
			if (leaf.view.getViewType() !== VIEW_TYPE_LANDSCAPE) await leaf.setViewState({ type: VIEW_TYPE_LANDSCAPE, active: true });
			if (focus && leaf.view instanceof LandscapeView) leaf.view.focusNote(focus);
			await workspace.revealLeaf(leaf);
			workspace.setActiveLeaf(leaf, { focus: true });
		});
	}

	private async openRandomClose(file: TFile): Promise<void> {
		const hits = this.index.related(file.path, 10);
		const pick = hits[Math.floor(Math.random() * hits.length)];
		const target = pick ? this.app.vault.getFileByPath(pick.id) : null;
		if (target instanceof TFile) await this.app.workspace.getLeaf(false).openFile(target);
		else new Notice(this.t('random.none'));
	}

	/** The compute engine, loaded on first use (not at start-up). */
	atlas(): Promise<Atlas> {
		this.atlasPromise ??= createAtlas(engineWasm).catch((error: unknown) => {
			this.atlasPromise = null;
			throw error;
		});
		return this.atlasPromise;
	}

	/** Reveals an existing link graph in the same mode, or opens one. */
	async openRelations(state: Partial<RelationsViewState>, where: 'tab' | 'sidebar', focus?: string | null): Promise<void> {
		const { workspace } = this.app;
		const target = focus ?? this.currentNote();
		await this.navigate(async () => {
			const existing = workspace.getLeavesOfType(VIEW_TYPE_RELATIONS).find((leaf) => {
				const view = leaf.getViewState().state as Partial<RelationsViewState> | undefined;
				return (view?.local ?? false) === (state.local ?? false);
			});
			const leaf: WorkspaceLeaf | null = existing ?? (where === 'tab' ? workspace.getLeaf('tab') : workspace.getRightLeaf(false));
			if (!leaf) return;
			await leaf.loadIfDeferred();
			if (!existing) await leaf.setViewState({ type: VIEW_TYPE_RELATIONS, active: true, state });
			if (target && leaf.view instanceof RelationsLeafView) leaf.view.focusNote(target);
			await workspace.revealLeaf(leaf);
			workspace.setActiveLeaf(leaf, { focus: true });
		});
	}

	/** Called by Obsidian when data.json changed on disk, for example after a sync. */
	override async onExternalSettingsChange(): Promise<void> {
		const previousConfiguration = indexingConfiguration(this.settings.index);
		const previousCentring = this.settings.index.centring;
		const previousAxes = JSON.stringify(this.settings.analysis.axes);
		const device = { mobile: Platform.isMobile, cores: navigator.hardwareConcurrency, sharedMemory: typeof SharedArrayBuffer !== 'undefined' };
		const previousThreads = performanceDefaults(this.settings.index.performance, this.settings.index.threads, device).threads;
		await this.loadSettings();
		if (previousConfiguration !== indexingConfiguration(this.settings.index)) this.index.restartForConfiguration();
		else if (previousThreads !== performanceDefaults(this.settings.index.performance, this.settings.index.threads, device).threads) this.index.restartForPerformance();
		if (previousCentring !== this.settings.index.centring) {
			this.analysis.reset();
			this.index.centringChanged();
		}
		if (previousAxes !== JSON.stringify(this.settings.analysis.axes)) this.refreshInterestAxisViews();
		this.updateRibbonVisibility();
		this.update3dWidgetVisibility();
		this.refreshRelatedViews();
	}

	async loadSettings(): Promise<void> {
		const { settings, changed, readOnly } = migrateSettings(await this.loadData());
		this.settings = settings;
		this.settingsReadOnly = readOnly;
		if (changed && !readOnly) await this.saveData(this.settings);
	}

	async saveSettings(): Promise<void> {
		if (this.settingsReadOnly) return;
		await this.saveData(this.settings);
	}
}
