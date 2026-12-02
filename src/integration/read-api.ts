import type { IndexingService } from '../indexing/service';

/** In-process discovery event. This contract does not itself open a network endpoint. */
export const READ_API_DISCOVER = 'semantic-atlas:read-api-v1:discover';
export interface ReadApi {
	version: 1;
	status(): { phase: string; indexedNotes: number; ready: boolean };
	search(query: string, limit: number): Promise<{ path: string; score: number }[]>;
	related(path: string, limit: number): { path: string; score: number }[];
}

export function createReadApi(index: IndexingService): ReadApi {
	const available = () => {
		const phase = index.getState().phase;
		if (phase !== 'ready' && phase !== 'snapshot') throw new Error('Semantic index is not ready');
	};
	return {
		version: 1,
		status: () => ({ phase: index.getState().phase, indexedNotes: index.getState().indexedNotes, ready: index.isReady() }),
		search: async (query, limit) => {
			available();
			return (await index.search(query, limit)).map(({ id, score }) => ({ path: id, score }));
		},
		related: (path, limit) => {
			available();
			return index.related(path, limit).map(({ id, score }) => ({ path: id, score }));
		},
	};
}
