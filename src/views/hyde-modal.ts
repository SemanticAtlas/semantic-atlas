import { Modal, Setting, requestUrl, type App } from 'obsidian';
import type SemanticAtlasPlugin from '../main';
import { answerText, llmRequest } from '../llm/client';
import { hydePrompt, parseHypothetical } from '../llm/hyde';

/** A one-off request; the complete prompt and destination are shown before sending. */
export class HydeModal extends Modal {
	private closed = false;

	constructor(
		app: App,
		private readonly plugin: SemanticAtlasPlugin,
		private readonly query: string,
		private readonly apply: (query: string, text: string) => void,
	) {
		super(app);
	}

	override onOpen(): void {
		const t = this.plugin.t;
		const settings = { ...this.plugin.settings.llm };
		const prompt = hydePrompt(this.query);
		this.setTitle(t('hyde.title'));
		if (!this.plugin.index.canEmbedQueries()) {
			this.contentEl.createEl('p', { text: t('hyde.localRequired') });
			return;
		}
		if (settings.provider === 'off' || !settings.baseUrl.trim() || !settings.model.trim()) {
			this.contentEl.createEl('p', { text: t('hyde.configure') });
			return;
		}
		this.contentEl.createEl('p', { text: t('hyde.warning') });
		this.contentEl.createEl('p', { text: t('hyde.destination', { url: settings.baseUrl, model: settings.model }) });
		const details = this.contentEl.createEl('details');
		details.open = true;
		details.createEl('summary', { text: t('hyde.prompt') });
		details.createEl('pre', { cls: 'semantic-atlas-preview', text: `${prompt.system}\n\n${prompt.user}` });
		const status = this.contentEl.createEl('p', { cls: 'semantic-atlas-message', attr: { 'aria-live': 'polite' } });
		new Setting(this.contentEl)
			.addButton((button) => button.setButtonText(t('hyde.send')).setCta().onClick(async () => {
				button.setDisabled(true);
				status.setText(t('hyde.waiting'));
				try {
					const key = settings.secretId ? this.app.secretStorage.getSecret(settings.secretId) : null;
					const req = llmRequest(settings, key, prompt);
					const res = await requestUrl({ url: req.url, method: req.method, headers: req.headers, body: req.body, throw: false });
					if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`);
					const text = parseHypothetical(answerText(settings.provider, res.json));
					if (this.closed) return;
					this.apply(this.query, text);
					this.close();
				} catch (error) {
					if (this.closed) return;
					this.plugin.log.error('HyDE request', error);
					status.setText(t('hyde.failed', { message: error instanceof Error ? error.message : String(error) }));
					button.setDisabled(false);
				}
			}))
			.addButton((button) => button.setButtonText(t('clusters.cancel')).onClick(() => this.close()));
	}

	override onClose(): void {
		this.closed = true;
		this.contentEl.empty();
	}
}
