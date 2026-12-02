import { getAllTags, type App } from 'obsidian';
import type { DocumentSource } from '../analysis/document-collection';

/** Read only the Obsidian note and metadata required by the analysis. */
export async function readAnalysisDocument(app: App, id: string): Promise<DocumentSource> {
	const file = app.vault.getFileByPath(id);
	const cache = file ? app.metadataCache.getFileCache(file) : null;
	return {
		title: file?.basename ?? id,
		cache,
		content: file ? await app.vault.cachedRead(file) : '',
		tags: cache ? (getAllTags(cache) ?? []) : [],
	};
}
