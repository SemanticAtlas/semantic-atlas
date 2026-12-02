import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AnalysisResult } from '@semanticatlas/core';
import { AnalysisService, type AnalysisDeps } from '../src/analysis/service';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

function fixture() {
	const state: { phase: string; batch?: { processed: number; total: number } | null } = { phase: 'indexing' };
	let revision = 1;
	const index = { isReady: () => true, revision: () => revision, getState: () => state, indexStore: () => null };
	const service = new AnalysisService({ index, log: { error: vi.fn(), debug: vi.fn(), warn: vi.fn() } } as unknown as AnalysisDeps);
	return { service, state, setRevision: (n: number) => { revision = n; } };
}

describe('automatic analysis scheduling', () => {
	it('waits for indexing and for an active paused batch, then schedules once the index is ready', async () => {
		vi.useFakeTimers(); vi.stubGlobal('window', globalThis);
		const { service, state } = fixture();
		const run = vi.spyOn(service, 'run').mockResolvedValue();
		service.indexChanged();
		await vi.advanceTimersByTimeAsync(5000);
		expect(run).not.toHaveBeenCalled();
		state.phase = 'paused'; state.batch = { processed: 1, total: 4 };
		service.indexChanged();
		await vi.advanceTimersByTimeAsync(5000);
		expect(run).not.toHaveBeenCalled();
		state.phase = 'ready'; state.batch = null;
		service.indexChanged();
		await vi.advanceTimersByTimeAsync(3000);
		expect(run).toHaveBeenCalledOnce();
		expect(run).toHaveBeenCalledWith(true);
		service.stop();
	});

	it('cancels a pending automatic run if indexing resumes, without cancelling a manual request', async () => {
		vi.useFakeTimers(); vi.stubGlobal('window', globalThis);
		const { service, state } = fixture();
		const run = vi.spyOn(service, 'run').mockResolvedValue();
		state.phase = 'ready'; service.indexChanged();
		state.phase = 'indexing'; service.indexChanged();
		await vi.advanceTimersByTimeAsync(4000);
		expect(run).not.toHaveBeenCalled();
		service.schedule(1000);
		service.indexChanged();
		await vi.advanceTimersByTimeAsync(1000);
		expect(run).toHaveBeenCalledExactlyOnceWith(false);
		service.stop();
	});

	it('keeps an explicit request made while an automatic analysis is running', async () => {
		const { service, state, setRevision } = fixture();
		state.phase = 'ready';
		let release!: () => void;
		const gate = new Promise<void>((resolve) => { release = resolve; });
		let calls = 0;
		const analyse = vi.fn(async () => { if (++calls === 1) await gate; return { result: { skipped: 'too few' } as AnalysisResult, ms: 1 }; });
		(service as unknown as { analyse: typeof analyse }).analyse = analyse;
		const automatic = service.run(true);
		state.phase = 'indexing'; setRevision(2);
		await service.run();
		release(); await automatic;
		expect(analyse).toHaveBeenCalledTimes(2);
		expect(service.getState().phase).toBe('skipped');
		service.stop();
	});

	it('stops repeating an automatic stale analysis while indexing, but permits an explicit request', async () => {
		const { service, state, setRevision } = fixture();
		state.phase = 'ready';
		let release!: () => void;
		const gate = new Promise<void>((resolve) => { release = resolve; });
		const analyse = vi.fn(async () => { await gate; return { result: { skipped: 'too few' } as AnalysisResult, ms: 1 }; });
		(service as unknown as { analyse: typeof analyse }).analyse = analyse;
		const automatic = service.run(true);
		state.phase = 'indexing'; setRevision(2); release(); await automatic;
		expect(analyse).toHaveBeenCalledTimes(1);
		expect(service.getState().phase).toBe('waiting');
		await service.run();
		expect(analyse).toHaveBeenCalledTimes(2);
		expect(service.getState().phase).toBe('skipped');
		service.stop();
	});
});
