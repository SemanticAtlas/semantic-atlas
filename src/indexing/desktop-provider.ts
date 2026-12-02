import type { WorkerLike } from '@semanticatlas/core';

export const PROVIDER_OFFER = 'semantic-atlas:desktop-provider-v1:offer';
export const PROVIDER_DISCOVER = 'semantic-atlas:desktop-provider-v1:discover';
export const PROVIDER_WITHDRAW = 'semantic-atlas:desktop-provider-v1:withdraw';

export interface DesktopProvider {
	version: 1;
	id: string;
	configured(): boolean;
	start(): Promise<WorkerLike>;
	configure(onAccepted: () => Promise<void>): void;
}

export function isDesktopProvider(value: unknown): value is DesktopProvider {
	if (!value || typeof value !== 'object') return false;
	const v = value as Record<string, unknown>;
	return v.version === 1 && typeof v.id === 'string' && typeof v.configured === 'function' &&
		typeof v.start === 'function' && typeof v.configure === 'function';
}
