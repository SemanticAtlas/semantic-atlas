export interface RelationsForces {
	centre: number;
	repulsion: number;
	links: number;
	linkDistance: number;
}

export const DEFAULT_RELATIONS_FORCES: Readonly<RelationsForces> = Object.freeze({
	centre: 0.05,
	repulsion: 30,
	links: 1,
	linkDistance: 30,
});

export const RELATIONS_FORCE_LIMITS: readonly [keyof RelationsForces, number, number, number][] = [
	['centre', 0, 0.3, 0.01],
	['repulsion', 0, 200, 5],
	['links', 0, 2, 0.1],
	['linkDistance', 5, 120, 5],
];

export function readRelationsForces(value: unknown): RelationsForces {
	const raw = typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
	const forces = { ...DEFAULT_RELATIONS_FORCES };
	for (const [key, min, max] of RELATIONS_FORCE_LIMITS) {
		const n = raw[key];
		if (typeof n === 'number' && Number.isFinite(n)) forces[key] = Math.min(max, Math.max(min, n));
	}
	return forces;
}
