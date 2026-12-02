import { Modal, Notice, TFile, parseLinktext, type App } from 'obsidian';
import type { Translate } from '../i18n';
import { appendPropertyLink, propertyLinkPath } from '../explorer/property-link';

interface SuggestedLinkServices {
	t: Translate;
	analysis: { judge(a: string, b: string, verdict: 'linked'): Promise<void> };
	log: { error(...args: unknown[]): void };
}

export class SuggestedLinkModal extends Modal {
	constructor(app: App, private readonly plugin: SuggestedLinkServices, private readonly a: string, private readonly b: string) { super(app); }

	override onOpen(): void {
		const t = this.plugin.t;
		this.setTitle(t('suggest.propertyTitle'));
		this.contentEl.createEl('p', { text: t('suggest.propertyIntro') });
		const sourceLabel = this.contentEl.createEl('label', { text: t('suggest.propertySource') });
		const source = sourceLabel.createEl('select');
		for (const [from, to] of [[this.a, this.b], [this.b, this.a]] as const) {
			source.createEl('option', { value: from, text: t('suggest.propertyDirection', { from, to }) });
		}
		const propertyLabel = this.contentEl.createEl('label', { text: t('suggest.propertyName') });
		const property = propertyLabel.createEl('input', { type: 'text', value: 'see also' });
		const status = this.contentEl.createEl('p', { cls: 'semantic-atlas-message', attr: { 'aria-live': 'polite' } });
		const button = this.contentEl.createEl('button', { text: t('suggest.propertyAdd'), cls: 'mod-cta' });
		button.addEventListener('click', () => {
			const key = property.value.trim();
			if (!key || /[\r\n]/.test(key) || ['__proto__', 'constructor', 'prototype', 'tags', 'aliases', 'cssclasses', 'position'].includes(key.toLowerCase())) {
				status.setText(t('suggest.propertyInvalid')); return;
			}
			const from = this.app.vault.getFileByPath(source.value);
			const to = this.app.vault.getFileByPath(source.value === this.a ? this.b : this.a);
			if (!(from instanceof TFile) || !(to instanceof TFile)) { status.setText(t('suggest.propertyMissing')); return; }
			button.disabled = true;
			const target = to.path;
			const link = `[[${this.app.metadataCache.fileToLinktext(to, from.path, true)}]]`;
			void this.app.fileManager.processFrontMatter(from, (fm) => {
				const data = fm as Record<string, unknown>;
				const existingKey = Object.keys(data).find((name) => name.toLocaleLowerCase() === key.toLocaleLowerCase()) ?? key;
				data[existingKey] = appendPropertyLink(data[existingKey], link, (item) => {
					const linktext = propertyLinkPath(item);
					if (!linktext) return false;
					return this.app.metadataCache.getFirstLinkpathDest(parseLinktext(linktext).path, from.path)?.path === target;
				});
			}).then(async () => {
				this.close();
				new Notice(t('suggest.propertyAdded', { from: from.basename, to: to.basename, property: key }));
				try { await this.plugin.analysis.judge(this.a, this.b, 'linked'); }
				catch (error) { this.plugin.log.error('record link decision', error); }
			}).catch((error: unknown) => {
				button.disabled = false;
				const code = error instanceof Error ? error.message : '';
				status.setText(code === 'duplicate' ? t('suggest.propertyDuplicate') : code === 'incompatible' ? t('suggest.propertyIncompatible') : t('suggest.propertyError'));
				if (code !== 'duplicate' && code !== 'incompatible') this.plugin.log.error('write suggested property link', error);
			});
		});
	}
	override onClose(): void { this.contentEl.empty(); }
}
