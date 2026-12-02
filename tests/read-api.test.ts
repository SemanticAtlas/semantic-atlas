import { describe, expect, it } from 'vitest';
import { createReadApi, READ_API_DISCOVER } from '../src/integration/read-api';
import type { IndexingService } from '../src/indexing/service';

describe('external read API v1', () => {
	it('exposes only paths and scores and prevents expensive queries while indexing', async () => {
		let phase = 'ready';
		const index = {
			getState: () => ({ phase, indexedNotes: 2 }), isReady: () => true,
			search: async () => [{ id: 'a.md', score: 0.9, passage: { text: 'private' } }],
			related: () => [{ id: 'b.md', score: 0.8, passage: { text: 'private' } }],
		} as unknown as IndexingService;
		const api = createReadApi(index);
		expect(READ_API_DISCOVER).toBe('semantic-atlas:read-api-v1:discover');
		expect(api.version).toBe(1);
		expect(await api.search('query', 1)).toEqual([{ path: 'a.md', score: .9 }]);
		expect(api.related('a.md', 1)).toEqual([{ path: 'b.md', score: .8 }]);
		phase = 'indexing';
		await expect(api.search('query', 1)).rejects.toThrow('not ready');
		expect(() => api.related('a.md', 1)).toThrow('not ready');
	});
});
