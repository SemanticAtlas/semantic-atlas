import { MarkdownView, Notice, SuggestModal, TFile, type Editor } from 'obsidian';
import type SemanticAtlasPlugin from '../main';
import type { NoteHit } from '../indexing/service';
import { insertRelatedLink } from './editor-insert';

/** Explicitly insert one related-note link at the editor cursor. */
export class EditorSuggestions extends SuggestModal<NoteHit> {
	private readonly hits: NoteHit[];

	constructor(private readonly plugin: SemanticAtlasPlugin, private readonly editor: Editor, private readonly source: TFile) {
		super(plugin.app);
		const resolved = plugin.app.metadataCache.resolvedLinks;
		const linked = new Set(Object.keys(resolved[source.path] ?? {}));
		for (const [other, targets] of Object.entries(resolved)) if (source.path in targets) linked.add(other);
		this.hits = plugin.index.related(source.path, 30 + linked.size).filter((hit) => !linked.has(hit.id)).slice(0, 30);
		this.limit = 30;
		this.setPlaceholder(plugin.t('editorSuggestions.placeholder'));
		this.emptyStateText = plugin.t('editorSuggestions.empty');
	}

	getSuggestions(query: string): NoteHit[] {
		const term = query.trim().toLocaleLowerCase();
		return this.hits.filter((hit) => hit.id.toLocaleLowerCase().includes(term) && this.app.vault.getFileByPath(hit.id) instanceof TFile);
	}

	renderSuggestion(hit: NoteHit, el: HTMLElement): void {
		const file = this.app.vault.getFileByPath(hit.id);
		if (!(file instanceof TFile)) return;
		el.createDiv({ text: file.basename });
		el.createDiv({ cls: 'semantic-atlas-message', text: `${file.path} · ${hit.score.toFixed(2)}` });
	}

	onChooseSuggestion(hit: NoteHit): void {
		const view = this.app.workspace.getActiveViewOfType(MarkdownView);
		const file = this.app.vault.getFileByPath(hit.id);
		if (!(file instanceof TFile)) {
			new Notice(this.plugin.t('editorSuggestions.changed'));
			return;
		}
		try {
			const link = this.app.fileManager.generateMarkdownLink(file, this.source.path);
			if (!insertRelatedLink(this.editor, this.source, view, link)) new Notice(this.plugin.t('editorSuggestions.changed'));
		} catch (error) {
			this.plugin.log.error('insert related link', error);
			new Notice(this.plugin.t('editorSuggestions.error'));
		}
	}
}
