/**
 * The safetensors format (https://github.com/huggingface/safetensors), for the index snapshot:
 * 8 bytes giving the length N of a JSON header (little-endian u64), the header, then the raw
 * little-endian data of every tensor. The header maps each tensor name to its `dtype`, `shape`
 * and `data_offsets` (relative to the end of the header), and may hold `__metadata__` (strings
 * only). Readable by the reference libraries (Python, Rust, JavaScript) and by numpy or PyTorch.
 * Only the dtypes the snapshot uses are written here.
 */

export type Dtype = 'I8' | 'I32' | 'U32' | 'F32' | 'F64';

export type TensorData = Int8Array | Int32Array | Uint32Array | Float32Array | Float64Array;

export interface Tensor {
	name: string;
	dtype: Dtype;
	shape: number[];
	data: TensorData;
}

const BYTES: Record<Dtype, number> = { I8: 1, I32: 4, U32: 4, F32: 4, F64: 8 };

function view(dtype: Dtype, buffer: ArrayBuffer): TensorData {
	switch (dtype) {
		case 'I8': return new Int8Array(buffer);
		case 'I32': return new Int32Array(buffer);
		case 'U32': return new Uint32Array(buffer);
		case 'F32': return new Float32Array(buffer);
		case 'F64': return new Float64Array(buffer);
	}
}
const ALIGN = 8;

const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

/** Bytes of a safetensors file holding `tensors` (in this order) and string `metadata`. */
export function encodeSafetensors(tensors: readonly Tensor[], metadata: Record<string, string>): Uint8Array {
	if (!littleEndian) throw new Error('safetensors: big-endian platforms are not supported');
	const header: Record<string, unknown> = { __metadata__: metadata };
	let offset = 0;
	const placed = tensors.map((t) => {
		const count = t.shape.reduce((a, b) => a * b, 1);
		if (count !== t.data.length) throw new Error(`safetensors: ${t.name} has ${t.data.length} values for shape ${t.shape.join('x')}`);
		// Each tensor starts on a multiple of its element size (a typed view needs it).
		offset = Math.ceil(offset / BYTES[t.dtype]) * BYTES[t.dtype];
		const start = offset;
		offset += t.data.byteLength;
		header[t.name] = { dtype: t.dtype, shape: t.shape, data_offsets: [start, offset] };
		return { start, bytes: new Uint8Array(t.data.buffer, t.data.byteOffset, t.data.byteLength) };
	});
	let json = JSON.stringify(header);
	// Pad the header with spaces so that the data starts on an 8-byte boundary.
	const raw = new TextEncoder().encode(json).length;
	json += ' '.repeat((ALIGN - ((8 + raw) % ALIGN)) % ALIGN);
	const headerBytes = new TextEncoder().encode(json);
	const out = new Uint8Array(8 + headerBytes.length + offset);
	new DataView(out.buffer).setBigUint64(0, BigInt(headerBytes.length), true);
	out.set(headerBytes, 8);
	const base = 8 + headerBytes.length;
	for (const p of placed) out.set(p.bytes, base + p.start);
	return out;
}

/** Tensors and metadata of a safetensors file (I8, I32, U32, F32 and F64 tensors; others are refused). */
export function decodeSafetensors(bytes: Uint8Array): { tensors: Map<string, Tensor>; metadata: Record<string, string> } {
	if (bytes.length < 8) throw new Error('safetensors: file too short');
	const n = Number(new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getBigUint64(0, true));
	if (8 + n > bytes.length) throw new Error('safetensors: truncated header');
	const header = JSON.parse(new TextDecoder().decode(bytes.subarray(8, 8 + n))) as Record<string, unknown>;
	const base = 8 + n;
	const tensors = new Map<string, Tensor>();
	let metadata: Record<string, string> = {};
	for (const [name, value] of Object.entries(header)) {
		if (name === '__metadata__') {
			metadata = value as Record<string, string>;
			continue;
		}
		const info = value as { dtype?: unknown; shape?: unknown; data_offsets?: unknown };
		if (typeof info.dtype !== 'string' || !(info.dtype in BYTES)) throw new Error(`safetensors: unsupported dtype for ${name}`);
		const dtype = info.dtype as Dtype;
		const shape = info.shape as number[];
		const [start, end] = info.data_offsets as [number, number];
		if (!Array.isArray(shape) || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || base + end > bytes.length) {
			throw new Error(`safetensors: invalid or truncated tensor ${name}`);
		}
		const count = shape.reduce((a, b) => a * b, 1);
		if (count * BYTES[dtype] !== end - start) throw new Error(`safetensors: ${name} does not match its shape`);
		// Copy, so that the view is aligned whatever the file's buffer offset.
		const slice = bytes.slice(base + start, base + end);
		tensors.set(name, { name, dtype, shape, data: view(dtype, slice.buffer) });
	}
	return { tensors, metadata };
}
