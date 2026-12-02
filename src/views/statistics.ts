import { getAllTags, ItemView, type WorkspaceLeaf } from 'obsidian';
import type SemanticAtlasPlugin from '../main';
import { VaultStatistics, type Distribution, type VaultStatisticsResult } from '../statistics/vault';
import type { MessageKey } from '../i18n';
import { formatIndexRate } from './index-progress';

export const VIEW_TYPE_STATISTICS = 'semantic-atlas-statistics';

const sum = (links: Record<string, number> | undefined): number =>
	Object.values(links ?? {}).reduce((total, count) => total + count, 0);

/** A read-only snapshot of all Markdown notes, independent of the semantic index. */
export class StatisticsView extends ItemView {
	private ticket = 0;
	private body: HTMLElement | null = null;
	private status: HTMLElement | null = null;
	private refreshButton: HTMLButtonElement | null = null;

	constructor(leaf: WorkspaceLeaf, private readonly plugin: SemanticAtlasPlugin) {
		super(leaf);
	}

	getViewType(): string { return VIEW_TYPE_STATISTICS; }
	getDisplayText(): string { return this.plugin.t('stats.title'); }
	override getIcon(): string { return 'bar-chart-3'; }

	override async onOpen(): Promise<void> {
		this.contentEl.empty();
		this.contentEl.addClass('semantic-atlas-statistics');
		this.contentEl.createEl('h2', { text: this.plugin.t('stats.title') });
		this.contentEl.createEl('p', { cls: 'semantic-atlas-message', text: this.plugin.t('stats.intro') });
		const indexing = this.contentEl.createDiv();
		this.renderIndexing(indexing);
		this.register(this.plugin.index.onChange(() => this.renderIndexing(indexing)));
		this.refreshButton = this.contentEl.createEl('button', { text: this.plugin.t('stats.refresh') });
		this.refreshButton.addEventListener('click', () => void this.refresh());
		this.status = this.contentEl.createEl('p', { attr: { role: 'status' } });
		this.body = this.contentEl.createDiv();
		await this.refresh();
	}

	private renderIndexing(body: HTMLElement): void {
		const t = this.plugin.t;
		body.empty();
		body.createEl('h3', { text: t('stats.index.title') });
		const state = this.plugin.index.getState();
		body.createEl('p', { text: t('stats.index.current', { count: state.indexedNotes, model: this.plugin.index.model.id }) });
		body.createEl('p', { cls: 'semantic-atlas-message', text: t('stats.index.explanation') });
		const runs = this.plugin.index.indexHistory();
		if (!runs.length) { body.createEl('p', { text: t('stats.index.none') }); return; }
		const scroll = body.createDiv({ cls: 'semantic-atlas-stats-scroll' });
		const table = scroll.createEl('table', { cls: 'semantic-atlas-stats-table' });
		const header = table.createEl('thead').createEl('tr');
		for (const key of ['date', 'model', 'status', 'indexed', 'failed', 'time', 'rate', 'total'] as const) {
			header.createEl('th', { text: t(`stats.index.${key}`), attr: { scope: 'col' } });
		}
		const rows = table.createEl('tbody');
		for (const run of runs) {
			const tr = rows.createEl('tr');
			const rate = run.activeMs > 0 ? run.indexed * 1000 / run.activeMs : null;
			const cells = [new Date(run.startedAt).toLocaleString(), run.model, t(`stats.index.status.${run.status}`),
				run.indexed.toLocaleString(), run.failed.toLocaleString(), t('stats.index.seconds', { value: (run.activeMs / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 }) }),
				formatIndexRate(rate, t) || '—', run.indexedTotal.toLocaleString()];
			for (const value of cells) tr.createEl('td', { text: value });
		}
	}

	override async onClose(): Promise<void> {
		this.ticket++;
		this.body = null;
		this.status = null;
		this.refreshButton = null;
		await Promise.resolve();
	}

	private async refresh(): Promise<void> {
		const ticket = ++this.ticket;
		const body = this.body;
		const status = this.status;
		const button = this.refreshButton;
		if (!body || !status || !button) return;
		body.empty();
		button.disabled = true;
		const files = this.app.vault.getMarkdownFiles();
		const incoming = new Map<string, number>();
		const resolved = this.app.metadataCache.resolvedLinks;
		for (const file of files) {
			for (const [target, count] of Object.entries(resolved[file.path] ?? {})) {
				incoming.set(target, (incoming.get(target) ?? 0) + count);
			}
		}
		const stats = new VaultStatistics();
		let failed = 0;
		try {
			for (let i = 0; i < files.length; i++) {
				if (ticket !== this.ticket) return;
				if (i % 20 === 0) status.setText(this.plugin.t('stats.scanning', { done: i, total: files.length }));
				const file = files[i]!;
				try {
					const content = await this.app.vault.cachedRead(file);
					if (ticket !== this.ticket) return;
					const cache = this.app.metadataCache.getFileCache(file);
					const offset = cache?.frontmatterPosition?.end.offset ?? 0;
					stats.add({
						path: file.path, folder: file.parent?.path ?? '/', bytes: file.stat.size,
						body: content.slice(offset), created: file.stat.ctime, modified: file.stat.mtime,
						cached: cache !== null, tags: cache ? getAllTags(cache) ?? [] : [],
						properties: cache?.frontmatter ?? null, headings: (cache?.headings ?? []).map((heading) => heading.level),
						resolved: sum(resolved[file.path]), unresolved: sum(this.app.metadataCache.unresolvedLinks[file.path]),
						incoming: incoming.get(file.path) ?? 0,
						tasks: (cache?.listItems ?? []).flatMap((item) => item.task === undefined ? [] : [item.task]),
					});
				} catch (error) {
					failed++;
					this.plugin.log.warn(`statistics: could not read ${file.path}`, error);
				}
			}
			if (ticket !== this.ticket) return;
			status.setText(failed ? this.plugin.t('stats.partial', { failed, total: files.length }) : this.plugin.t('stats.done', { total: files.length }));
			this.render(body, stats.result());
		} catch (error) {
			this.plugin.log.error('vault statistics', error);
			status.setText(this.plugin.t('stats.error', { message: error instanceof Error ? error.message : String(error) }));
		} finally {
			if (ticket === this.ticket) button.disabled = false;
		}
	}

	private render(body: HTMLElement, stats: VaultStatisticsResult): void {
		const t = this.plugin.t;
		const number = (value: number): string => value.toLocaleString(undefined, { maximumFractionDigits: 1 });
		const summary = body.createEl('dl', { cls: 'semantic-atlas-stats-summary' });
		const metric = (key: MessageKey, value: number): void => {
			summary.createEl('dt', { text: t(key) });
			summary.createEl('dd', { text: number(value) });
		};
		metric('stats.notes', stats.notes);
		metric('stats.bytes', stats.bytes);
		metric('stats.words', stats.words);
		metric('stats.characters', stats.characters);
		metric('stats.mean', stats.notes ? stats.words / stats.notes : 0);
		metric('stats.median', stats.medianWords);
		metric('stats.empty', stats.empty);
		metric('stats.cached', stats.cached);
		metric('stats.frontmatter', stats.frontmatter);
		metric('stats.untagged', stats.untagged);
		metric('stats.unlinked', stats.unlinked);
		metric('stats.resolved', stats.resolved);
		metric('stats.unresolved', stats.unresolved);
		metric('stats.headings', stats.headings);
		metric('stats.tasksOpen', stats.tasks.open);
		metric('stats.tasksDone', stats.tasks.done);
		metric('stats.tasksOther', stats.tasks.other);
		body.createEl('p', { cls: 'semantic-atlas-message', text: t('stats.method') });
		const table = (key: MessageKey, rows: Distribution[]): void => {
			body.createEl('h3', { text: t(key) });
			if (!rows.length) {
				body.createEl('p', { text: t('stats.none') });
				return;
			}
			const tableEl = body.createEl('table', { cls: 'semantic-atlas-stats-table' });
			const header = tableEl.createEl('thead').createEl('tr');
			header.createEl('th', { text: t('stats.category'), attr: { scope: 'col' } });
			header.createEl('th', { text: t('stats.count'), attr: { scope: 'col' } });
			const tbody = tableEl.createEl('tbody');
			for (const row of rows) {
				const tr = tbody.createEl('tr');
				tr.createEl('th', { text: row.name, attr: { scope: 'row' } });
				tr.createEl('td', { text: number(row.count) });
			}
		};
		table('stats.lengths', stats.lengths);
		table('stats.folders', stats.folders);
		table('stats.tags', stats.tags);
		table('stats.properties', stats.properties);
		table('stats.propertyTypes', stats.propertyTypes);
		table('stats.headingLevels', stats.headingLevels);
		table('stats.created', stats.created);
		table('stats.modified', stats.modified);
	}
}
