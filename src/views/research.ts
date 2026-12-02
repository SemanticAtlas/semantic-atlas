import { ItemView, TFile, type WorkspaceLeaf } from 'obsidian';
import type SemanticAtlasPlugin from '../main';
import type { NoteHit } from '../indexing/query-types';
import { AnswerModal } from './answer-modal';
import { IndexProgress } from './index-progress';
import { availableSources } from '../research/sources';
import { noteResearchSource } from '../research/note-context';

export const VIEW_TYPE_RESEARCH = 'semantic-atlas-research';
const MAX_SOURCES = 5;

/** A question-first workflow; retrieval stays local and generation requires a separate review. */
export class ResearchView extends ItemView {
	private question: HTMLTextAreaElement | null = null;
	private results: HTMLElement | null = null;
	private ticket = 0;
	private notePath: string | null = null;
	private noteSection: HTMLElement | null = null;
	private noteLabel: HTMLElement | null = null;
	private noteOnly: HTMLInputElement | null = null;
	private manual: HTMLInputElement | null = null;
	private submit: HTMLButtonElement | null = null;
	private heading: HTMLElement | null = null;
	private vaultChoice: HTMLElement | null = null;
	private vaultHint: HTMLElement | null = null;

	/** Pin the initiating note, even after the research view becomes active. */
	setNoteContext(path: string | null): void {
		this.notePath = path;
		this.ticket++;
		if (this.noteOnly) this.noteOnly.checked = path !== null;
		if (this.noteSection) this.noteSection.hidden = path === null;
		if (this.noteLabel) this.noteLabel.setText(path ? this.plugin.t('research.noteContext', { path }) : '');
		this.results?.empty();
		if (this.submit) this.submit.disabled = false;
		this.updateMode();
	}

	private updateMode(): void {
		const noteMode = !!this.notePath && !!this.noteOnly?.checked;
		if (this.manual) this.manual.disabled = noteMode;
		if (this.vaultChoice) this.vaultChoice.hidden = noteMode;
		if (this.vaultHint) this.vaultHint.hidden = noteMode;
		if (this.submit) this.submit.setText(this.plugin.t(noteMode ? 'research.noteReview' : 'research.ui.find'));
		this.heading?.setText(this.getDisplayText());
		(this.leaf as WorkspaceLeaf & { updateHeader?: () => void }).updateHeader?.();
	}

	constructor(leaf: WorkspaceLeaf, private readonly plugin: SemanticAtlasPlugin) { super(leaf); }
	getViewType(): string { return VIEW_TYPE_RESEARCH; }
	getDisplayText(): string { return this.plugin.t(this.notePath && this.noteOnly?.checked ? 'research.noteTitle' : 'research.ui.title'); }
	override getIcon(): string { return 'messages-square'; }

	override async onOpen(): Promise<void> {
		const t = this.plugin.t;
		const root = this.contentEl;
		root.empty();
		root.addClass('semantic-atlas-research');
		this.heading = root.createEl('h2', { text: t('research.ui.title') });
		root.createEl('p', { cls: 'semantic-atlas-message', text: t('research.ui.intro') });
		const model = root.createEl('p', { cls: 'semantic-atlas-message' });
		const refreshModel = (): void => {
			const settings = this.plugin.settings.llm;
			model.setText(settings.provider === 'off' || !settings.baseUrl.trim() || !settings.model.trim()
				? t('research.ui.noModel')
				: t('research.ui.model', { model: settings.model, url: settings.baseUrl }));
		};
		refreshModel();
		this.registerEvent(this.app.workspace.on('active-leaf-change', refreshModel));
		this.registerDomEvent(root, 'focusin', refreshModel);
		const form = root.createEl('form', { cls: 'semantic-atlas-research-form' });
		const label = form.createEl('label', { text: t('research.ui.question') });
		this.question = label.createEl('textarea', { attr: { placeholder: t('research.ui.placeholder'), rows: '3' } });
		this.noteSection = form.createDiv();
		this.noteLabel = this.noteSection.createEl('p', { cls: 'semantic-atlas-message' });
		const noteChoice = this.noteSection.createEl('label', { cls: 'semantic-atlas-research-source' });
		this.noteOnly = noteChoice.createEl('input', { type: 'checkbox' });
		noteChoice.appendText(` ${t('research.noteOnly')}`);
		this.noteSection.createEl('p', { cls: 'semantic-atlas-message', text: t('research.noteHint') });
		const choice = form.createEl('label', { cls: 'semantic-atlas-research-source' });
		this.vaultChoice = choice;
		const manual = choice.createEl('input', { type: 'checkbox' });
		this.manual = manual;
		choice.appendText(` ${t('research.ui.manual')}`);
		this.vaultHint = form.createEl('p', { cls: 'semantic-atlas-message', text: t('research.ui.automatic', { max: MAX_SOURCES }) });
		const button = form.createEl('button', { type: 'submit', cls: 'mod-cta', text: t('research.ui.find') });
		this.submit = button;
		const invalidate = (): void => {
			this.ticket++;
			button.disabled = false;
			this.results?.empty();
		};
		this.question.addEventListener('input', invalidate);
		manual.addEventListener('change', invalidate);
		this.noteOnly.addEventListener('change', () => { invalidate(); this.updateMode(); });
		form.addEventListener('submit', (event) => {
			event.preventDefault();
			void this.findSources(button, manual.checked);
		});
		const progress = new IndexProgress(root.createDiv(), t);
		progress.update(this.plugin.index.getState());
		this.register(this.plugin.index.onChange((state) => progress.update(state)));
		this.results = root.createDiv({ attr: { 'aria-live': 'polite' } });
		this.setNoteContext(this.notePath);
		await Promise.resolve();
	}

	override async onClose(): Promise<void> {
		this.ticket++;
		this.results = null;
		this.question = null;
		this.noteSection = null;
		this.noteLabel = null;
		this.noteOnly = null;
		this.manual = null;
		this.submit = null;
		this.heading = null;
		this.vaultChoice = null;
		this.vaultHint = null;
		await Promise.resolve();
	}

	private async findSources(button: HTMLButtonElement, manual: boolean): Promise<void> {
		const body = this.results;
		const question = this.question?.value.trim() ?? '';
		if (!body) return;
		const t = this.plugin.t;
		body.empty();
		if (!question) { body.createEl('p', { text: t('research.ui.empty') }); return; }
		if (this.notePath && this.noteOnly?.checked) {
			const hits = noteResearchSource(this.notePath, this.app.vault.getFileByPath(this.notePath) instanceof TFile);
			if (!hits.length) { body.createEl('p', { text: t('research.noteMissing') }); return; }
			new AnswerModal(this.app, this.plugin, question, hits, { fullNote: true }).open();
			return;
		}
		if (!this.plugin.index.isReady()) {
			body.createEl('p', { text: t('research.ui.indexRequired') });
			body.createEl('button', { text: t('related.setUpButton') }).addEventListener('click', () => void this.plugin.setUpIndex());
			return;
		}
		const ticket = ++this.ticket;
		const revision = this.plugin.index.revision();
		button.disabled = true;
		body.createEl('p', { text: t('research.ui.searching') });
		try {
			const hits = await this.plugin.index.search(question, 20);
			if (ticket !== this.ticket || !this.results) return;
			if (revision !== this.plugin.index.revision()) { body.setText(t('answer.changed')); return; }
			const notes = availableSources(hits, (id) => this.app.vault.getFileByPath(id) instanceof TFile, 20);
			if (manual || !notes.length) this.showSources(body, question, notes, revision);
			else {
				body.setText(t('research.ui.ready'));
				new AnswerModal(this.app, this.plugin, question, notes.slice(0, MAX_SOURCES), { automatic: true }).open();
			}
		} catch (error) {
			if (ticket !== this.ticket || !this.results) return;
			this.plugin.log.error('research source search', error);
			body.setText(t('research.ui.searchFailed'));
		} finally {
			if (ticket === this.ticket && this.results) button.disabled = false;
		}
	}

	private showSources(body: HTMLElement, question: string, hits: NoteHit[], revision: number): void {
		const t = this.plugin.t;
		body.empty();
		if (!hits.length) { body.createEl('p', { text: t('research.ui.noResults') }); return; }
		body.createEl('p', { text: t('research.ui.choose', { max: MAX_SOURCES }) });
		const selected = new Set(hits.slice(0, MAX_SOURCES).map((hit) => hit.id));
		const status = body.createEl('p', { cls: 'semantic-atlas-message', attr: { 'aria-live': 'polite' } });
		const list = body.createEl('ul', { cls: 'semantic-atlas-research-list' });
		const proceed = body.createEl('button', { cls: 'mod-cta', text: t('research.ui.review') });
		for (const hit of hits) {
			const item = list.createEl('li');
			const label = item.createEl('label');
			const checkbox = label.createEl('input', { type: 'checkbox' });
			checkbox.checked = selected.has(hit.id);
			label.appendText(` ${hit.id}`);
			checkbox.addEventListener('change', () => {
				status.empty();
				if (checkbox.checked && selected.size >= MAX_SOURCES) {
					checkbox.checked = false;
					status.setText(t('research.ui.tooMany', { max: MAX_SOURCES }));
					return;
				}
				if (checkbox.checked) selected.add(hit.id); else selected.delete(hit.id);
				proceed.disabled = selected.size === 0;
			});
		}
		proceed.addEventListener('click', () => {
			if (revision !== this.plugin.index.revision()) { status.setText(t('answer.changed')); return; }
			const sources = hits.filter((hit) => selected.has(hit.id));
			if (sources.length) new AnswerModal(this.app, this.plugin, question, sources).open();
		});
	}
}
