import { BasesView, Notice, TFile, type QueryController } from 'obsidian';
import type SemanticAtlasPlugin from '../main';
import { rankBaseRows } from './bases-ranking';

export const BASES_VIEW_TYPE = 'semantic-atlas-proximity';

/** A Bases view that ranks only the rows returned by the Base's own query. */
export class SemanticBasesView extends BasesView {
	readonly type = BASES_VIEW_TYPE;
	private readonly container: HTMLElement;
	private timer: number | null = null;

	constructor(controller: QueryController, parent: HTMLElement, private readonly plugin: SemanticAtlasPlugin) {
		super(controller);
		this.container = parent.createDiv({ cls: 'semantic-atlas-bases' });
	}

	override onload(): void {
		this.register(this.plugin.index.onChange(() => {
			if (this.timer !== null) window.clearTimeout(this.timer);
			this.timer = window.setTimeout(() => { this.timer = null; this.render(); }, 500);
		}));
		this.render();
	}

	override onunload(): void {
		if (this.timer !== null) window.clearTimeout(this.timer);
		this.timer = null;
		this.container.remove();
	}

	override onDataUpdated(): void {
		this.render();
	}

	private render(): void {
		const el = this.container;
		const t = this.plugin.t;
		el.empty();
		if (!this.data) return;
		if (!this.plugin.index.isReady()) {
			el.createEl('p', { cls: 'semantic-atlas-message', text: t('bases.indexNotReady') });
			return;
		}
		const value = this.config.get('source');
		const source = typeof value === 'string' ? this.app.vault.getFileByPath(value) : null;
		if (!(source instanceof TFile) || source.extension !== 'md') {
			el.createEl('p', { cls: 'semantic-atlas-message', text: t('bases.chooseSource') });
			return;
		}
		if (!this.plugin.index.hasNote(source.path)) {
			el.createEl('p', { cls: 'semantic-atlas-message', text: t('bases.sourceNotIndexed') });
			return;
		}
		const { ranked, unindexed } = rankBaseRows(this.data.data, source.path, (a, b) => this.plugin.index.similarity(a, b));
		el.createEl('p', { cls: 'semantic-atlas-message', text: t('bases.hint', { count: ranked.length, unindexed }) });
		if (ranked.length === 0) return;
		const table = el.createEl('table', { cls: 'semantic-atlas-bases-table' });
		const head = table.createEl('thead').createEl('tr');
		head.createEl('th', { text: t('bases.note') });
		head.createEl('th', { text: t('bases.similarity') });
		const properties = this.data.properties;
		for (const property of properties) head.createEl('th', { text: this.config.getDisplayName(property) });
		const body = table.createEl('tbody');
		for (const { entry, score } of ranked) {
			const row = body.createEl('tr');
			const link = row.createEl('td').createEl('a', { cls: 'internal-link', text: entry.file.basename, href: '#' });
			link.setAttribute('data-href', entry.file.path);
			link.addEventListener('click', (event) => {
				event.preventDefault();
				void this.app.workspace.getLeaf('tab').openFile(entry.file).catch((error: unknown) => {
					this.plugin.log.error('open Bases result', error);
					new Notice(t('bases.openError'));
				});
			});
			row.createEl('td', { text: score.toFixed(2) });
			for (const property of properties) row.createEl('td', { text: entry.getValue(property)?.toString() ?? '' });
		}
	}
}
