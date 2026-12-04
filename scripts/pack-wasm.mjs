// Packing of engine's embed-mt.wasm for main.js: gzip (level 9) in base64, unpacked at run time
// by DecompressionStream (src/indexing/threads.ts). fflate is pure JavaScript, pinned by the
// lockfile, and writes no timestamp: the bytes do not depend on the machine or the Node version
// (node:zlib's output changed between Node 24 releases).
import { gzipSync } from 'fflate';

/** Base64 of the gzip of `bytes`. */
export function packWasm(bytes) {
	return Buffer.from(gzipSync(bytes, { level: 9, mtime: 0 })).toString('base64');
}
