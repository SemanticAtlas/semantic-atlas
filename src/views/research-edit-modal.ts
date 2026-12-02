import { FuzzySuggestModal, MarkdownView, Modal, Setting, TFile, requestUrl, type App } from 'obsidian';
import type SemanticAtlasPlugin from '../main';
import { answerText, llmRequest } from '../llm/client';
import { applyIfUnchanged, editDiff, editPrompt, parseEdits, type EditTarget, type ProposedEdit } from '../research/edits';

class TargetChooser extends FuzzySuggestModal<TFile> {
	constructor(app: App, private readonly choose: (file: TFile) => void) { super(app); }
	getItems(): TFile[] { return this.app.vault.getMarkdownFiles(); }
	getItemText(file: TFile): string { return file.path; }
	onChooseItem(file: TFile): void { this.choose(file); }
}

/** Previews the exact request and each change; every write is separately approved. */
export class ResearchEditModal extends Modal {
	private closed = false;
	private readonly targets = new Set<string>();
	constructor(app: App, private readonly plugin: SemanticAtlasPlugin, private readonly question: string, private readonly answer: string, initial: readonly string[]) {
		super(app);
		for (const path of initial.slice(0, 5)) this.targets.add(path);
	}
	override onOpen(): void { this.setTitle(this.plugin.t('research.editTitle')); this.renderTargets(); }
	override onClose(): void { this.closed = true; this.contentEl.empty(); }

	private renderTargets(): void {
		const t = this.plugin.t;
		this.contentEl.empty();
		this.contentEl.createEl('p', { text: t('research.editIntro') });
		const list = this.contentEl.createEl('ul');
		for (const path of this.targets) {
			const item = list.createEl('li');
			item.appendText(`${path} `);
			item.createEl('button', { text: t('research.remove') }).addEventListener('click', () => { this.targets.delete(path); this.renderTargets(); });
		}
		const add = this.contentEl.createEl('button', { text: t('research.addTarget') });
		add.disabled = this.targets.size >= 5;
		add.addEventListener('click', () => new TargetChooser(this.app, (file) => { this.targets.add(file.path); this.renderTargets(); }).open());
		const prepare = this.contentEl.createEl('button', { text: t('research.prepareEdits'), cls: 'mod-cta' });
		prepare.disabled = !this.targets.size;
		prepare.addEventListener('click', () => void this.prepare());
	}

	private async prepare(): Promise<void> {
		const t = this.plugin.t;
		const body = this.contentEl;
		body.empty();
		body.createEl('p', { text: t('research.loading') });
		try {
			const targets: EditTarget[] = [];
			for (const path of this.targets) {
				const file = this.app.vault.getFileByPath(path);
				if (!(file instanceof TFile)) throw new Error('missing');
				const content = await this.app.vault.read(file);
				if (content.length > 30_000) throw new Error('too-long');
				targets.push({ path, content });
			}
			if (this.closed) return;
			body.empty();
			const settings = { ...this.plugin.settings.llm };
			const prompt = editPrompt(this.question, this.answer, targets);
			body.createEl('p', { text: t('research.editSendWarning', { url: settings.baseUrl, model: settings.model }) });
			const details = body.createEl('details'); details.open = true;
			details.createEl('summary', { text: t('hyde.prompt') });
			details.createEl('pre', { cls: 'semantic-atlas-preview', text: `${prompt.system}\n\n${prompt.user}` });
			const status = body.createDiv({ attr: { 'aria-live': 'polite' } });
			new Setting(body).addButton((button) => button.setButtonText(t('research.generateEdits')).setCta().onClick(async () => {
				button.setDisabled(true);
				status.setText(t('llm.waiting'));
				try {
					const key = settings.secretId ? this.app.secretStorage.getSecret(settings.secretId) : null;
					const request = llmRequest(settings, key, prompt);
					const response = await requestUrl({ ...request, throw: false });
					if (response.status < 200 || response.status >= 300) throw new Error(`HTTP ${response.status}`);
					const edits = parseEdits(answerText(settings.provider, response.json), targets);
					if (this.closed) return;
					status.empty();
					if (!edits.length) status.createEl('p', { text: t('research.noEdits') });
					for (const edit of edits) this.renderEdit(status, edit);
				} catch (error) {
					if (!this.closed) { this.plugin.log.error('research edit proposal', error); status.setText(t('research.editFailed')); }
				} finally { if (!this.closed) button.setDisabled(false); }
			}));
		} catch (error) {
			if (!this.closed) { body.empty(); body.createEl('p', { text: error instanceof Error && error.message === 'too-long' ? t('research.tooLong') : t('research.editFailed') }); }
		}
	}

	private renderEdit(parent: HTMLElement, edit: ProposedEdit): void {
		const t = this.plugin.t;
		const section = parent.createEl('section');
		section.createEl('h3', { text: edit.path });
		const preview = section.createEl('pre', { cls: 'semantic-atlas-preview semantic-atlas-edit-diff' });
		for (const line of editDiff(edit.before, edit.content)) {
			preview.createDiv({ cls: `semantic-atlas-diff-${line.kind}`, text: `${line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '} ${line.text}` });
		}
		const status = section.createEl('p', { attr: { 'aria-live': 'polite' } });
		const apply = section.createEl('button', { text: t('research.apply'), cls: 'mod-cta' });
		apply.addEventListener('click', () => {
			apply.disabled = true;
			void this.applyEdit(edit).then(() => { status.setText(t('research.applied')); }).catch((error: unknown) => {
				this.plugin.log.error('research edit not applied', error);
				status.setText(t('research.conflict'));
			});
		});
	}

	private async applyEdit(edit: ProposedEdit): Promise<void> {
		const file = this.app.vault.getFileByPath(edit.path);
		if (!(file instanceof TFile)) throw new Error('Note missing');
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			if (leaf.view instanceof MarkdownView && leaf.view.file?.path === edit.path && leaf.view.editor.getValue() !== edit.before) throw new Error('Editor changed');
		}
		await this.app.vault.process(file, (current) => applyIfUnchanged(current, edit));
	}
}
