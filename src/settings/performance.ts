import { threadsFor } from '../indexing/threads';

export const PERFORMANCE_PRESETS = ['auto', 'economy', 'balanced', 'performance', 'custom'] as const;
export type PerformancePreset = (typeof PERFORMANCE_PRESETS)[number];

export function readPerformancePreset(value: unknown): PerformancePreset {
	return PERFORMANCE_PRESETS.find((preset) => preset === value) ?? 'auto';
}

export interface DeviceCapabilities {
	mobile: boolean;
	cores: number | undefined;
	sharedMemory: boolean;
}

/** Estimates sensible defaults from logical cores; it is not a CPU, GPU or memory benchmark. */
export function performanceDefaults(preset: PerformancePreset, customThreads: number, device: DeviceCapabilities): { threads: number; shadows: boolean } {
	const cores = typeof device.cores === 'number' && Number.isFinite(device.cores) && device.cores >= 1 ? Math.floor(device.cores) : 4;
	const profile = preset === 'auto' ? (device.mobile || cores <= 2 ? 'economy' : 'balanced') : preset;
	const requested = profile === 'custom' ? threadsFor(customThreads, cores)
		: profile === 'economy' ? 1
			: profile === 'performance' ? Math.min(8, Math.max(1, Math.floor(cores * 0.75)))
				: threadsFor(0, cores);
	return { threads: device.mobile || !device.sharedMemory ? 1 : requested, shadows: profile !== 'economy' };
}
