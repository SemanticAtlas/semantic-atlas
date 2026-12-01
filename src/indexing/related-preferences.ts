import type { NoteHit } from './service';

export type RelatedPreferenceKind = 'pinned' | 'hidden';

export interface RelatedPreference {
	source: string;
	target: string;
	kind: RelatedPreferenceKind;
}

export function readRelatedPreferences(value: unknown): RelatedPreference[] {
	if (!Array.isArray(value)) return [];
	const result: RelatedPreference[] = [];
	const positions = new Map<string, number>();
	for (const item of value) {
		if (typeof item !== 'object' || item === null) continue;
		const { source, target, kind } = item as Record<string, unknown>;
		if (typeof source !== 'string' || !source || typeof target !== 'string' || !target || source === target || (kind !== 'pinned' && kind !== 'hidden')) continue;
		const key = JSON.stringify([source, target]);
		const index = positions.get(key);
		const preference: RelatedPreference = { source, target, kind };
		if (index === undefined) {
			positions.set(key, result.length);
			result.push(preference);
		}
		else result[index] = preference;
	}
	return result;
}

export function selectRelatedHits(ranked: NoteHit[], pinned: NoteHit[], hidden: Set<string>, linked: Set<string>, limit: number): NoteHit[] {
	const pinnedIds = new Set(pinned.map((hit) => hit.id));
	const remaining = ranked.filter((hit) => !linked.has(hit.id) && !hidden.has(hit.id) && !pinnedIds.has(hit.id)).slice(0, limit);
	return [...pinned, ...remaining];
}

export function setRelatedPreference(entries: RelatedPreference[], source: string, target: string, kind: RelatedPreferenceKind | null): RelatedPreference[] {
	const rest = entries.filter((entry) => entry.source !== source || entry.target !== target);
	return kind ? [...rest, { source, target, kind }] : rest;
}

/** Update note and folder paths, or remove entries when a file or folder is deleted. */
export function moveRelatedPreferences(entries: RelatedPreference[], oldPath: string, newPath: string | null): RelatedPreference[] {
	const move = (path: string): string | null => {
		if (path !== oldPath && !path.startsWith(`${oldPath}/`)) return path;
		return newPath === null ? null : newPath + path.slice(oldPath.length);
	};
	return readRelatedPreferences(entries.flatMap(({ source, target, kind }) => {
		const nextSource = move(source);
		const nextTarget = move(target);
		return nextSource && nextTarget ? [{ source: nextSource, target: nextTarget, kind }] : [];
	}));
}
