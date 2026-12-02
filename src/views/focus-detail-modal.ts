import { Modal, TFile, type App } from 'obsidian';
import type { Translate } from '../i18n';
import type { FocusNote } from '../analysis/focus-matrix';

export interface FocusDetail {
	title: string;
	explanation: string;
	notes: readonly { id: string; similarity?: number }[] | readonly FocusNote[];
	terms?: readonly string[];
}

/** Read-only details; note selection and storage remain owned by Obsidian. */
export class FocusDetailModal extends Modal {
	constructor(app: App, private readonly t: Translate, private readonly detail: FocusDetail) { super(app); }

	override onOpen(): void {
		this.setTitle(this.detail.title);
		this.contentEl.createEl('p', { text: this.detail.explanation });
		this.contentEl.createEl('p', { text: this.t('focus.detail.count', { count: this.detail.notes.length }) });
		if (this.detail.terms?.length) this.contentEl.createEl('p', { text: this.t('time.detail.terms', { terms: this.detail.terms.join(', ') }) });
		if (!this.detail.notes.length) { this.contentEl.createEl('p', { text: this.t('time.detail.empty') }); return; }
		const list = this.contentEl.createEl('ul');
		for (const note of this.detail.notes) {
			const file = this.app.vault.getFileByPath(note.id);
			const item = list.createEl('li');
			const link = item.createEl('a', { cls: 'internal-link', text: file?.basename ?? note.id, href: '#' });
			link.title = note.id;
			link.addEventListener('click', (event) => {
				event.preventDefault();
				const current = this.app.vault.getFileByPath(note.id);
				if (!(current instanceof TFile)) return;
				this.close();
				void this.app.workspace.getLeaf(event.ctrlKey || event.metaKey).openFile(current);
			});
			if (note.similarity !== undefined) item.appendText(` — ${note.similarity.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
		}
	}

	override onClose(): void { this.contentEl.empty(); }
}
