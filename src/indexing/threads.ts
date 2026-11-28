/**
 * Kernel threads of the embedding (engine's embed-mt.wasm, computers only): how many to use, and
 * the module itself, embedded gzipped in main.js to keep it small.
 */

/** Threads to use (the session's own included): the setting, or half the cores (at most 4) when 0. */
export function threadsFor(setting: number, cores: number | undefined): number {
	if (setting > 0) return setting;
	return Math.max(1, Math.min(4, Math.floor((cores ?? 4) / 2)));
}

/** Bytes of a gzipped module given in base64. */
export async function gunzipBase64(base64: string): Promise<Uint8Array<ArrayBuffer>> {
	const packed = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
	const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}
