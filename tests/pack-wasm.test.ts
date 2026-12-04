import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { packWasm } from '../scripts/pack-wasm.mjs';
import { gunzipBase64 } from '../src/indexing/threads';

// The packed module is inlined in main.js, which must be byte-for-byte reproducible on any
// machine: the packing must not depend on the zlib of the Node version (it did with node:zlib).
describe('packWasm', () => {
	const input = Uint8Array.from({ length: 200_000 }, (_, i) => (i * 2654435761) >>> 24 ^ (i % 7 === 0 ? i & 0xff : 0));

	it('gives the same bytes on every Node version (pure JavaScript gzip, no timestamp)', () => {
		const packed = packWasm(input);
		expect(createHash('sha256').update(packed).digest('hex')).toBe('a87c64d1101da60c66b9df9ed75e7e8ef12ed7f5d394402e8d3e1e3bacb68b2d');
	});

	it('is unpacked by the browser gzip decoder used at run time', async () => {
		expect(await gunzipBase64(packWasm(input))).toEqual(input);
	});
});
