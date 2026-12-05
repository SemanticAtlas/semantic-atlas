import { describe, expect, it } from 'vitest';
import type { AnalysisResult } from '@semanticatlas/core';
import { analysisFingerprint, decodeSharedAnalysis, encodeSharedAnalysis, sharedWriteDelay } from '../src/analysis/share';
import { decodeSafetensors } from '../src/indexing/safetensors';

const ids = ['a.md', 'b.md', 'c.md'];
const note = (cluster: number, x: number, extra: Partial<AnalysisResult['notes'] extends Map<string, infer V> ? V : never> = {}) => ({
	cluster, stability: 0.9, role: 'core' as const, participation: 0.1, withinModuleZ: 1.5, centrality: 0.8, isolation: 0.2, isolationCentile: 40,
	pagerank: 0.3, betweenness: 0.05, coreNumber: 2, articulation: false, x, y: -x, ...extra,
});
const result: AnalysisResult = {
	mode: 'meaning',
	k: 2,
	hubSkewness: 0.4,
	hubCorrection: 'none',
	clusters: [
		{ id: 7, name: 'Jazz, bebop', manual: false, terms: ['jazz', 'bebop'], size: 2, stability: 0.95, conductance: 0.1, silhouette: 0.3, members: ['b.md', 'a.md'] },
		{ id: 9, name: 'Bread', manual: true, terms: ['bread'], size: 1, stability: 1, conductance: 0, silhouette: Number.NaN, members: ['c.md'] },
	],
	notes: new Map([
		['a.md', note(7, 1)],
		['b.md', note(7, 2, { role: 'connector', articulation: true })],
		['c.md', note(9, Number.NaN, { role: 'peripheral', isolation: Number.NaN })],
	]),
	nearDuplicates: [{ a: 'a.md', b: 'b.md', similarity: 0.97 }],
	quality: { modularity: 0.4, silhouette: 0.2, clusterCount: 2, sizes: [2, 1], mergedClusters: 0 },
	similarityCentiles: Float64Array.from({ length: 101 }, (_, i) => i / 100),
	knn: { k: 2, neighbours: Uint32Array.of(1, 2, 0, 2, 0, 1), similarities: Float32Array.of(0.9, 0.1, 0.9, 0.2, 0.1, 0.2) },
	suggestions: {
		items: [{ a: 'a.md', b: 'c.md', score: 0.5, cosine: 0.5, adamicAdar: 0, tagJaccard: 0, commonNeighbours: [], sharedTags: [], twoHop: false }],
		evaluation: { status: 'insufficient', links: 1, positives: 0 },
		weights: { adamicAdar: 0, tags: 0 },
	},
};
const meta = { fingerprint: 'f1', createdAt: 123, modelId: 'qwen3-0.6b-q8_0' };

describe('analysis shared by a computer', () => {
	it('round-trips every field of the analysis, in a standard safetensors file', () => {
		const bytes = encodeSharedAnalysis(result, ids, meta);
		const st = decodeSafetensors(bytes);
		expect(st.metadata.format).toBe('semantic-atlas-analysis-1');
		expect(st.tensors.get('cluster')!.dtype).toBe('I32');
		expect(st.tensors.get('knn_neighbours')!.shape).toEqual([3, 2]);
		const back = decodeSharedAnalysis(bytes);
		expect(back.meta).toEqual({ ...meta, ids });
		const r = back.result;
		expect(r.mode).toBe('meaning');
		expect(r.k).toBe(2);
		expect(r.clusters).toEqual(result.clusters.map((c) => ({ ...c, silhouette: Number.isNaN(c.silhouette) ? Number.NaN : c.silhouette })));
		expect([...r.notes.keys()]).toEqual(ids);
		const b = r.notes.get('b.md')!;
		const expected = note(7, 2, { role: 'connector', articulation: true });
		for (const [key, value] of Object.entries(expected)) {
			const got = b[key as keyof typeof b];
			if (typeof value === 'number') expect(got as number).toBeCloseTo(value, 5);
			else expect(got).toBe(value);
		}
		expect(Number.isNaN(r.notes.get('c.md')!.x)).toBe(true);
		expect(Number.isNaN(r.notes.get('c.md')!.isolation)).toBe(true);
		expect(Array.from(r.knn.neighbours)).toEqual([1, 2, 0, 2, 0, 1]);
		expect(r.similarityCentiles).toEqual(result.similarityCentiles);
		expect(r.nearDuplicates).toEqual(result.nearDuplicates);
		expect(r.quality).toEqual(result.quality);
		expect(r.suggestions).toEqual(result.suggestions);
	});

	it('fingerprints the notes analysed and their content, whatever their order', async () => {
		const one = await analysisFingerprint([['a.md', 'h1'], ['b.md', 'h2']]);
		expect(one).toMatch(/^[0-9a-f]{64}$/);
		expect(await analysisFingerprint([['b.md', 'h2'], ['a.md', 'h1']])).toBe(one);
		expect(await analysisFingerprint([['a.md', 'h1'], ['b.md', 'h3']])).not.toBe(one);
		expect(await analysisFingerprint([['a.md', 'h1']])).not.toBe(one);
	});

	it('refuses another file', () => {
		const bytes = encodeSharedAnalysis(result, ids, meta);
		expect(() => decodeSharedAnalysis(bytes.subarray(0, 20))).toThrow();
	});
});

describe('shared analysis writes', () => {
	it('writes at most every ten minutes, the latest analysis at the end of the window', () => {
		expect(sharedWriteDelay(null, 0)).toBe(0);
		expect(sharedWriteDelay(0, 4 * 60_000)).toBe(6 * 60_000);
		expect(sharedWriteDelay(0, 10 * 60_000)).toBe(0);
		expect(sharedWriteDelay(0, 25 * 60_000)).toBe(0);
	});
});
