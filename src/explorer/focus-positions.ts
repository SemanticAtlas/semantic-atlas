/** Coordinates and their stable note-to-index mapping for a rendered map. */
export interface FocusPositions {
	ids: readonly string[];
	indices: ReadonlyMap<string, number>;
	x: Float32Array;
	y: Float32Array;
	z?: Float32Array;
}
