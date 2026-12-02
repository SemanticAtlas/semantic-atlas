import { MarkdownView, Modal, Notice, Setting, TFile, requestUrl, type App } from 'obsidian';
import { cleanMarkdown } from '@semanticatlas/core';
import type SemanticAtlasPlugin from '../main';
import type { NoteHit } from '../indexing/service';
import { answerText, llmRequest } from '../llm/client';
import { answerPrompt, parseAnswer, type AnswerSource } from '../llm/answer';
import { parseWebSources, webSearchRequest, type WebSource } from '../research/web-search';
import { ResearchEditModal } from './research-edit-modal';
import { noteResearchText } from '../research/note-context';

interface AnswerOptions { automatic?: boolean; fullNote?: boolean }

/** Search remains local; generation is optional and requires an exact-prompt preview. */
export class AnswerModal extends Modal {
	private closed = false;

	constructor(app: App, private readonly plugin: SemanticAtlasPlugin, private readonly question: string, private readonly hits: readonly NoteHit[], private readonly options: AnswerOptions = {}) {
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
			const originals = new Map<string, string>();
			for (const { hit, file } of files) {
				let excerpt: string;
				if (this.options.fullNote) {
					excerpt = noteResearchText(await this.app.vault.read(file));
					originals.set(file.path, excerpt);
				} else if (hit.passage) excerpt = await this.plugin.index.passageText(file.path, hit.passage, 1200);
				else {
					const text = await this.app.vault.cachedRead(file);
					const start = this.app.metadataCache.getFileCache(file)?.frontmatterPosition?.end.offset ?? 0;
					excerpt = cleanMarkdown(text.slice(start)).slice(0, 1200);
				}
				if (this.options.fullNote || excerpt.trim()) sources.push({ path: file.path, excerpt });
			}
			if (this.closed) return;
			body.empty();
			if (this.sourcesChanged(files, revision, originals)) {
				body.createEl('p', { text: t(this.options.fullNote ? 'research.noteChanged' : 'answer.changed') });
				return;
			}
			if (!sources.length) {
				body.createEl('p', { text: t('answer.noSources') });
				return;
			}
			if (this.options.automatic) body.createEl('p', { text: t('research.ui.automaticSources') });
			body.createEl('p', { text: t(this.options.fullNote ? 'research.noteSource' : 'answer.local') });
			const list = body.createEl('ol');
			for (const source of sources) {
				const item = list.createEl('li');
				this.sourceLink(item, source.path);
				item.createEl(this.options.fullNote ? 'pre' : 'p', { cls: this.options.fullNote ? 'semantic-atlas-preview' : '', text: source.excerpt });
			}
			const settings = { ...this.plugin.settings.llm };
			const web = body.createDiv();
			const generation = body.createDiv();
			let selectedWeb: WebSource[] = [];
			const render = (): void => {
				generation.empty();
				if (settings.provider === 'off' || !settings.baseUrl.trim() || !settings.model.trim()) {
					generation.createEl('p', { text: t('answer.configure') });
					return;
				}
				this.renderGeneration(generation, [...sources, ...selectedWeb], files, revision, settings, originals);
			};
			this.renderWebSearch(web, (selected) => { selectedWeb = selected; render(); });
			render();
		} catch (error) {
			if (this.closed) return;
			this.plugin.log.error('reading answer sources', error);
			body.empty();
			body.createEl('p', { text: t(error instanceof Error && error.message === 'note-too-long' ? 'research.noteTooLong' : 'answer.readError') });
		}
	}

	private renderWebSearch(body: HTMLElement, onChange: (sources: WebSource[]) => void): void {
		const t = this.plugin.t;
		body.createEl('h3', { text: t('research.webTitle') });
		body.createEl('p', { text: t('research.webDisclosure', { query: this.question }) });
		const status = body.createDiv({ attr: { 'aria-live': 'polite' } });
		const button = body.createEl('button', { text: t('research.webSearch') });
		button.addEventListener('click', () => {
			const secretId = this.plugin.settings.webSearchSecretId;
			const key = secretId ? this.app.secretStorage.getSecret(secretId) : null;
			if (!key) { status.setText(t('research.webConfigure')); return; }
			button.disabled = true;
			onChange([]);
			status.setText(t('research.loading'));
			void (async () => {
				try {
					const response = await requestUrl({ ...webSearchRequest(this.question, key), throw: false });
					if (response.status < 200 || response.status >= 300) throw new Error(`HTTP ${response.status}`);
					const results = parseWebSources(response.json);
					if (this.closed) return;
					status.empty();
					const chosen = new Set<WebSource>();
					if (!results.length) status.createEl('p', { text: t('research.webNone') });
					for (const source of results) {
						const label = status.createEl('label', { cls: 'semantic-atlas-research-source' });
						const checkbox = label.createEl('input', { type: 'checkbox' });
						label.appendText(` ${source.path} — ${source.excerpt}`);
						checkbox.addEventListener('change', () => { if (checkbox.checked) chosen.add(source); else chosen.delete(source); onChange([...chosen]); });
					}
					onChange([]);
				} catch (error) {
					if (!this.closed) { this.plugin.log.error('web research', error); status.setText(t('research.webFailed')); }
				} finally { if (!this.closed) button.disabled = false; }
			})();
		});
	}

	private renderGeneration(body: HTMLElement, sources: AnswerSource[], files: { file: TFile; modified: number }[], revision: number, settings: typeof this.plugin.settings.llm, originals: ReadonlyMap<string, string>): void {
		const t = this.plugin.t;
		const prompt = answerPrompt(this.question, sources);
		body.createEl('p', { text: t(this.options.fullNote ? 'research.noteWarning' : 'answer.warning', { url: settings.baseUrl, model: settings.model }) });
		const details = body.createEl('details'); details.open = true;
		details.createEl('summary', { text: t('hyde.prompt') });
		details.createEl('pre', { cls: 'semantic-atlas-preview', text: `${prompt.system}\n\n${prompt.user}` });
		const status = body.createDiv({ attr: { 'aria-live': 'polite' } });
		new Setting(body).addButton((button) => button.setButtonText(t(this.options.fullNote ? 'research.noteSend' : 'answer.send')).setCta().onClick(async () => {
			if (this.sourcesChanged(files, revision, originals)) { status.setText(t(this.options.fullNote ? 'research.noteChanged' : 'answer.changed')); return; }
			button.setDisabled(true);
			status.setText(t('llm.waiting'));
			try {
				const key = settings.secretId ? this.app.secretStorage.getSecret(settings.secretId) : null;
				const request = llmRequest(settings, key, prompt);
				const response = await requestUrl({ ...request, throw: false });
				if (response.status < 200 || response.status >= 300) throw new Error(`HTTP ${response.status}`);
				const answer = parseAnswer(answerText(settings.provider, response.json), sources.length);
				if (this.closed || !body.isConnected) return;
				if (this.sourcesChanged(files, revision, originals)) { status.setText(t(this.options.fullNote ? 'research.noteChanged' : 'answer.changed')); return; }
				status.empty();
				status.createEl('p', { text: t('answer.verify') });
				status.createEl('p', { text: answer.answer });
				const citations = status.createEl('ol');
				for (const number of answer.sources) this.sourceLink(citations.createEl('li', { attr: { value: String(number) } }), sources[number - 1]!.path);
				if (!answer.sources.length) status.createEl('p', { text: t('answer.noCitations') });
				const citationsText = answer.sources.map((number) => `[${number}] ${sources[number - 1]!.path}`).join('\n');
				status.createEl('button', { text: t('research.editAction') }).addEventListener('click', () => {
					new ResearchEditModal(this.app, this.plugin, this.question, `${answer.answer}\n\n${citationsText}`, files.map(({ file }) => file.path)).open();
				});
			} catch (error) {
				if (this.closed || !body.isConnected) return;
				this.plugin.log.error('answer generation failed', error);
				status.setText(t('answer.failed'));
			} finally { if (!this.closed && body.isConnected) button.setDisabled(false); }
		}));
	}

	private sourcesChanged(files: { file: TFile; modified: number }[], revision: number, originals: ReadonlyMap<string, string>): boolean {
		if (!this.options.fullNote && revision !== this.plugin.index.revision()) return true;
		if (files.some(({ file, modified }) => this.app.vault.getFileByPath(file.path) !== file || file.stat.mtime !== modified)) return true;
		if (!this.options.fullNote) return false;
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			if (!(leaf.view instanceof MarkdownView) || !leaf.view.file) continue;
			const before = originals.get(leaf.view.file.path);
			if (before !== undefined && leaf.view.editor.getValue() !== before) return true;
		}
		return false;
	}

	private sourceLink(parent: HTMLElement, path: string): void {
		if (/^https?:\/\//i.test(path)) {
			parent.createEl('a', { text: path, href: path, cls: 'external-link', attr: { target: '_blank', rel: 'noopener noreferrer' } });
			return;
		}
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
