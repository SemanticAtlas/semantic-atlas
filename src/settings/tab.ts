import { App, Notice, Platform, PluginSettingTab, SecretComponent, Setting, requestUrl } from 'obsidian';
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

export class SemanticAtlasSettingTab extends PluginSettingTab {
	private unsubscribeIndex: (() => void) | null = null;
	private axesChanged = false;
	constructor(
		app: App,
		private readonly plugin: SemanticAtlasPlugin,
	) {
		super(app, plugin);
	}

	override display(): void {
		this.unsubscribeIndex?.();
		this.unsubscribeIndex = null;
		const { containerEl } = this;
		const t = this.plugin.t;
		containerEl.empty();

		if (this.plugin.settingsReadOnly) {
			containerEl.createEl('p', { cls: 'semantic-atlas-warning', text: t('settings.readOnly') });
		}

		new Setting(containerEl)
			.setName(t('settings.debug.name'))
			.setDesc(t('settings.debug.desc'))
			.addToggle((toggle) =>
				toggle
					.setValue(this.plugin.settings.debug)
					.setDisabled(this.plugin.settingsReadOnly)
					.onChange(async (value) => {
						this.plugin.settings.debug = value;
						await this.plugin.saveSettings();
					}),
			);

		new Setting(containerEl)
			.setName(t('settings.show3dWidget.name'))
			.setDesc(t('settings.show3dWidget.desc'))
			.addToggle((toggle) => toggle
				.setValue(this.plugin.settings.show3dWidget)
				.setDisabled(this.plugin.settingsReadOnly)
				.onChange(async (value) => {
					this.plugin.settings.show3dWidget = value;
					this.plugin.update3dWidgetVisibility();
					await this.plugin.saveSettings();
				}));

		this.displayIndex(containerEl);
		this.displayRibbon(containerEl);
		this.displayGraphKeys(containerEl);
		this.displayAnalysis(containerEl);
		this.displayLlm(containerEl);
	}

	override hide(): void {
		this.unsubscribeIndex?.();
		this.unsubscribeIndex = null;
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

	private displayRibbon(el: HTMLElement): void {
		const t = this.plugin.t;
		new Setting(el).setName(t('settings.ribbon.heading')).setHeading();
		for (const action of RIBBON_ACTIONS) {
			new Setting(el)
				.setName(t(`settings.ribbon.${action}`))
				.addToggle((toggle) => toggle
					.setValue(this.plugin.settings.ribbon[action])
					.setDisabled(this.plugin.settingsReadOnly)
					.onChange(async (value) => {
						this.plugin.settings.ribbon = { ...this.plugin.settings.ribbon, [action]: value };
						this.plugin.updateRibbonVisibility();
						await this.plugin.saveSettings();
					}));
		}
	}

	private displayGraphKeys(el: HTMLElement): void {
		const t = this.plugin.t;
		new Setting(el).setName(t('settings.graphKeys.heading')).setHeading();
		for (const key of ['previous', 'next'] as const) {
			const other: keyof GraphKeys = key === 'previous' ? 'next' : 'previous';
			new Setting(el)
				.setName(t(`settings.graphKeys.${key}`))
				.setDesc(t('settings.graphKeys.desc'))
				.addDropdown((dropdown) => {
					for (const letter of GRAPH_KEY_OPTIONS) dropdown.addOption(letter, letter.toUpperCase());
					dropdown.setValue(this.plugin.settings.graphKeys[key]).setDisabled(this.plugin.settingsReadOnly).onChange(async (value) => {
						if (value === this.plugin.settings.graphKeys[other]) {
							dropdown.setValue(this.plugin.settings.graphKeys[key]);
							new Notice(t('settings.graphKeys.distinct'));
							return;
						}
						this.plugin.settings.graphKeys = { ...this.plugin.settings.graphKeys, [key]: value };
						await this.plugin.saveSettings();
					});
				});
		}
	}

	private displayLlm(el: HTMLElement): void {
		const t = this.plugin.t;
		const plugin = this.plugin;
		const readOnly = plugin.settingsReadOnly;
		const update = async (patch: Partial<LlmSettings>): Promise<void> => {
			plugin.settings.llm = { ...plugin.settings.llm, ...patch };
			await plugin.saveSettings();
		};
		new Setting(el).setName(t('settings.llmHeading')).setHeading();
		el.createEl('p', { cls: 'setting-item-description', text: t('settings.llm.intro') });
		new Setting(el)
			.setName(t('settings.llm.provider.name'))
			.setDesc(t('settings.llm.provider.desc'))
			.addDropdown((dropdown) => {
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
						this.display();
					});
			});
		const llm = plugin.settings.llm;
		if (llm.provider === 'off') return;
		new Setting(el)
			.setName(t('settings.llm.url.name'))
			.setDesc(t(llm.provider === 'ollama' ? 'settings.llm.url.ollama' : 'settings.llm.url.openai'))
			.addText((text) => {
				text.setValue(llm.baseUrl).setDisabled(readOnly);
				text.inputEl.addEventListener('blur', () => void update({ baseUrl: text.getValue().trim() }));
			});
		new Setting(el)
			.setName(t('settings.llm.model.name'))
			.setDesc(t('settings.llm.model.desc'))
			.addText((text) => {
				text.setValue(llm.model).setDisabled(readOnly);
				text.inputEl.addEventListener('blur', () => void update({ model: text.getValue().trim() }));
			});
		{
			new Setting(el)
				.setName(t('settings.llm.key.name'))
				.setDesc(t('settings.llm.key.desc'))
				.addComponent((c) =>
					new SecretComponent(this.app, c).setValue(llm.secretId).onChange((id) => {
						if (!readOnly) void update({ secretId: id ?? '' });
					}),
				);
		}
		new Setting(el).setName(t('research.webKey')).setDesc(t('research.webKeyDesc')).addComponent((container) =>
			new SecretComponent(this.app, container).setValue(plugin.settings.webSearchSecretId).onChange((id) => {
				if (readOnly) return;
				plugin.settings.webSearchSecretId = id ?? '';
				void plugin.saveSettings();
			}),
		);
		const status = el.createEl('p', { cls: 'setting-item-description', attr: { 'aria-live': 'polite' } });
		new Setting(el)
			.setName(t('settings.llm.test.name'))
			.setDesc(t('settings.llm.test.desc'))
			.addButton((button) => button.setButtonText(t('settings.llm.test.button')).onClick(async () => {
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
	}

	private displayAnalysis(el: HTMLElement): void {
		const t = this.plugin.t;
		const plugin = this.plugin;
		const readOnly = plugin.settingsReadOnly;
		/** Saves a change; `rerun` redoes the analysis soon. */
		const update = async (patch: Partial<AnalysisSettings>, rerun: boolean): Promise<void> => {
			plugin.settings.analysis = { ...plugin.settings.analysis, ...patch };
			await plugin.saveSettings();
			if (rerun && plugin.index.isReady()) plugin.analysis.schedule(1000);
		};
		new Setting(el).setName(t('settings.analysisHeading')).setHeading();
		const a = plugin.analysis.getState();
		const clusters = plugin.analysis.result()?.clusters.length ?? 0;
		new Setting(el).setName(t('settings.state.name')).setDesc(t(`state.analysis.${a.phase}`, { clusters }));
		new Setting(el)
			.setName(t('settings.resolution.name'))
			.setDesc(t('settings.resolution.desc'))
			.addSlider((slider) =>
				slider
					.setLimits(0.2, 5, 0.1)
					.setValue(plugin.settings.analysis.resolution)
					.setDisabled(readOnly)
					.onChange(async (value) => {
						await update({ resolution: value }, true);
					}),
			);
		new Setting(el)
			.setName(t('settings.dateSource.name'))
			.setDesc(t('settings.dateSource.desc'))
			.addDropdown((dropdown) => {
				for (const source of ['modified', 'created', 'property'] as DateSource[]) dropdown.addOption(source, t(`settings.dateSource.${source}`));
				dropdown
					.setValue(plugin.settings.analysis.dateSource)
					.setDisabled(readOnly)
					.onChange(async (value) => {
						await update({ dateSource: value as DateSource }, false);
						this.display();
					});
			});
		if (plugin.settings.analysis.dateSource === 'property') {
			new Setting(el)
				.setName(t('settings.dateProperty.name'))
				.setDesc(t('settings.dateProperty.desc'))
				.addText((text) => {
					text.setValue(plugin.settings.index.dateProperty).setDisabled(readOnly);
					text.inputEl.addEventListener('blur', () => {
						plugin.settings.index = { ...plugin.settings.index, dateProperty: text.getValue().trim() };
						void plugin.saveSettings();
					});
				});
		}

		const axesSetting = new Setting(el).setName(t('settings.axes.name')).setDesc(t('settings.axes.desc')).setClass('semantic-atlas-axis-settings-anchor');
		axesSetting.settingEl.tabIndex = -1;
		const axes = plugin.settings.analysis.axes;
		const saveAxes = (next: Axis[]): Promise<void> => { this.axesChanged = true; return update({ axes: next }, false); };
		axes.forEach((axis, i) => {
			const row = new Setting(el).setClass('semantic-atlas-axis-setting');
			row.addText((text) => {
				text.setPlaceholder(t('settings.axes.axisName')).setValue(axis.name).setDisabled(readOnly);
				text.inputEl.setAttribute('aria-label', t('settings.axes.axisName'));
				text.inputEl.addEventListener('blur', () => {
					void saveAxes(plugin.settings.analysis.axes.map((x, j) => (j === i ? { ...x, name: text.getValue().trim() } : x)));
				});
			});
			row.addTextArea((area) => {
				area.setPlaceholder(t('settings.axes.axisDesc')).setValue(axis.description).setDisabled(readOnly);
				area.inputEl.setAttribute('aria-label', t('settings.axes.axisDesc'));
				area.inputEl.addEventListener('blur', () => {
					void saveAxes(plugin.settings.analysis.axes.map((x, j) => (j === i ? { ...x, description: area.getValue().trim() } : x)));
				});
			});
			row.addExtraButton((b) =>
				b
					.setIcon('trash')
					.setTooltip(t('settings.axes.remove'))
					.setDisabled(readOnly)
					.onClick(async () => {
						await saveAxes(plugin.settings.analysis.axes.filter((_, j) => j !== i));
						this.display();
					}),
			);
		});
		new Setting(el).addButton((b) =>
			b
				.setButtonText(t('settings.axes.add'))
				.setDisabled(readOnly)
				.onClick(async () => {
					await saveAxes([...plugin.settings.analysis.axes, { name: '', description: '' }]);
					this.display();
				}),
		);
	}

	private displayIndex(el: HTMLElement): void {
		const t = this.plugin.t;
		const plugin = this.plugin;
		const readOnly = plugin.settingsReadOnly;
		/** Saves a change; `restart` rebuilds what depends on it. */
		const update = async (patch: Partial<IndexSettings>, restart: boolean): Promise<void> => {
			plugin.settings.index = { ...plugin.settings.index, ...patch };
			if (patch.centring !== undefined) {
				plugin.analysis.reset();
				plugin.index.centringChanged();
			}
			await plugin.saveSettings();
			if (restart) await plugin.index.start();
		};
		new Setting(el).setName(t('settings.indexHeading')).setHeading();

		const stateSetting = new Setting(el).setName(t('settings.state.name'));
		const progress = new IndexProgress(el.createDiv(), t);
		const showState = (s: IndexState): void => {
			const stateText = s.phase === 'indexing' ? t('state.indexing', { done: s.done, total: s.total })
				: s.phase === 'ready' ? t('state.ready', { notes: s.indexedNotes })
					: s.phase === 'error' ? t('state.error', { message: s.message })
						: s.phase === 'snapshot' ? t('state.snapshot', { notes: s.indexedNotes, date: s.message })
							: t(`state.${s.phase}`);
			const model = ['scanning', 'indexing', 'paused', 'ready'].includes(s.phase)
				? ` ${t('index.effectiveModel', { model: plugin.index.model.id })}` : '';
			stateSetting.setDesc(stateText + model);
			progress.update(s);
		};
		showState(plugin.index.getState());
		this.unsubscribeIndex = plugin.index.onChange(showState);
		new Setting(el).setName(t('stats.index.title')).setDesc(t('stats.index.settingsDesc'))
			.addButton((button) => button.setButtonText(t('stats.index.open')).onClick(() => void plugin.openStatistics()));

		const device = { mobile: Platform.isMobile, cores: navigator.hardwareConcurrency, sharedMemory: typeof SharedArrayBuffer !== 'undefined' };
		const current = performanceDefaults(plugin.settings.index.performance, plugin.settings.index.threads, device);
		new Setting(el)
			.setName(t('settings.performance.name'))
			.setDesc(`${t('settings.performance.desc')} ${t('settings.performance.summary', { threads: current.threads, shadows: t(current.shadows ? 'settings.performance.on' : 'settings.performance.off') })}`)
			.addDropdown((dropdown) => {
				for (const preset of PERFORMANCE_PRESETS) dropdown.addOption(preset, t(`settings.performance.${preset}`));
				dropdown.setValue(plugin.settings.index.performance).setDisabled(readOnly).onChange(async (value) => {
					const preset = PERFORMANCE_PRESETS.find((item) => item === value);
					if (preset === undefined) return;
					const previous = performanceDefaults(plugin.settings.index.performance, plugin.settings.index.threads, device);
					await update({ performance: preset }, false);
					if (previous.threads !== performanceDefaults(preset, plugin.settings.index.threads, device).threads) plugin.index.restartForPerformance();
					this.display();
				});
			});

		new Setting(el)
			.setName(t('settings.enabled.name'))
			.setDesc(t('settings.enabled.desc'))
			.addToggle((toggle) =>
				toggle
					.setValue(plugin.settings.index.enabled)
					.setDisabled(readOnly)
					.onChange(async (value) => {
						if (value) {
							await plugin.setUpIndex();
						} else {
							await update({ enabled: false }, true);
						}
						this.display();
					}),
			);
		new Setting(el)
			.setName(t('settings.model.name'))
			.setDesc(t('settings.model.desc'))
			.addDropdown((dropdown) => {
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
						this.display();
					});
			});
		if (!Platform.isMobile && plugin.settings.index.model === CLIPSTRAL_ID) {
			new Setting(el)
				.setName(t('clipstral.configure'))
				.setDesc(t(plugin.index.provider() ? 'clipstral.local' : 'clipstral.needDesktop'))
				.addButton((button) => button.setButtonText(t('clipstral.configure')).setDisabled(readOnly).onClick(() => plugin.configureClipstral()));
		}
		if (!Platform.isMobile) {
			const auto = threadsFor(0, navigator.hardwareConcurrency);
			new Setting(el)
				.setName(t('settings.threads.name'))
				.setDesc(t('settings.threads.desc'))
				.addDropdown((dropdown) => {
					dropdown.addOption('0', t('settings.threads.auto', { n: auto }));
					const choices = new Set([1, 2, 3, 4, 6, 8, plugin.settings.index.threads, current.threads]);
					for (const n of [...choices].filter((value) => value > 0).sort((a, b) => a - b)) dropdown.addOption(String(n), String(n));
					dropdown
						.setValue(String(plugin.settings.index.performance === 'custom' ? plugin.settings.index.threads : current.threads))
						.setDisabled(readOnly || plugin.settings.index.performance !== 'custom')
						.onChange(async (value) => {
							await update({ threads: Number(value) }, false);
							plugin.index.restartForPerformance();
							this.display();
						});
				});
		}
		new Setting(el)
			.setName(t('settings.onMobile.name'))
			.setDesc(t('settings.onMobile.desc'))
			.addToggle((toggle) =>
				toggle
					.setValue(plugin.settings.index.onMobile)
					.setDisabled(readOnly)
					.onChange(async (value) => {
						await update({ onMobile: value }, true);
					}),
			);
		new Setting(el)
			.setName(t('settings.centring.name'))
			.setDesc(t('settings.centring.desc'))
			.addToggle((toggle) =>
				toggle
					.setValue(plugin.settings.index.centring)
					.setDisabled(readOnly)
					.onChange(async (value) => {
						await update({ centring: value }, false);
					}),
			);
		new Setting(el)
			.setName(t('settings.titleWeight.name'))
			.setDesc(t('settings.titleWeight.desc'))
			.addSlider((slider) =>
				slider
					.setLimits(0, 0.6, 0.05)
					.setValue(plugin.settings.index.titleWeight)
					.setDisabled(readOnly)
					.onChange(async (value) => {
						await update({ titleWeight: value }, true);
					}),
			);
		new Setting(el)
			.setName(t('settings.maxChunk.name'))
			.setDesc(t('settings.maxChunk.desc'))
			.addDropdown((dropdown) => {
				for (const n of [128, 256, 384, 512]) dropdown.addOption(String(n), String(n));
				dropdown
					.setValue(String(plugin.settings.index.maxChunkTokens))
					.setDisabled(readOnly)
					.onChange(async (value) => {
						await update({ maxChunkTokens: Number(value) }, true);
					});
			});
		new Setting(el)
			.setName(t('settings.includeCode.name'))
			.setDesc(t('settings.includeCode.desc'))
			.addToggle((toggle) =>
				toggle
					.setValue(plugin.settings.index.includeCode)
					.setDisabled(readOnly)
					.onChange(async (value) => {
						await update({ includeCode: value }, true);
					}),
			);
		new Setting(el)
			.setName(t('settings.excludeFolders.name'))
			.setDesc(t('settings.excludeFolders.desc'))
			.addTextArea((area) => {
				area.setValue(plugin.settings.index.excludeFolders.join('\n')).setDisabled(readOnly);
				area.inputEl.addEventListener('blur', () => {
					void update({ excludeFolders: lines(area.getValue()) }, true);
				});
			});
		new Setting(el)
			.setName(t('settings.excludeTags.name'))
			.setDesc(t('settings.excludeTags.desc'))
			.addTextArea((area) => {
				area.setValue(plugin.settings.index.excludeTags.join('\n')).setDisabled(readOnly);
				area.inputEl.addEventListener('blur', () => {
					void update({ excludeTags: lines(area.getValue()).map((tag) => tag.replace(/^#/, '')) }, true);
				});
			});
		new Setting(el)
			.setName(t('settings.share.name'))
			.setDesc(t('settings.share.desc'))
			.addToggle((toggle) =>
				toggle
					.setValue(plugin.settings.index.share)
					.setDisabled(readOnly)
					.onChange(async (value) => {
						await update({ share: value }, false);
						this.display();
					}),
			);
		new Setting(el)
			.setName(t('settings.shareFolder.name'))
			.setDesc(t('settings.shareFolder.desc'))
			.addText((text) => {
				text.setValue(plugin.settings.index.shareFolder).setDisabled(readOnly);
				text.inputEl.addEventListener('blur', () => {
					const folder = text.getValue().trim().replace(/^\/+|\/+$/g, '');
					if (folder) void update({ shareFolder: folder }, false);
				});
			})
			.addButton((b) =>
				b
					.setButtonText(t('settings.share.now'))
					.setDisabled(readOnly || !plugin.settings.index.share || !plugin.index.isReady() || plugin.index.isReadOnly())
					.onClick(async () => {
						const n = await plugin.index.writeSnapshot();
						new Notice(t('settings.share.written', { notes: n }));
						this.display();
					}),
			);
		// What the snapshot in the vault is, and why it may mislead the other devices.
		const shareState = el.createDiv({ cls: 'setting-item-description semantic-atlas-share-state' });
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

		new Setting(el)
			.setName(t('settings.clear.name'))
			.setDesc(t('settings.clear.desc'))
			.addButton((b) =>
				b.setButtonText(t('settings.clear.button')).onClick(() => {
					plugin.confirmClearData();
				}),
			);
	}
}
