/**
 * The analysis of a computer, shared with phones and tablets next to the index snapshot, so that
 * they do not compute it again (about 50 s for 13,600 notes on a phone). A standard safetensors
 * file `analysis.safetensors`: one tensor per measure of the notes (in the order of `ids`), the
 * nearest neighbours, the centiles; clusters, near duplicates, quality and suggestions as JSON
 * metadata. Its `fingerprint` (the notes analysed and their content hashes) tells a reader
 * whether it matches the snapshot it has read.
 */
import type { AnalysisResult, ClusterInfo, NoteAnalysis, Role } from '@semanticatlas/core';
import { decodeSafetensors, encodeSafetensors, type Tensor } from '../indexing/safetensors';

export const ANALYSIS_FILE = 'analysis.safetensors';
const FORMAT = 'semantic-atlas-analysis-1';
const ROLES: Role[] = ['core', 'connector', 'peripheral'];
const FLOATS = ['stability', 'participation', 'withinModuleZ', 'centrality', 'isolation', 'isolationCentile', 'pagerank', 'betweenness', 'x', 'y'] as const;

export interface SharedAnalysisMeta {
	/** See `analysisFingerprint`. */
	fingerprint: string;
	createdAt: number;
	modelId: string;
}

/** SHA-256 of the notes analysed and their content hashes, whatever their order. */
export async function analysisFingerprint(entries: Iterable<readonly [string, string]>): Promise<string> {
	const lines = [...entries].map(([id, hash]) => `${id}\u0000${hash}`).sort();
	const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(lines.join('\n')));
	return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Bytes of the analysis of the notes `ids` (the order of its kNN rows). */
export function encodeSharedAnalysis(result: AnalysisResult, ids: readonly string[], meta: SharedAnalysisMeta): Uint8Array {
	const n = ids.length;
	const index = new Map(ids.map((id, i) => [id, i]));
	const notes = ids.map((id) => {
		const a = result.notes.get(id);
		if (!a) throw new Error(`The analysis has no note ${id}`);
		return a;
	});
	const tensors: Tensor[] = [
		{ name: 'cluster', dtype: 'I32', shape: [n], data: Int32Array.from(notes, (a) => a.cluster) },
		{ name: 'core_number', dtype: 'I32', shape: [n], data: Int32Array.from(notes, (a) => a.coreNumber) },
		{ name: 'role', dtype: 'I8', shape: [n], data: Int8Array.from(notes, (a) => Math.max(0, ROLES.indexOf(a.role))) },
		{ name: 'articulation', dtype: 'I8', shape: [n], data: Int8Array.from(notes, (a) => (a.articulation ? 1 : 0)) },
		...FLOATS.map((f): Tensor => ({ name: f, dtype: 'F32', shape: [n], data: Float32Array.from(notes, (a) => a[f]) })),
		{ name: 'knn_neighbours', dtype: 'U32', shape: [n, result.knn.k], data: result.knn.neighbours },
		{ name: 'knn_similarities', dtype: 'F32', shape: [n, result.knn.k], data: result.knn.similarities },
		{ name: 'similarity_centiles', dtype: 'F64', shape: [result.similarityCentiles.length], data: result.similarityCentiles },
	];
	// Cluster members as positions in `ids`, which is shorter than repeating the paths.
	const clusters = result.clusters.map((c) => ({ ...c, silhouette: Number.isFinite(c.silhouette) ? c.silhouette : null, members: c.members.map((m) => index.get(m) ?? -1) }));
	const rest = {
		mode: result.mode ?? 'meaning',
		k: result.k,
		hubSkewness: result.hubSkewness,
		hubCorrection: result.hubCorrection,
		clusters,
		nearDuplicates: result.nearDuplicates,
		quality: { ...result.quality, silhouette: Number.isFinite(result.quality.silhouette) ? result.quality.silhouette : null },
		suggestions: result.suggestions,
	};
	return encodeSafetensors(tensors, {
		format: FORMAT,
		fingerprint: meta.fingerprint,
		createdAt: String(meta.createdAt),
		modelId: meta.modelId,
		ids: JSON.stringify(ids),
		analysis: JSON.stringify(rest),
	});
}

/** The analysis and what it was made from; throws for another file. */
export function decodeSharedAnalysis(bytes: Uint8Array): { result: AnalysisResult; meta: SharedAnalysisMeta & { ids: string[] } } {
	const { tensors, metadata } = decodeSafetensors(bytes);
	if (metadata.format !== FORMAT) throw new Error('Not a shared analysis');
	const ids = JSON.parse(metadata.ids ?? '[]') as string[];
	const rest = JSON.parse(metadata.analysis ?? '{}') as Omit<AnalysisResult, 'notes' | 'knn' | 'similarityCentiles' | 'clusters'> & {
		clusters: (Omit<ClusterInfo, 'members' | 'silhouette'> & { members: number[]; silhouette: number | null })[];
		quality: AnalysisResult['quality'] & { silhouette: number | null };
	};
	const get = (name: string) => {
		const t = tensors.get(name);
		if (!t || t.shape[0] !== ids.length) throw new Error(`The shared analysis has no ${name}`);
		return t.data;
	};
	const cluster = get('cluster');
	const core = get('core_number');
	const role = get('role');
	const articulation = get('articulation');
	const floats = Object.fromEntries(FLOATS.map((f) => [f, get(f)])) as unknown as Record<(typeof FLOATS)[number], ArrayLike<number>>;
	const notes = new Map<string, NoteAnalysis>();
	ids.forEach((id, i) => {
		notes.set(id, {
			cluster: cluster[i]!,
			stability: floats.stability[i]!,
			role: ROLES[role[i]!] ?? 'peripheral',
			participation: floats.participation[i]!,
			withinModuleZ: floats.withinModuleZ[i]!,
			centrality: floats.centrality[i]!,
			isolation: floats.isolation[i]!,
			isolationCentile: floats.isolationCentile[i]!,
			pagerank: floats.pagerank[i]!,
			betweenness: floats.betweenness[i]!,
			coreNumber: core[i]!,
			articulation: articulation[i] === 1,
			x: floats.x[i]!,
			y: floats.y[i]!,
		});
	});
	const neighbours = tensors.get('knn_neighbours');
	const similarities = tensors.get('knn_similarities');
	const centiles = tensors.get('similarity_centiles');
	const result: AnalysisResult = {
		...rest,
		quality: { ...rest.quality, silhouette: rest.quality.silhouette ?? Number.NaN },
		clusters: rest.clusters.map((c) => ({ ...c, silhouette: c.silhouette ?? Number.NaN, members: c.members.filter((m) => m >= 0).map((m) => ids[m]!) })),
		notes,
		knn: { k: rest.k, neighbours: neighbours ? Uint32Array.from(neighbours.data) : new Uint32Array(0), similarities: similarities ? Float32Array.from(similarities.data) : new Float32Array(0) },
		similarityCentiles: centiles ? Float64Array.from(centiles.data) : new Float64Array(0),
	};
	return { result, meta: { fingerprint: metadata.fingerprint ?? '', createdAt: Number(metadata.createdAt), modelId: metadata.modelId ?? '', ids } };
}

/** At most one write of the shared analysis per this time (the file grows with the vault). */
export const SHARED_ANALYSIS_INTERVAL_MS = 10 * 60_000;

/** Milliseconds to wait before writing the shared analysis (0: now), given the last write. */
export function sharedWriteDelay(lastWrite: number | null, now: number): number {
	if (lastWrite === null) return 0;
	return Math.max(0, lastWrite + SHARED_ANALYSIS_INTERVAL_MS - now);
}
