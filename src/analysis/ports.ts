import type { IndexStore } from '@semanticatlas/core';

/** Index operations the analysis needs; the index lifecycle remains the host's responsibility. */
export interface AnalysisIndex {
	isReady(): boolean;
	revision(): number;
	noteVectors(): { ids: string[]; vectors: Float32Array; dims: number };
	embedText(text: string): Promise<Float32Array>;
	indexStore(): Pick<IndexStore, 'analysis' | 'setAnalysis'> | null;
}
