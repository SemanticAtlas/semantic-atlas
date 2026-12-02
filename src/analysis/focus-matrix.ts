import { scoreAxes, type AnalysisResult, type Axis } from '@semanticatlas/core';

export interface FocusNote { id: string; similarity: number }
export interface FocusCell { mean: number | null; notes: FocusNote[] }
export interface FocusColumn extends FocusCell { id: string; nearest: FocusNote[] }
export interface FocusRow { id: number; name: string; members: string[]; cells: FocusCell[] }
export interface FocusMatrix { columns: FocusColumn[]; rows: FocusRow[] }

/** A colour scale relative to the smallest and largest available matrix means. */
export function focusHeatScale(values: readonly (number | null)[]): { min: number; max: number; at(value: number): number } | null {
	let min = Infinity, max = -Infinity;
	for (const value of values) if (value !== null && Number.isFinite(value)) { min = Math.min(min, value); max = Math.max(max, value); }
	if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
	return { min, max, at: (value) => max === min ? 0.5 : Math.max(0, Math.min(1, (value - min) / (max - min))) };
}

const mean = (notes: readonly FocusNote[]): number | null => notes.length ? notes.reduce((sum, note) => sum + note.similarity, 0) / notes.length : null;
const rank = (notes: FocusNote[]): FocusNote[] => notes.sort((a, b) => b.similarity - a.similarity || a.id.localeCompare(b.id));

/** Cluster/axis cosine means and their exact contributing notes, based on the analysed snapshot. */
export function buildFocusMatrix(result: AnalysisResult, vectors: ReadonlyMap<string, Float32Array>, axes: readonly Axis[]): FocusMatrix {
	const rows = result.clusters.map((cluster): FocusRow => ({
		id: cluster.id, name: cluster.name, members: cluster.members.filter((id) => result.notes.has(id)),
		cells: axes.map(() => ({ mean: null, notes: [] })),
	}));
	if (!axes.length) return { columns: [], rows };
	const nonzero = (vector: Float32Array): boolean => vector.length > 0 && vector.every(Number.isFinite) && vector.some((value) => value !== 0);
	const dims = axes.find((axis) => nonzero(axis.vector))?.vector.length ?? 0;
	const valid = (vector: Float32Array): boolean => vector.length === dims && nonzero(vector);
	const validAxes = axes.filter((axis) => valid(axis.vector));
	const usable = new Map([...vectors].filter(([id, vector]) => result.notes.has(id) && valid(vector)));
	const scored = scoreAxes(usable, validAxes);
	const columns = axes.map((axis): FocusColumn => {
		const k = validAxes.indexOf(axis);
		const notes = k < 0 ? [] : rank([...scored.notes].flatMap(([id, value]) => Number.isFinite(value.scores[k]) ? [{ id, similarity: value.scores[k]! }] : []));
		return { id: axis.id, mean: mean(notes), notes, nearest: notes.filter((note) => scored.notes.get(note.id)?.nearest === axis.id) };
	});
	const byCluster = new Map(rows.map((row) => [row.id, row]));
	columns.forEach((column, k) => {
		for (const note of column.notes) {
			const cluster = result.notes.get(note.id)?.cluster;
			if (cluster !== undefined) byCluster.get(cluster)?.cells[k]?.notes.push(note);
		}
		for (const row of rows) row.cells[k]!.mean = mean(row.cells[k]!.notes);
	});
	return { columns, rows };
}
