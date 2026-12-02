import type { IndexStore } from '@semanticatlas/core';

/** Index operations the analysis needs; the index lifecycle remains the host's responsibility. */
export interface AnalysisIndex {
	isReady(): boolean;
	/** Indexing activity controls when background analysis may start. */
	getState(): { phase: string; batch?: { processed: number; total: number } | null };
	revision(): number;
	noteVectors(): { ids: string[]; vectors: Float32Array; dims: number };
	embedText(text: string): Promise<Float32Array>;
	indexStore(): Pick<IndexStore, 'analysis' | 'setAnalysis'> | null;
}
