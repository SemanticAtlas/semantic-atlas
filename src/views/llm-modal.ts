/**
 * Naming the clusters with the optional language model: first what will be sent and where, then
 * the proposals, each applied only if the user keeps it ticked.
 */
import { Modal, Notice, Setting, type App } from 'obsidian';
import type { ParsedNaming } from '@semanticatlas/core';
import type SemanticAtlasPlugin from '../main';

export class LlmNamingModal extends Modal {
	constructor(
		app: App,
		private readonly plugin: SemanticAtlasPlugin,
	) {
		super(app);
	}

	override onOpen(): void {
		const { contentEl } = this;
		const t = this.plugin.t;
		const llm = this.plugin.settings.llm;
		const request = this.plugin.analysis.namingRequest();
		this.setTitle(t('llm.title'));
		if (!request) {
			contentEl.createEl('p', { text: t('landscape.notReady') });
			return;
		}
		contentEl.createEl('p', { text: t('llm.what', { clusters: request.clusters, titles: request.prompt.sentTitles }) });
		const table = contentEl.createEl('table', { cls: 'semantic-atlas-model-table' });
		const row = (label: string, value: string): void => {
			const tr = table.createEl('tr');
			tr.createEl('th', { text: label });
			tr.createEl('td', { text: value });
		};
		row(t('llm.where'), llm.baseUrl);
		row(t('llm.model'), llm.model);
		const details = contentEl.createEl('details');
		details.createEl('summary', { text: t('llm.preview') });
		details.createEl('pre', { cls: 'semantic-atlas-preview', text: `${request.prompt.system}\n\n${request.prompt.user}` });
		contentEl.createEl('p', { cls: 'semantic-atlas-message', text: t('llm.nothingElse') });
		const status = contentEl.createEl('p', { cls: 'semantic-atlas-message', attr: { 'aria-live': 'polite' } });
		new Setting(contentEl)
			.addButton((b) =>
				b
					.setButtonText(t('llm.send'))
					.setCta()
					.onClick(async () => {
						b.setDisabled(true);
						status.setText(t('llm.waiting'));
						try {
							const parsed = await this.plugin.analysis.askNames(request.prompt);
							this.showProposals(parsed);
						} catch (error) {
							status.setText(t('llm.failed', { message: error instanceof Error ? error.message : String(error) }));
							b.setDisabled(false);
						}
					}),
			)
			.addButton((b) => b.setButtonText(t('clusters.cancel')).onClick(() => this.close()));
	}

	private showProposals(parsed: ParsedNaming): void {
		const { contentEl } = this;
		const t = this.plugin.t;
		contentEl.empty();
		this.setTitle(t('llm.proposals'));
		if (parsed.error || parsed.names.size === 0) {
			contentEl.createEl('p', { text: t('llm.nothing', { message: parsed.error ?? '' }) });
			return;
		}
		if (parsed.rejected.length > 0) contentEl.createEl('p', { cls: 'semantic-atlas-message', text: t('llm.rejected', { count: parsed.rejected.length }) });
		const clusters = this.plugin.analysis.result()?.clusters ?? [];
		const keep = new Map<number, boolean>();
		for (const c of clusters) {
			const p = parsed.names.get(c.id);
			if (!p) continue;
			keep.set(c.id, true);
			new Setting(contentEl)
				.setName(`${c.name} → ${p.name}`)
				.setDesc(p.summary)
				.addToggle((toggle) =>
					toggle.setValue(true).onChange((v) => {
						keep.set(c.id, v);
					}),
				);
		}
		new Setting(contentEl)
			.addButton((b) =>
				b
					.setButtonText(t('llm.apply'))
					.setCta()
					.onClick(async () => {
						let applied = 0;
						for (const [id, on] of keep) {
							const p = parsed.names.get(id);
							if (!on || !p) continue;
							await this.plugin.analysis.rename(id, p.name, p.summary);
							applied++;
						}
						new Notice(t('llm.applied', { count: applied }));
						this.close();
					}),
			)
			.addButton((b) => b.setButtonText(t('clusters.cancel')).onClick(() => this.close()));
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
