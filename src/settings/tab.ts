import { App, Notice, Platform, PluginSettingTab, SecretComponent, Setting, requestUrl, type SettingDefinition, type SettingDefinitionBase, type SettingDefinitionItem, type SettingDefinitionList } from 'obsidian';
import { DEFAULT_MODEL, MODELS, type ModelSpec } from '@semanticatlas/core';
import { threadsFor } from '../indexing/threads';
import { snapshotWarnings } from '../indexing/snapshot-watch';
import { PERFORMANCE_PRESETS, performanceDefaults } from './performance';
import { GRAPH_KEY_OPTIONS, type GraphKeys } from '../views/graph-keyboard';
import type SemanticAtlasPlugin from '../main';
import { RIBBON_ACTIONS, type AnalysisSettings, type Axis, type DateSource, type IndexSettings, type LlmProvider, type LlmSettings } from './schema';
import type { IndexState } from '../indexing/service';
import { IndexProgress } from '../views/index-progress';
import { LlmTestError, testLlm } from '../llm/test-connection';
import { CLIPSTRAL_ID } from '../indexing/clipstral-model';

const lines = (text: string): string[] =>
	text
		.split('\n')
		.map((l) => l.trim())
		.filter(Boolean);

/** Options of a row besides its name, description and rendering. */
type RowOptions = Pick<SettingDefinitionBase, 'visible' | 'searchable' | 'aliases'>;

/**
 * The plugin settings, declared for Obsidian 1.13 and later: each row has its name and description
 * (so Obsidian's settings search finds it) and draws its own controls. A change that alters the
 * rows (a provider chosen, an axis added) calls `update()`, which redraws the tab.
 */
export class SemanticAtlasSettingTab extends PluginSettingTab {
	private axesChanged = false;
	constructor(
		app: App,
		private readonly plugin: SemanticAtlasPlugin,
	) {
		super(app, plugin);
	}

	override getSettingDefinitions(): SettingDefinitionItem[] {
		const t = this.plugin.t;
		const items: SettingDefinitionItem[] = [];
		if (this.plugin.settingsReadOnly) {
			items.push(this.row(t('settings.readOnly'), undefined, (s) => { s.settingEl.addClass('semantic-atlas-warning'); }, { searchable: false }));
		}
		items.push({ type: 'group', items: this.generalRows() });
		items.push({ type: 'group', heading: t('settings.indexHeading'), items: this.indexRows() });
		items.push({ type: 'group', heading: t('settings.ribbon.heading'), items: this.ribbonRows() });
		items.push({ type: 'group', heading: t('settings.graphKeys.heading'), items: this.graphKeyRows() });
		items.push({ type: 'group', heading: t('settings.analysisHeading'), items: this.analysisRows() });
		items.push(this.axesList());
		items.push({ type: 'group', heading: t('settings.llmHeading'), items: this.llmRows() });
		return items;
	}

	override hide(): void {
		if (this.axesChanged) {
			this.axesChanged = false;
			this.plugin.refreshInterestAxisViews();
		}
		super.hide();
	}

	/** Focus the interest-axis section once Obsidian has mounted the settings tab. */
	async focusInterestAxes(): Promise<boolean> {
		const win = this.containerEl.ownerDocument.defaultView;
		if (!win) return false;
		await new Promise<void>((resolve) => win.requestAnimationFrame(() => resolve()));
		const anchor = this.containerEl.querySelector<HTMLElement>('.semantic-atlas-axis-settings-anchor');
		if (!anchor?.isConnected || anchor.getClientRects().length === 0) return false;
		anchor.scrollIntoView({ block: 'center' });
		anchor.focus({ preventScroll: true });
		return anchor.ownerDocument.activeElement === anchor;
	}

	/** A row named and described for the search, drawn by `render`. */
	private row(name: string, desc: string | undefined, render: (setting: Setting) => unknown, options: RowOptions = {}): SettingDefinition {
		return {
			name,
			...(desc !== undefined ? { desc } : {}),
			...options,
			render: (setting) => {
				setting.setName(name);
				if (desc !== undefined) setting.setDesc(desc);
				// A returned function is the row's cleanup (e.g. an unsubscription); other results are ignored.
				const result = render(setting);
				return typeof result === 'function' ? (result as () => void) : undefined;
			},
		};
	}

	private generalRows(): SettingDefinition[] {
		const t = this.plugin.t;
		const plugin = this.plugin;
		return [
			this.row(t('settings.debug.name'), t('settings.debug.desc'), (s) => s.addToggle((toggle) => toggle
				.setValue(plugin.settings.debug)
				.setDisabled(plugin.settingsReadOnly)
				.onChange(async (value) => {
					plugin.settings.debug = value;
					await plugin.saveSettings();
				}))),
			this.row(t('settings.show3dWidget.name'), t('settings.show3dWidget.desc'), (s) => s.addToggle((toggle) => toggle
				.setValue(plugin.settings.show3dWidget)
				.setDisabled(plugin.settingsReadOnly)
				.onChange(async (value) => {
					plugin.settings.show3dWidget = value;
					plugin.update3dWidgetVisibility();
					await plugin.saveSettings();
				}))),
		];
	}

	private ribbonRows(): SettingDefinition[] {
		const t = this.plugin.t;
		const plugin = this.plugin;
		return RIBBON_ACTIONS.map((action) => this.row(t(`settings.ribbon.${action}`), undefined, (s) => s.addToggle((toggle) => toggle
			.setValue(plugin.settings.ribbon[action])
			.setDisabled(plugin.settingsReadOnly)
			.onChange(async (value) => {
				plugin.settings.ribbon = { ...plugin.settings.ribbon, [action]: value };
				plugin.updateRibbonVisibility();
				await plugin.saveSettings();
			}))));
	}

	private graphKeyRows(): SettingDefinition[] {
		const t = this.plugin.t;
		const plugin = this.plugin;
		return (['previous', 'next'] as const).map((key) => {
			const other: keyof GraphKeys = key === 'previous' ? 'next' : 'previous';
			return this.row(t(`settings.graphKeys.${key}`), t('settings.graphKeys.desc'), (s) => s.addDropdown((dropdown) => {
				for (const letter of GRAPH_KEY_OPTIONS) dropdown.addOption(letter, letter.toUpperCase());
				dropdown.setValue(plugin.settings.graphKeys[key]).setDisabled(plugin.settingsReadOnly).onChange(async (value) => {
					if (value === plugin.settings.graphKeys[other]) {
						dropdown.setValue(plugin.settings.graphKeys[key]);
						new Notice(t('settings.graphKeys.distinct'));
						return;
					}
					plugin.settings.graphKeys = { ...plugin.settings.graphKeys, [key]: value };
					await plugin.saveSettings();
				});
			}));
		});
	}

	private llmRows(): SettingDefinition[] {
		const t = this.plugin.t;
		const plugin = this.plugin;
		const readOnly = plugin.settingsReadOnly;
		const update = async (patch: Partial<LlmSettings>): Promise<void> => {
			plugin.settings.llm = { ...plugin.settings.llm, ...patch };
			await plugin.saveSettings();
		};
		const on = { visible: () => plugin.settings.llm.provider !== 'off' };
		return [
			this.row(t('settings.llm.provider.name'), `${t('settings.llm.intro')} ${t('settings.llm.provider.desc')}`, (s) => s.addDropdown((dropdown) => {
				for (const p of ['off', 'openai', 'anthropic', 'ollama'] as LlmProvider[]) dropdown.addOption(p, t(`settings.llm.provider.${p}`));
				dropdown
					.setValue(plugin.settings.llm.provider)
					.setDisabled(readOnly)
					.onChange(async (value) => {
						const provider = value as LlmProvider;
						const previous = plugin.settings.llm.baseUrl;
						const defaultUrls = ['', 'http://localhost:11434', 'https://api.anthropic.com/v1', 'https://api.openai.com/v1'];
						const baseUrl = defaultUrls.includes(previous) ? (provider === 'ollama' ? 'http://localhost:11434' : provider === 'anthropic' ? 'https://api.anthropic.com/v1' : provider === 'openai' ? 'https://api.openai.com/v1' : '') : previous;
						await update({ provider, baseUrl, secretId: provider === plugin.settings.llm.provider ? plugin.settings.llm.secretId : '' });
						this.update();
					});
			})),
			this.row(t('settings.llm.url.name'), undefined, (s) => {
				s.setDesc(t(plugin.settings.llm.provider === 'ollama' ? 'settings.llm.url.ollama' : 'settings.llm.url.openai'));
				s.addText((text) => {
					text.setValue(plugin.settings.llm.baseUrl).setDisabled(readOnly);
					text.inputEl.addEventListener('blur', () => void update({ baseUrl: text.getValue().trim() }));
				});
			}, on),
			this.row(t('settings.llm.model.name'), t('settings.llm.model.desc'), (s) => s.addText((text) => {
				text.setValue(plugin.settings.llm.model).setDisabled(readOnly);
				text.inputEl.addEventListener('blur', () => void update({ model: text.getValue().trim() }));
			}), on),
			this.row(t('settings.llm.key.name'), t('settings.llm.key.desc'), (s) => s.addComponent((c) =>
				new SecretComponent(this.app, c).setValue(plugin.settings.llm.secretId).onChange((id) => {
					if (!readOnly) void update({ secretId: id ?? '' });
				})), on),
			this.row(t('research.webKey'), t('research.webKeyDesc'), (s) => s.addComponent((c) =>
				new SecretComponent(this.app, c).setValue(plugin.settings.webSearchSecretId).onChange((id) => {
					if (readOnly) return;
					plugin.settings.webSearchSecretId = id ?? '';
					void plugin.saveSettings();
				})), on),
			this.row(t('settings.llm.test.name'), t('settings.llm.test.desc'), (s) => {
				const status = s.descEl.createDiv({ attr: { 'aria-live': 'polite' } });
				s.addButton((button) => button.setButtonText(t('settings.llm.test.button')).onClick(async () => {
					const settings = { ...plugin.settings.llm };
					button.setDisabled(true);
					status.setText(t('settings.llm.test.waiting'));
					try {
						const key = settings.secretId ? this.app.secretStorage.getSecret(settings.secretId) : null;
						await testLlm(settings, key, (request) => requestUrl({ ...request, throw: false }));
						status.setText(t(JSON.stringify(settings) === JSON.stringify(plugin.settings.llm) ? 'settings.llm.test.success' : 'settings.llm.test.changed'));
					} catch (error) {
						if (JSON.stringify(settings) !== JSON.stringify(plugin.settings.llm)) {
							status.setText(t('settings.llm.test.changed'));
						} else if (error instanceof LlmTestError && error.reason === 'http') {
							status.setText(t('settings.llm.test.http', { status: error.status ?? 0 }));
						} else {
							const reason = error instanceof LlmTestError ? error.reason : 'network';
							status.setText(t(`settings.llm.test.${reason}`));
						}
					} finally {
						button.setDisabled(false);
					}
				}));
			}, on),
		];
	}

	/** Saves a change of the analysis settings; `rerun` redoes the analysis soon. */
	private async updateAnalysis(patch: Partial<AnalysisSettings>, rerun: boolean): Promise<void> {
		const plugin = this.plugin;
		plugin.settings.analysis = { ...plugin.settings.analysis, ...patch };
		await plugin.saveSettings();
		if (rerun && plugin.index.isReady()) plugin.analysis.schedule(1000);
	}

	private analysisRows(): SettingDefinition[] {
		const t = this.plugin.t;
		const plugin = this.plugin;
		const readOnly = plugin.settingsReadOnly;
		return [
			this.row(t('settings.state.name'), undefined, (s) => {
				const clusters = plugin.analysis.result()?.clusters.length ?? 0;
				s.setDesc(t(`state.analysis.${plugin.analysis.getState().phase}`, { clusters }));
			}, { searchable: false }),
			this.row(t('settings.resolution.name'), t('settings.resolution.desc'), (s) => s.addSlider((slider) => slider
				.setLimits(0.2, 5, 0.1)
				.setValue(plugin.settings.analysis.resolution)
				.setDisabled(readOnly)
				.onChange(async (value) => {
					await this.updateAnalysis({ resolution: value }, true);
				}))),
			this.row(t('settings.dateSource.name'), t('settings.dateSource.desc'), (s) => s.addDropdown((dropdown) => {
				for (const source of ['modified', 'created', 'property'] as DateSource[]) dropdown.addOption(source, t(`settings.dateSource.${source}`));
				dropdown
					.setValue(plugin.settings.analysis.dateSource)
					.setDisabled(readOnly)
					.onChange(async (value) => {
						await this.updateAnalysis({ dateSource: value as DateSource }, false);
						this.update();
					});
			})),
			this.row(t('settings.dateProperty.name'), t('settings.dateProperty.desc'), (s) => s.addText((text) => {
				text.setValue(plugin.settings.index.dateProperty).setDisabled(readOnly);
				text.inputEl.addEventListener('blur', () => {
					plugin.settings.index = { ...plugin.settings.index, dateProperty: text.getValue().trim() };
					void plugin.saveSettings();
				});
			}), { visible: () => plugin.settings.analysis.dateSource === 'property' }),
			this.row(t('settings.axes.name'), t('settings.axes.desc'), (s) => {
				s.setClass('semantic-atlas-axis-settings-anchor');
				s.settingEl.tabIndex = -1;
			}),
		];
	}

	/** The interest axes, a list the user edits, adds to and removes from. */
	private axesList(): SettingDefinitionList {
		const t = this.plugin.t;
		const plugin = this.plugin;
		const readOnly = plugin.settingsReadOnly;
		const saveAxes = async (next: Axis[]): Promise<void> => {
			this.axesChanged = true;
			await this.updateAnalysis({ axes: next }, false);
		};
		const items = plugin.settings.analysis.axes.map((axis, i): SettingDefinition => ({
			name: axis.name || t('settings.axes.axisName'),
			searchable: false,
			render: (s) => {
				s.setName('');
				s.setClass('semantic-atlas-axis-setting');
				s.addText((text) => {
					text.setPlaceholder(t('settings.axes.axisName')).setValue(axis.name).setDisabled(readOnly);
					text.inputEl.setAttribute('aria-label', t('settings.axes.axisName'));
					text.inputEl.addEventListener('blur', () => {
						void saveAxes(plugin.settings.analysis.axes.map((x, j) => (j === i ? { ...x, name: text.getValue().trim() } : x)));
					});
				});
				s.addTextArea((area) => {
					area.setPlaceholder(t('settings.axes.axisDesc')).setValue(axis.description).setDisabled(readOnly);
					area.inputEl.setAttribute('aria-label', t('settings.axes.axisDesc'));
					area.inputEl.addEventListener('blur', () => {
						void saveAxes(plugin.settings.analysis.axes.map((x, j) => (j === i ? { ...x, description: area.getValue().trim() } : x)));
					});
				});
			},
		}));
		const list: SettingDefinitionList = { type: 'list', cls: 'semantic-atlas-axes-list', emptyState: t('settings.axes.empty'), items };
		if (readOnly) return list;
		return {
			...list,
			onDelete: (index) => void saveAxes(plugin.settings.analysis.axes.filter((_, j) => j !== index)).then(() => this.update()),
			addItem: { name: t('settings.axes.add'), action: () => void saveAxes([...plugin.settings.analysis.axes, { name: '', description: '' }]).then(() => this.update()) },
		};
	}

	/** Saves a change of the index settings; `restart` rebuilds what depends on it. */
	private async updateIndex(patch: Partial<IndexSettings>, restart: boolean): Promise<void> {
		const plugin = this.plugin;
		plugin.settings.index = { ...plugin.settings.index, ...patch };
		if (patch.centring !== undefined) {
			plugin.analysis.reset();
			plugin.index.centringChanged();
		}
		await plugin.saveSettings();
		if (restart) await plugin.index.start();
	}

	private indexRows(): SettingDefinition[] {
		const t = this.plugin.t;
		const plugin = this.plugin;
		const readOnly = plugin.settingsReadOnly;
		const update = (patch: Partial<IndexSettings>, restart: boolean): Promise<void> => this.updateIndex(patch, restart);
		const device = (): { mobile: boolean; cores: number; sharedMemory: boolean } => ({ mobile: Platform.isMobile, cores: navigator.hardwareConcurrency, sharedMemory: typeof SharedArrayBuffer !== 'undefined' });
		const toggle = (name: string, desc: string, key: 'onMobile' | 'centring' | 'includeCode', restart: boolean): SettingDefinition =>
			this.row(name, desc, (s) => s.addToggle((c) => c
				.setValue(plugin.settings.index[key])
				.setDisabled(readOnly)
				.onChange(async (value) => {
					await update({ [key]: value }, restart);
				})));
		return [
			this.row(t('settings.state.name'), undefined, (s) => {
				s.setDesc('');
				const text = s.descEl.createDiv();
				const progress = new IndexProgress(s.descEl.createDiv(), t);
				const show = (state: IndexState): void => {
					const stateText = state.phase === 'indexing' ? t('state.indexing', { done: state.done, total: state.total })
						: state.phase === 'ready' ? t('state.ready', { notes: state.indexedNotes })
							: state.phase === 'error' ? t('state.error', { message: state.message })
								: state.phase === 'snapshot' ? t('state.snapshot', { notes: state.indexedNotes, date: state.message })
									: t(`state.${state.phase}`);
					const model = ['scanning', 'indexing', 'paused', 'ready'].includes(state.phase)
						? ` ${t('index.effectiveModel', { model: plugin.index.model.id })}` : '';
					text.setText(stateText + model);
					progress.update(state);
				};
				show(plugin.index.getState());
				return plugin.index.onChange(show);
			}, { searchable: false }),
			this.row(t('stats.index.title'), t('stats.index.settingsDesc'), (s) => s.addButton((button) => button.setButtonText(t('stats.index.open')).onClick(() => void plugin.openStatistics()))),
			this.row(t('settings.performance.name'), undefined, (s) => {
				const current = performanceDefaults(plugin.settings.index.performance, plugin.settings.index.threads, device());
				s.setDesc(`${t('settings.performance.desc')} ${t('settings.performance.summary', { threads: current.threads, shadows: t(current.shadows ? 'settings.performance.on' : 'settings.performance.off') })}`);
				s.addDropdown((dropdown) => {
					for (const preset of PERFORMANCE_PRESETS) dropdown.addOption(preset, t(`settings.performance.${preset}`));
					dropdown.setValue(plugin.settings.index.performance).setDisabled(readOnly).onChange(async (value) => {
						const preset = PERFORMANCE_PRESETS.find((item) => item === value);
						if (preset === undefined) return;
						const previous = performanceDefaults(plugin.settings.index.performance, plugin.settings.index.threads, device());
						await update({ performance: preset }, false);
						if (previous.threads !== performanceDefaults(preset, plugin.settings.index.threads, device()).threads) plugin.index.restartForPerformance();
						this.update();
					});
				});
			}, { aliases: [t('settings.performance.desc')] }),
			this.row(t('settings.enabled.name'), t('settings.enabled.desc'), (s) => s.addToggle((c) => c
				.setValue(plugin.settings.index.enabled)
				.setDisabled(readOnly)
				.onChange(async (value) => {
					if (value) await plugin.setUpIndex();
					else await update({ enabled: false }, true);
					this.update();
				}))),
			this.row(t('settings.model.name'), t('settings.model.desc'), (s) => s.addDropdown((dropdown) => {
				for (const [id, spec] of Object.entries<ModelSpec>(MODELS)) {
					if (Platform.isMobile && spec.desktopOnly) continue;
					dropdown.addOption(id, t(id === DEFAULT_MODEL ? 'settings.model.default' : 'settings.model.quality', { mb: Math.round(spec.totalBytes / 1e6) }));
				}
				if (!Platform.isMobile) dropdown.addOption(CLIPSTRAL_ID, t('settings.model.clipstral'));
				dropdown
					.setValue(plugin.settings.index.model)
					.setDisabled(readOnly)
					.onChange(async (value) => {
						await update({ model: value }, false);
						// Another model: its files may have to be downloaded (asked first), then everything is indexed again.
						if (plugin.settings.index.enabled) await plugin.setUpIndex();
						this.update();
					});
			})),
			this.row(t('clipstral.configure'), undefined, (s) => {
				s.setDesc(t(plugin.index.provider() ? 'clipstral.local' : 'clipstral.needDesktop'));
				s.addButton((button) => button.setButtonText(t('clipstral.configure')).setDisabled(readOnly).onClick(() => plugin.configureClipstral()));
			}, { visible: () => !Platform.isMobile && plugin.settings.index.model === CLIPSTRAL_ID }),
			this.row(t('settings.threads.name'), t('settings.threads.desc'), (s) => s.addDropdown((dropdown) => {
				const current = performanceDefaults(plugin.settings.index.performance, plugin.settings.index.threads, device());
				dropdown.addOption('0', t('settings.threads.auto', { n: threadsFor(0, navigator.hardwareConcurrency) }));
				const choices = new Set([1, 2, 3, 4, 6, 8, plugin.settings.index.threads, current.threads]);
				for (const n of [...choices].filter((value) => value > 0).sort((a, b) => a - b)) dropdown.addOption(String(n), String(n));
				dropdown
					.setValue(String(plugin.settings.index.performance === 'custom' ? plugin.settings.index.threads : current.threads))
					.setDisabled(readOnly || plugin.settings.index.performance !== 'custom')
					.onChange(async (value) => {
						await update({ threads: Number(value) }, false);
						plugin.index.restartForPerformance();
						this.update();
					});
			}), { visible: () => !Platform.isMobile }),
			toggle(t('settings.onMobile.name'), t('settings.onMobile.desc'), 'onMobile', true),
			toggle(t('settings.centring.name'), t('settings.centring.desc'), 'centring', false),
			this.row(t('settings.titleWeight.name'), t('settings.titleWeight.desc'), (s) => s.addSlider((slider) => slider
				.setLimits(0, 0.6, 0.05)
				.setValue(plugin.settings.index.titleWeight)
				.setDisabled(readOnly)
				.onChange(async (value) => {
					await update({ titleWeight: value }, true);
				}))),
			this.row(t('settings.maxChunk.name'), t('settings.maxChunk.desc'), (s) => s.addDropdown((dropdown) => {
				for (const n of [128, 256, 384, 512]) dropdown.addOption(String(n), String(n));
				dropdown
					.setValue(String(plugin.settings.index.maxChunkTokens))
					.setDisabled(readOnly)
					.onChange(async (value) => {
						await update({ maxChunkTokens: Number(value) }, true);
					});
			})),
			toggle(t('settings.includeCode.name'), t('settings.includeCode.desc'), 'includeCode', true),
			this.row(t('settings.excludeFolders.name'), t('settings.excludeFolders.desc'), (s) => s.addTextArea((area) => {
				area.setValue(plugin.settings.index.excludeFolders.join('\n')).setDisabled(readOnly);
				area.inputEl.addEventListener('blur', () => {
					void update({ excludeFolders: lines(area.getValue()) }, true);
				});
			})),
			this.row(t('settings.excludeTags.name'), t('settings.excludeTags.desc'), (s) => s.addTextArea((area) => {
				area.setValue(plugin.settings.index.excludeTags.join('\n')).setDisabled(readOnly);
				area.inputEl.addEventListener('blur', () => {
					void update({ excludeTags: lines(area.getValue()).map((tag) => tag.replace(/^#/, '')) }, true);
				});
			})),
			this.row(t('settings.share.name'), t('settings.share.desc'), (s) => {
				s.addToggle((c) => c
					.setValue(plugin.settings.index.share)
					.setDisabled(readOnly)
					.onChange(async (value) => {
						await update({ share: value }, false);
						this.update();
					}));
				// What the snapshot in the vault is, and why it may mislead the other devices.
				const shareState = s.descEl.createDiv({ cls: 'semantic-atlas-share-state' });
				void plugin.index.vaultSnapshotInfo().then((info) => {
					if (!info) {
						shareState.setText(t('settings.shareState.none'));
						return;
					}
					shareState.createDiv({ text: t('settings.shareState.summary', { format: info.format, notes: info.notes, model: info.modelId, date: new Date(info.createdAt).toLocaleString() }) });
					for (const key of snapshotWarnings(info, { share: plugin.settings.index.share, modelId: plugin.index.model.id })) {
						shareState.createDiv({ cls: 'mod-warning', text: t(key) });
					}
				}).catch(() => shareState.setText(''));
			}),
			this.row(t('settings.shareFolder.name'), t('settings.shareFolder.desc'), (s) => {
				s.addText((text) => {
					text.setValue(plugin.settings.index.shareFolder).setDisabled(readOnly);
					text.inputEl.addEventListener('blur', () => {
						const folder = text.getValue().trim().replace(/^\/+|\/+$/g, '');
						if (folder) void update({ shareFolder: folder }, false);
					});
				});
				s.addButton((b) => b
					.setButtonText(t('settings.share.now'))
					.setDisabled(readOnly || !plugin.settings.index.share || !plugin.index.isReady() || plugin.index.isReadOnly())
					.onClick(async () => {
						const n = await plugin.index.writeSnapshot();
						new Notice(t('settings.share.written', { notes: n }));
						this.update();
					}));
			}),
			this.row(t('settings.clear.name'), t('settings.clear.desc'), (s) => s.addButton((b) => b.setButtonText(t('settings.clear.button')).onClick(() => {
				plugin.confirmClearData();
			}))),
		];
	}
}
