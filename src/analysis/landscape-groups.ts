import { clusterGrowth, scoreAxes, type AnalysisResult, type Axis, type Period } from '@semanticatlas/core';

export type LandscapeColour = 'cluster' | 'nearest' | 'relevance';
export interface LandscapeGroups {
	groups: { id: number; name: string; stability?: number }[];
	byNote: Map<string, number>;
}

/** Group notes consistently in the map and timeline. Relevance is shown in centile bands. */
export function landscapeGroups(result: AnalysisResult, mode: LandscapeColour, vectors: ReadonlyMap<string, Float32Array>, axes: readonly Axis[], missing: string): LandscapeGroups {
	if (mode === 'cluster') return {
		groups: result.clusters.map((c) => ({ id: c.id, name: c.name, stability: c.stability })),
		byNote: new Map([...result.notes].map(([id, note]) => [id, note.cluster])),
	};
	const scored = scoreAxes(vectors, axes).notes;
	const groups = mode === 'nearest'
		? axes.map((a, id) => ({ id, name: a.id }))
		: [0, 1, 2, 3, 4].map((id) => ({ id, name: `${id * 20}–${id === 4 ? 100 : id * 20 + 19} %` }));
	const missingId = groups.length;
	const byNote = new Map<string, number>();
	for (const id of result.notes.keys()) {
		const score = scored.get(id);
		const group = !score ? missingId : mode === 'nearest' ? axes.findIndex((a) => a.id === score.nearest) : Math.min(4, Math.floor(score.relevanceCentile / 20));
		byNote.set(id, group < 0 ? missingId : group);
	}
	if ([...byNote.values()].includes(missingId)) groups.push({ id: missingId, name: missing });
	return { groups, byNote };
}

export function landscapeGrowth(groups: LandscapeGroups, dates: ReadonlyMap<string, number>, period: Period, allowed: ReadonlySet<string>) {
	const selected = new Map([...groups.byNote].filter(([id]) => allowed.has(id)));
	const selectedDates = new Map([...dates].filter(([id]) => selected.has(id)));
	const growth = clusterGrowth(selected, selectedDates, period);
	const rows = groups.groups.map((group) => ({ ...group, counts: growth.counts.get(group.id) ?? new Array<number>(growth.periods.length).fill(0), undated: growth.undated.get(group.id) ?? 0 }));
	return { periods: growth.periods, rows, max: Math.max(0, ...rows.flatMap((row) => row.counts)) };
}

export function titleMatches(title: string, query: string): boolean {
	const normalise = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase();
	const text = normalise(title);
	return normalise(query).trim().split(/\s+/).every((word) => text.includes(word));
}

export function inDateRange(timestamp: number | undefined, from: string, to: string): boolean {
	if (!from && !to) return true;
	if (timestamp === undefined || !Number.isFinite(timestamp)) return false;
	const date = new Date(timestamp);
	if (!Number.isFinite(date.getTime())) return false;
	const day = date.toISOString().slice(0, 10);
	return (!from || day >= from) && (!to || day <= to);
}
