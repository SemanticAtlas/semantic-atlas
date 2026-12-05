import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { deleteAnalysisCache, readAnalysisCache, writeAnalysisCache } from '../src/analysis/cache';

describe('analysis cache of a phone', () => {
	it('keeps one analysis per vault until the plugin data is cleared', async () => {
		const factory = new IDBFactory();
		expect(await readAnalysisCache('v1', factory)).toBeNull();
		await writeAnalysisCache('v1', Uint8Array.of(1, 2, 3), factory);
		await writeAnalysisCache('v1', Uint8Array.of(4, 5), factory);
		expect(Array.from((await readAnalysisCache('v1', factory))!)).toEqual([4, 5]);
		expect(await readAnalysisCache('v2', factory)).toBeNull();
		await deleteAnalysisCache('v1', factory);
		expect(await readAnalysisCache('v1', factory)).toBeNull();
	});
});
