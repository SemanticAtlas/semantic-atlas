import { describe, expect, it } from 'vitest';
import type { ChunkRecord } from '@semanticatlas/core';
import { bestPassage, closestPassages } from '../src/indexing/passage-matching';

const chunk = (start: number, x: number, y: number): ChunkRecord => ({ start, end: start + 10, headings: [`Heading ${start}`], tokens: 2, vector: Float32Array.of(x, y) });
const chunks = new Map([['a', [chunk(0, 1, 0), chunk(10, 0, 1)]], ['b', [chunk(20, 0, 1)]]]);

describe('passage matching', () => {
	it('returns the best passage, retaining its original offsets and headings', () => {
		expect(bestPassage('a', Float32Array.of(0, 1), chunks, new Map())).toEqual({ text: '', start: 10, end: 20, headings: ['Heading 10'] });
		expect(bestPassage('missing', Float32Array.of(0, 1), chunks, new Map())).toBeNull();
	});
	it('uses centred vectors when available and raw vectors otherwise', () => {
		const centred = new Map([['a', [Float32Array.of(0, 1), Float32Array.of(1, 0)]]]);
		expect(bestPassage('a', Float32Array.of(0, 1), chunks, centred)?.start).toBe(0);
		expect(closestPassages('a', 'b', chunks, centred)).toMatchObject({ a: { start: 0 }, b: { start: 20 }, similarity: 1 });
		expect(closestPassages('a', 'absent', chunks, centred)).toBeNull();
	});
});
