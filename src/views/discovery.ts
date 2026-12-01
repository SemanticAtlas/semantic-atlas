import { FuzzySuggestModal, Modal, Notice, Setting, TFile, type App } from 'obsidian';
import type SemanticAtlasPlugin from '../main';
import { dailyNotes, randomItem, semanticBridge } from '../discovery/algorithms';

class NoteChooser extends FuzzySuggestModal<TFile> {
	constructor(app: App, private readonly files: TFile[], private readonly choose: (file: TFile) => void) {
		super(app);
	}
	getItems(): TFile[] { return this.files; }
	getItemText(file: TFile): string { return file.path; }
	onChooseItem(file: TFile): void { this.choose(file); }
}

/** Explicit discovery actions; no notifications or note changes. */
export class DiscoveryModal extends Modal {
	private source: string | null;
	private target: string | null = null;
	private randomMode: 'all' | 'close' | 'old' | 'small' = 'all';
	private output: HTMLElement | null = null;

	constructor(app: App, private readonly plugin: SemanticAtlasPlugin) {
		super(app);
		this.source = app.workspace.getActiveFile()?.path ?? null;
	}

	override onOpen(): void {
		const t = this.plugin.t;
		this.setTitle(t('discovery.title'));
		const el = this.contentEl;
		el.createEl('p', { cls: 'semantic-atlas-message', text: t('discovery.intro') });
		new Setting(el).setName(t('discovery.random')).addDropdown((dropdown) => {
			for (const mode of ['all', 'close', 'old', 'small'] as const) dropdown.addOption(mode, t(`discovery.random.${mode}`));
			dropdown.setValue(this.randomMode).onChange((value) => {
				if (value === 'all' || value === 'close' || value === 'old' || value === 'small') this.randomMode = value;
			});
		}).addButton((button) => button.setButtonText(t('discovery.open')).onClick(() => void this.openRandom()));
		new Setting(el).setName(t('discovery.daily')).setDesc(t('discovery.daily.desc'))
			.addButton((button) => button.setButtonText(t('discovery.show')).onClick(() => this.showDaily()));
		new Setting(el).setName(t('discovery.walk')).setDesc(t('discovery.walk.desc'))
			.addButton((button) => button.setButtonText(t('discovery.open')).onClick(() => {
				this.close();
				void this.plugin.openExplorer(this.source);
			}));
		new Setting(el).setName(t('discovery.bridge')).setDesc(t('discovery.bridge.desc'))
			.addButton((button) => button.setButtonText(t('discovery.chooseStart')).onClick(() => this.chooseNote('source')))
			.addButton((button) => button.setButtonText(t('discovery.chooseEnd')).onClick(() => this.chooseNote('target')))
			.addButton((button) => button.setButtonText(t('discovery.show')).onClick(() => this.showBridge()));
		new Setting(el).setName(t('discovery.duplicates')).setDesc(t('discovery.duplicates.desc'))
			.addButton((button) => button.setButtonText(t('discovery.show')).onClick(() => this.showDuplicates()));
		new Setting(el).setName(t('answer.title')).setDesc(t('discovery.question.desc'))
			.addButton((button) => button.setButtonText(t('discovery.open')).onClick(() => {
				this.close();
				void this.plugin.openSearch();
			}));
		this.output = el.createDiv({ attr: { 'aria-live': 'polite' } });
		this.showEndpoints();
	}

	private showEndpoints(): void {
		const output = this.output;
		if (!output) return;
		output.empty();
		output.createEl('p', { text: this.plugin.t('discovery.endpoints', { start: this.source ?? '—', end: this.target ?? '—' }) });
	}

	private chooseNote(which: 'source' | 'target'): void {
		new NoteChooser(this.app, this.app.vault.getMarkdownFiles(), (file) => {
			if (which === 'source') this.source = file.path;
			else this.target = file.path;
			this.showEndpoints();
		}).open();
	}

	private files(): TFile[] { return this.app.vault.getMarkdownFiles(); }

	private async openRandom(): Promise<void> {
		const files = this.files();
		let candidates: TFile[] = [];
		if (this.randomMode === 'all') candidates = files.filter((file) => file.path !== this.source);
		else if (this.randomMode === 'old') {
			const sorted = files.filter((file) => file.path !== this.source).sort((a, b) => a.stat.mtime - b.stat.mtime);
			candidates = sorted.slice(0, Math.ceil(sorted.length / 2));
		} else if (this.randomMode === 'close') {
			if (!this.plugin.index.isReady() || !this.source || !this.plugin.index.hasNote(this.source)) {
				new Notice(this.plugin.t('discovery.needSource'));
				return;
			}
			candidates = this.plugin.index.related(this.source, 10).flatMap(({ id }) => {
				const file = this.app.vault.getFileByPath(id);
				return file instanceof TFile ? [file] : [];
			});
		} else {
			const result = this.plugin.analysis.result();
			if (!result || !this.plugin.analysis.isCurrent() || !result.clusters.length) {
				new Notice(this.plugin.t('discovery.needAnalysis'));
				return;
			}
			const groups = result.clusters.filter((group) => group.members.some((id) => id !== this.source && this.app.vault.getFileByPath(id) instanceof TFile))
				.sort((a, b) => a.size - b.size);
			const group = randomItem(groups.slice(0, Math.max(1, Math.ceil(groups.length / 2))));
			candidates = (group?.members ?? []).flatMap((id) => {
				const file = this.app.vault.getFileByPath(id);
				return file instanceof TFile && file.path !== this.source ? [file] : [];
			});
		}
		const file = randomItem(candidates);
		if (!file) {
			new Notice(this.plugin.t('discovery.empty'));
			return;
		}
		this.close();
		await this.app.workspace.getLeaf(false).openFile(file);
	}

	private showDaily(): void {
		const now = new Date();
		const day = `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
		const ids = dailyNotes(this.files().map((file) => ({ id: file.path, modified: file.stat.mtime })), day);
		this.renderPaths(this.plugin.t('discovery.daily'), ids);
	}

	private showBridge(): void {
		const result = this.plugin.analysis.result();
		if (!result || !this.plugin.analysis.isCurrent()) return this.showMessage('discovery.needAnalysis');
		if (!this.source || !this.target) return this.showMessage('discovery.chooseBoth');
		if (!result.notes.has(this.source) || !result.notes.has(this.target)) return this.showMessage('discovery.needIndexed');
		const path = semanticBridge(result, this.source, this.target);
		if (!path) return this.showMessage('discovery.noPath');
		if (path.some((id) => !this.app.vault.getFileByPath(id) || !this.plugin.index.hasNote(id))) return this.showMessage('discovery.stale');
		this.renderPaths(this.plugin.t('discovery.bridge'), path);
	}

	private showDuplicates(): void {
		const result = this.plugin.analysis.result();
		if (!result || !this.plugin.analysis.isCurrent()) return this.showMessage('discovery.needAnalysis');
		const output = this.output;
		if (!output) return;
		output.empty();
		output.createEl('h3', { text: this.plugin.t('discovery.duplicates') });
		output.createEl('p', { cls: 'semantic-atlas-message', text: this.plugin.t('discovery.duplicates.warning') });
		const pairs = result.nearDuplicates.filter((pair) => this.app.vault.getFileByPath(pair.a) && this.app.vault.getFileByPath(pair.b));
		if (!pairs.length) return this.showMessage('discovery.empty');
		const list = output.createEl('ul');
		const more = output.createEl('button', { text: this.plugin.t('discovery.more') });
		let shown = 0;
		const renderBatch = (): void => {
			for (const pair of pairs.slice(shown, shown + 50)) {
				const li = list.createEl('li');
				this.noteLink(li, pair.a);
				li.appendText(' ↔ ');
				this.noteLink(li, pair.b);
				li.appendText(` (${pair.similarity.toFixed(2)})`);
			}
			shown = Math.min(shown + 50, pairs.length);
			more.hidden = shown >= pairs.length;
		};
		more.addEventListener('click', renderBatch);
		renderBatch();
	}

	private showMessage(key: 'discovery.needAnalysis' | 'discovery.chooseBoth' | 'discovery.needIndexed' | 'discovery.noPath' | 'discovery.stale' | 'discovery.empty'): void {
		this.output?.empty();
		this.output?.createEl('p', { text: this.plugin.t(key) });
	}

	private renderPaths(title: string, ids: readonly string[]): void {
		const output = this.output;
		if (!output) return;
		output.empty();
		output.createEl('h3', { text: title });
		if (!ids.length) return this.showMessage('discovery.empty');
		const list = output.createEl('ol');
		for (const id of ids) this.noteLink(list.createEl('li'), id);
	}

	private noteLink(el: HTMLElement, path: string): void {
		const link = el.createEl('a', { text: path, href: '#', cls: 'internal-link' });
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
		this.output = null;
		this.contentEl.empty();
	}
}
