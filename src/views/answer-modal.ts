import { Modal, Notice, Setting, TFile, requestUrl, type App } from 'obsidian';
import { cleanMarkdown } from '@semanticatlas/core';
import type SemanticAtlasPlugin from '../main';
import type { NoteHit } from '../indexing/service';
import { answerText, llmRequest } from '../llm/client';
import { answerPrompt, parseAnswer, type AnswerSource } from '../llm/answer';

/** Search remains local; generation is optional and requires an exact-prompt preview. */
export class AnswerModal extends Modal {
	private closed = false;

	constructor(app: App, private readonly plugin: SemanticAtlasPlugin, private readonly question: string, private readonly hits: readonly NoteHit[]) {
		super(app);
	}

	override onOpen(): void {
		this.setTitle(this.plugin.t('answer.title'));
		void this.prepare();
	}

	private async prepare(): Promise<void> {
		const t = this.plugin.t;
		const body = this.contentEl;
		body.createEl('p', { text: t('answer.preparing') });
		const revision = this.plugin.index.revision();
		const files = this.hits.slice(0, 5).flatMap((hit) => {
			const file = this.app.vault.getFileByPath(hit.id);
			return file instanceof TFile ? [{ hit, file, modified: file.stat.mtime }] : [];
		});
		try {
			const sources: AnswerSource[] = [];
			for (const { hit, file } of files) {
				let excerpt: string;
				if (hit.passage) excerpt = await this.plugin.index.passageText(file.path, hit.passage, 1200);
				else {
					const text = await this.app.vault.cachedRead(file);
					const start = this.app.metadataCache.getFileCache(file)?.frontmatterPosition?.end.offset ?? 0;
					excerpt = cleanMarkdown(text.slice(start)).slice(0, 1200);
				}
				if (excerpt.trim()) sources.push({ path: file.path, excerpt });
			}
			if (this.closed) return;
			body.empty();
			if (revision !== this.plugin.index.revision() || files.some(({ file, modified }) => this.app.vault.getFileByPath(file.path) !== file || file.stat.mtime !== modified)) {
				body.createEl('p', { text: t('answer.changed') });
				return;
			}
			if (!sources.length) {
				body.createEl('p', { text: t('answer.noSources') });
				return;
			}
			body.createEl('p', { text: t('answer.local') });
			const list = body.createEl('ol');
			for (const source of sources) {
				const item = list.createEl('li');
				this.sourceLink(item, source.path);
				item.createEl('p', { text: source.excerpt });
			}
			const settings = { ...this.plugin.settings.llm };
			if (settings.provider === 'off' || !settings.baseUrl.trim() || !settings.model.trim()) {
				body.createEl('p', { text: t('answer.configure') });
				return;
			}
			const prompt = answerPrompt(this.question, sources);
			body.createEl('p', { text: t('answer.warning', { url: settings.baseUrl, model: settings.model }) });
			const details = body.createEl('details');
			details.open = true;
			details.createEl('summary', { text: t('hyde.prompt') });
			details.createEl('pre', { cls: 'semantic-atlas-preview', text: `${prompt.system}\n\n${prompt.user}` });
			const status = body.createDiv({ attr: { 'aria-live': 'polite' } });
			new Setting(body).addButton((button) => button.setButtonText(t('answer.send')).setCta().onClick(async () => {
				if (revision !== this.plugin.index.revision() || files.some(({ file, modified }) => this.app.vault.getFileByPath(file.path) !== file || file.stat.mtime !== modified)) {
					status.setText(t('answer.changed'));
					return;
				}
				button.setDisabled(true);
				status.setText(t('llm.waiting'));
				try {
					const key = settings.secretId ? this.app.secretStorage.getSecret(settings.secretId) : null;
					const request = llmRequest(settings, key, prompt);
					const response = await requestUrl({ ...request, throw: false });
					if (response.status < 200 || response.status >= 300) throw new Error(`HTTP ${response.status}`);
					const answer = parseAnswer(answerText(settings.provider, response.json), sources.length);
					if (this.closed) return;
					status.empty();
					status.createEl('p', { text: t('answer.verify') });
					status.createEl('p', { text: answer.answer });
					const citations = status.createEl('ol');
					for (const number of answer.sources) {
						const item = citations.createEl('li', { attr: { value: String(number) } });
						this.sourceLink(item, sources[number - 1]!.path);
					}
					if (!answer.sources.length) status.createEl('p', { text: t('answer.noCitations') });
				} catch (error) {
					if (this.closed) return;
					this.plugin.log.error('answer generation failed', error);
					status.setText(t('answer.failed'));
				} finally {
					if (!this.closed) button.setDisabled(false);
				}
			}));
		} catch (error) {
			if (this.closed) return;
			this.plugin.log.error('reading answer sources', error);
			body.empty();
			body.createEl('p', { text: t('answer.readError') });
		}
	}

	private sourceLink(parent: HTMLElement, path: string): void {
		const link = parent.createEl('a', { text: path, href: '#', cls: 'internal-link' });
		link.addEventListener('click', (event) => {
			event.preventDefault();
			const file = this.app.vault.getFileByPath(path);
			if (!(file instanceof TFile)) {
				new Notice(this.plugin.t('discovery.stale'));
				return;
			}
			this.close();
			void this.app.workspace.getLeaf(false).openFile(file);
		});
	}

	override onClose(): void {
		this.closed = true;
		this.contentEl.empty();
	}
}
