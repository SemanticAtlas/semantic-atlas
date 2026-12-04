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

/** Factor applied to every node radius of the link graph (setting of each graph view). */
export const DEFAULT_NODE_SCALE = 1;
export const NODE_SCALE_LIMITS = Object.freeze({ min: 0.25, max: 4, step: 0.25 });

export function readNodeScale(value: unknown): number {
	if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_NODE_SCALE;
	const { min, max, step } = NODE_SCALE_LIMITS;
	return Math.min(max, Math.max(min, Math.round(value / step) * step));
}
