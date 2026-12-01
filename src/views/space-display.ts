export const SPACE_PROJECTIONS = ['perspective', 'orthographic'] as const;
export const SPACE_LIGHTING = ['interior', 'exterior', 'zenith'] as const;
export const SPACE_APPEARANCES = ['auto', 'dark', 'light'] as const;

export interface SpaceDisplay {
	projection: (typeof SPACE_PROJECTIONS)[number];
	lighting: (typeof SPACE_LIGHTING)[number];
	appearance: (typeof SPACE_APPEARANCES)[number];
	exposure: number;
	shadows: boolean;
}

export const DEFAULT_SPACE_DISPLAY: Readonly<SpaceDisplay> = Object.freeze({
	projection: 'perspective', lighting: 'exterior', appearance: 'auto', exposure: 1, shadows: true,
});

export function readSpaceDisplay(value: unknown): SpaceDisplay {
	const state = typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
	const oneOf = <T extends string>(input: unknown, choices: readonly T[], fallback: T): T =>
		typeof input === 'string' && choices.some((item) => item === input) ? input as T : fallback;
	return {
		projection: oneOf(state.projection, SPACE_PROJECTIONS, DEFAULT_SPACE_DISPLAY.projection),
		lighting: oneOf(state.lighting, SPACE_LIGHTING, DEFAULT_SPACE_DISPLAY.lighting),
		appearance: oneOf(state.appearance, SPACE_APPEARANCES, DEFAULT_SPACE_DISPLAY.appearance),
		exposure: typeof state.exposure === 'number' && Number.isFinite(state.exposure) ? Math.min(2, Math.max(0.25, state.exposure)) : 1,
		shadows: typeof state.shadows === 'boolean' ? state.shadows : DEFAULT_SPACE_DISPLAY.shadows,
	};
}
