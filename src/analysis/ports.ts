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
	/** True on a device that reads a snapshot shared by another one. */
	isReadOnly?(): boolean;
	/** See `analysisFingerprint`: the notes `ids` and their content hashes. */
	contentFingerprint?(ids: readonly string[]): Promise<string>;
	/** A file of the shared snapshot folder, or null. */
	readShared?(name: string): Promise<Uint8Array | null>;
	/** Writes a file into the shared snapshot folder when sharing is on; false otherwise. */
	writeShared?(name: string, bytes: Uint8Array): Promise<boolean>;
	/** Key of this vault's data on the device. */
	dataKey?(): string;
	/** Model of the vectors in use. */
	modelId?(): string;
}
