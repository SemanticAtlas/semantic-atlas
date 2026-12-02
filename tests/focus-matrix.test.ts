import { describe, expect, it } from 'vitest';
import type { AnalysisResult, Axis } from '@semanticatlas/core';
import { buildFocusMatrix, focusHeatScale } from '../src/analysis/focus-matrix';

const result = {
	clusters: [{ id: 1, name: 'Plants', members: ['a.md', 'b.md', 'missing.md'] }, { id: 2, name: 'Music', members: ['c.md'] }],
	notes: new Map([['a.md', { cluster: 1 }], ['b.md', { cluster: 1 }], ['missing.md', { cluster: 1 }], ['c.md', { cluster: 2 }]]),
} as unknown as AnalysisResult;
const axes: Axis[] = [{ id: 'Green', vector: Float32Array.of(1, 0) }, { id: 'Sound', vector: Float32Array.of(0, 1) }];
const vectors = new Map([['a.md', Float32Array.of(1, 0)], ['b.md', Float32Array.of(0, 1)], ['c.md', Float32Array.of(0.6, 0.8)], ['stale.md', Float32Array.of(1, 0)]]);

describe('focus matrix', () => {
	it('uses mean cosine scores, preserves missing notes in cluster totals, and counts the nearest axis', () => {
		const matrix = buildFocusMatrix(result, vectors, axes);
		expect(matrix.rows[0]!.members).toEqual(['a.md', 'b.md', 'missing.md']);
		expect(matrix.rows[0]!.cells[0]!.mean).toBeCloseTo(0.5);
		expect(matrix.rows[0]!.cells[0]!.notes.map((n) => n.id)).toEqual(['a.md', 'b.md']);
		expect(matrix.columns[0]!.nearest.map((n) => n.id)).toEqual(['a.md']);
		expect(matrix.columns[1]!.nearest.map((n) => n.id)).toEqual(['b.md', 'c.md']);
		expect(matrix.columns[0]!.mean).toBeCloseTo(1.6 / 3);
		expect(matrix.columns[0]!.notes).toHaveLength(3);
	});

	it('does not turn a missing or invalid vector into a zero similarity', () => {
		const invalid = new Map([['a.md', Float32Array.of(Number.NaN, 1)], ['b.md', Float32Array.of(1)], ['c.md', Float32Array.of(0, 0)]]);
		const matrix = buildFocusMatrix(result, invalid, axes);
		expect(matrix.rows[0]!.cells[0]!.mean).toBeNull();
		expect(matrix.columns[0]!.mean).toBeNull();
		expect(matrix.columns[0]!.nearest).toEqual([]);
		expect(buildFocusMatrix(result, vectors, [{ id: 'zero', vector: Float32Array.of(0, 0) }]).columns[0]!.mean).toBeNull();
		const mixed = buildFocusMatrix(result, vectors, [{ id: 'zero', vector: Float32Array.of(0, 0) }, axes[0]!]);
		expect(mixed.columns[0]!.mean).toBeNull();
		expect(mixed.columns[1]!.mean).toBeCloseTo(1.6 / 3);
	});

	it('uses a relative colour scale without replacing or changing the displayed mean', () => {
		const scale = focusHeatScale([0.3, 0.58, null]);
		expect(scale?.min).toBe(0.3);
		expect(scale?.max).toBe(0.58);
		expect(scale?.at(0.3)).toBe(0);
		expect(scale?.at(0.58)).toBe(1);
		expect(focusHeatScale([0.4])?.at(0.4)).toBe(0.5);
		expect(focusHeatScale([null])).toBeNull();
	});
});
