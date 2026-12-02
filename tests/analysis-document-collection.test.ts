import { describe, expect, it, vi } from 'vitest';
import { collectAnalysisDocuments } from '../src/analysis/document-collection';

describe('analysis document collection', () => {
	it('preserves index order, strips frontmatter and counts each word once per document', async () => {
		const read = vi.fn(async (id: string) => id === 'a'
			? { title: 'Garden', cache: { frontmatterPosition: { end: { offset: 7 } }, headings: [{ heading: 'Plants' }] }, content: 'hidden\nplants plants grow', tags: ['#green'] }
			: { title: 'Plants', cache: null, content: 'plants grow', tags: [] });
		const result = await collectAnalysisDocuments(['a', 'b'], read, 200);
		expect(read.mock.calls.map(([id]) => id)).toEqual(['a', 'b']);
		expect(result.docs[0]).toMatchObject({ title: 'Garden', headings: ['Plants'], text: 'plants plants grow' });
		expect(result.tags).toEqual([['green'], []]);
		expect(result.docFreq.get('plants')).toBe(2);
		expect(result.docFreq.has('hidden')).toBe(false);
	});
	it('propagates read failures rather than returning an incomplete analysis', async () => {
		await expect(collectAnalysisDocuments(['a'], async () => { throw new Error('read failed'); }, 100)).rejects.toThrow('read failed');
	});
});
