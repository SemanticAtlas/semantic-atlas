import { MarkdownView, Modal, Notice, Plugin, PluginSettingTab, SecretComponent, Setting, TFile, getLanguage, type App } from 'obsidian';
import { randomUUID } from 'node:crypto';
import type { Server } from 'node:http';
import { READ_API_DISCOVER, type ReadApi } from '../../src/integration/read-api';
import { applyIfUnchanged, editDiff, type ProposedEdit } from '../../src/research/edits';
import { allowed, parseFolders } from './access';
import { startServer } from './server';

interface Settings { port: number; secretId: string; folders: string; mode: 'read' | 'write' }
const defaults: Settings = { port: 27124, secretId: '', folders: '', mode: 'read' };
class Review extends Modal {
	private finished = false;
	constructor(app: App, private readonly plugin: Companion, private readonly id: string, private readonly edit: ProposedEdit) { super(app); }
	override onOpen(): void {
		this.setTitle(this.plugin.fr ? 'Proposition de modification MCP' : 'MCP edit proposal');
		this.contentEl.createEl('p', { text: this.edit.path });
		const pre = this.contentEl.createEl('pre', { cls: 'semantic-atlas-mcp-diff' });
		for (const line of editDiff(this.edit.before, this.edit.content)) {
			pre.createDiv({ cls: `semantic-atlas-mcp-${line.kind}`, text: `${line.kind === 'added' ? '+' : line.kind === 'removed' ? '−' : ' '} ${line.text}` });
		}
		const status = this.contentEl.createEl('p');
		new Setting(this.contentEl).addButton((button) => button.setButtonText(this.plugin.fr ? 'Refuser' : 'Reject').onClick(() => this.close())).addButton((button) => button.setButtonText(this.plugin.fr ? 'Appliquer' : 'Apply').setCta().onClick(async () => {
			button.setDisabled(true);
			try { await this.plugin.apply(this.id, this.edit); this.finished = true; this.plugin.finish(this.id, 'applied'); this.close(); }
			catch { this.finished = true; this.plugin.finish(this.id, 'conflict'); status.setText(this.plugin.fr ? 'Modification impossible : note ou autorisations modifiées.' : 'Cannot apply: note or permissions changed.'); }
		}));
	}
	override onClose(): void { if (!this.finished) this.plugin.finish(this.id, 'rejected'); this.contentEl.empty(); }
}

export default class Companion extends Plugin {
	override settings: Settings = { ...defaults };
	server: Server | null = null;
	starting = false;
	private generation = 0;
	readonly proposals = new Map<string, string>();
	get fr(): boolean { return getLanguage().toLowerCase().startsWith('fr'); }
	override async onload(): Promise<void> {
		const saved: unknown = await this.loadData();
		if (saved && typeof saved === 'object') {
			const s = saved as Partial<Settings>;
			this.settings = { port: Number.isInteger(s.port) && s.port! >= 1024 && s.port! <= 65535 ? s.port! : defaults.port, secretId: typeof s.secretId === 'string' ? s.secretId : '', folders: typeof s.folders === 'string' ? s.folders : '', mode: s.mode === 'write' ? 'write' : 'read' };
		}
		this.addSettingTab(new CompanionSettings(this.app, this));
	}
	override onunload(): void { this.stop(); }
	async save(): Promise<void> { await this.saveData(this.settings); }
	stop(): void { this.generation++; for (const [id, status] of this.proposals) if (status === 'pending_review') this.proposals.set(id, 'cancelled'); const server = this.server; this.server = null; server?.closeAllConnections(); server?.close(); }
	api(): ReadApi | null {
		let found: ReadApi | null = null;
		this.app.workspace.trigger(READ_API_DISCOVER, (api: ReadApi) => { if (api?.version === 1) found = api; });
		return found;
	}
	async start(): Promise<void> {
		if (this.server || this.starting) return;
		const key = this.app.secretStorage.getSecret(this.settings.secretId);
		if (!key || key.length < 32 || !parseFolders(this.settings.folders).length || !this.api()) throw new Error('configuration');
		this.starting = true;
		const generation = this.generation;
		try {
			const server = await startServer(this.settings.port, {
				secret: () => this.app.secretStorage.getSecret(this.settings.secretId),
				folders: () => parseFolders(this.settings.folders),
				writeEnabled: () => !!this.server && this.settings.mode === 'write',
				api: () => this.api(),
				read: async (path) => { const f = this.app.vault.getFileByPath(path); if (!(f instanceof TFile)) throw new Error('Note unavailable'); return this.app.vault.read(f); },
				propose: (path, before, content) => this.propose({ path, before, content }),
				proposalStatus: (id) => this.proposals.get(id) ?? 'unknown',
			});
			if (generation !== this.generation) { server.closeAllConnections(); server.close(); return; }
			this.server = server;
		} finally { this.starting = false; }
	}
	async propose(edit: ProposedEdit): Promise<string> {
		if ([...this.proposals.values()].includes('pending_review')) throw new Error('A proposal is already awaiting review');
		const f = this.app.vault.getFileByPath(edit.path);
		if (!(f instanceof TFile) || await this.app.vault.read(f) !== edit.before) throw new Error('Note changed or unavailable');
		if (!this.server || this.settings.mode !== 'write' || !allowed(edit.path, parseFolders(this.settings.folders)) || [...this.proposals.values()].includes('pending_review')) throw new Error('Permission changed or proposal pending');
		if (this.proposals.size >= 100) this.proposals.delete(this.proposals.keys().next().value!);
		const id = randomUUID(); this.proposals.set(id, 'pending_review'); new Review(this.app, this, id, edit).open(); return id;
	}
	finish(id: string, state: string): void { if (this.proposals.get(id) === 'pending_review') this.proposals.set(id, state); }
	async apply(id: string, edit: ProposedEdit): Promise<void> {
		if (this.proposals.get(id) !== 'pending_review') throw new Error('Proposal cancelled');
		if (!this.server || this.settings.mode !== 'write' || !allowed(edit.path, parseFolders(this.settings.folders))) throw new Error('Permission changed');
		const file = this.app.vault.getFileByPath(edit.path);
		if (!(file instanceof TFile)) throw new Error('Note unavailable');
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) if (leaf.view instanceof MarkdownView && leaf.view.file?.path === edit.path && leaf.view.editor.getValue() !== edit.before) throw new Error('Editor changed');
		await this.app.vault.process(file, (current) => {
			if (!this.server || this.proposals.get(id) !== 'pending_review' || this.settings.mode !== 'write' || !allowed(edit.path, parseFolders(this.settings.folders))) throw new Error('Permission changed');
			return applyIfUnchanged(current, edit);
		});
	}
}
class CompanionSettings extends PluginSettingTab {
	constructor(app: App, private readonly companion: Companion) { super(app, companion); }
	override display(): void {
		const p = this.companion, fr = p.fr, el = this.containerEl; el.empty();
		el.createEl('p', { text: fr ? 'Serveur arrêté au démarrage. Un client distant peut transmettre les notes consultées à son fournisseur IA.' : 'Server starts stopped. A client may send retrieved notes to its AI provider.' });
		new Setting(el).setName(fr ? 'Secret MCP' : 'MCP secret').setDesc(fr ? 'Créer un secret dans Obsidian (32 caractères ou plus), puis le sélectionner. Utiliser sa valeur comme jeton Bearer côté client.' : 'Create an Obsidian secret of at least 32 characters and select it. Use its value as the client Bearer token.');
		new SecretComponent(this.app, el).setValue(p.settings.secretId).onChange((id) => { p.stop(); p.settings.secretId = id ?? '';  void p.save(); });
		new Setting(el).setName(fr ? 'Dossiers autorisés' : 'Allowed folders').setDesc(fr ? 'Un chemin relatif par ligne ; « . » autorise tout le coffre. Vide interdit tout accès.' : 'One relative path per line; “.” allows the entire vault. Empty denies all access.').addTextArea((input) => input.setValue(p.settings.folders).onChange((v) => { p.stop(); p.settings.folders = v; void p.save(); }));
		new Setting(el).setName(fr ? 'Accès' : 'Access').setDesc(fr ? 'Toute écriture exige une validation humaine dans Obsidian.' : 'Every edit requires human approval in Obsidian.').addDropdown((input) => input.addOption('read', fr ? 'Lecture seule' : 'Read only').addOption('write', fr ? 'Lecture et propositions de modification' : 'Read and propose edits').setValue(p.settings.mode).onChange((v) => { p.stop(); p.settings.mode = v === 'write' ? 'write' : 'read'; void p.save(); }));
		new Setting(el).setName('Port').addText((input) => input.setValue(String(p.settings.port)).onChange((v) => { const n = Number(v); if (Number.isInteger(n) && n >= 1024 && n <= 65535) { p.stop(); p.settings.port = n; void p.save(); } }));
		new Setting(el).setName(fr ? 'Serveur MCP local' : 'Local MCP server').setDesc(p.server ? `http://127.0.0.1:${p.settings.port}/mcp` : (fr ? 'Arrêté' : 'Stopped')).addButton((button) => button.setButtonText(p.server ? (fr ? 'Arrêter' : 'Stop') : (fr ? 'Démarrer' : 'Start')).onClick(async () => { if (p.server) p.stop(); else { try { await p.start(); } catch { new Notice(fr ? 'Vérifiez Semantic Atlas, le secret, les dossiers autorisés et le port.' : 'Check Semantic Atlas, the secret, authorized folders and port.'); } } this.display(); }));
	}
}
