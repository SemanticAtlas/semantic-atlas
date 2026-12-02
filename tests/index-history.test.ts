import { describe, expect, it, vi } from 'vitest';
import { IndexHistory, type IndexRun } from '../src/indexing/history';

describe('persisted indexing history', () => {
	it('persists each batch, counts successes and failures, and closes the run', () => {
		const save = vi.fn((_runs: readonly IndexRun[]) => {});
		let now = 100;
		const history = new IndexHistory(null, save, () => now);
		history.record('model', 2, 1, 1500, 7);
		now = 200;
		history.record('model', 1, 0, 500, 8);
		history.finish('completed');
		expect(history.list()).toEqual([{ startedAt: 100, updatedAt: 200, model: 'model', status: 'completed', indexed: 3, failed: 1, activeMs: 2000, indexedTotal: 8 }]);
		expect(save).toHaveBeenCalledTimes(3);
		expect(save.mock.calls[0]![0][0]!.indexed).toBe(2);
	});

	it('restores a running record as interrupted and keeps returned copies isolated', () => {
		const save = vi.fn((_runs: readonly IndexRun[]) => {});
		const prior = new IndexHistory(null, save, () => 1);
		prior.record('m', 3, 0, 12, 3);
		const restored = new IndexHistory(save.mock.lastCall![0], save, () => 2);
		const runs = restored.list();
		expect(runs[0]!.status).toBe('interrupted');
		runs[0]!.indexed = 100;
		expect(restored.list()[0]!.indexed).toBe(3);
		restored.record('new', 1, 0, 5, 4);
		expect(restored.list().map((run) => run.status)).toEqual(['running', 'interrupted']);
	});

	it('bounds history and ignores invalid or empty records', () => {
		const history = new IndexHistory([null, {}, { model: 'bad', indexed: -1 }], () => {}, () => 1);
		history.record('m', 0, 0, 0, 0);
		expect(history.list()).toEqual([]);
		for (let i = 0; i < 35; i++) { history.record(`m${i}`, 1, 0, 1, i); history.finish('completed'); }
		expect(history.list()).toHaveLength(30);
		expect(history.list()[0]!.model).toBe('m34');
		expect(history.list()[29]!.model).toBe('m5');
	});
});
