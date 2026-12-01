export interface GraphKeys {
	previous: string;
	next: string;
}

export const DEFAULT_GRAPH_KEYS: Readonly<GraphKeys> = Object.freeze({ previous: 'j', next: 'k' });
// The remaining letters include the 3D flight controls.
export const GRAPH_KEY_OPTIONS = [...'bcfghijklmnoprtuvxyz'];

export function readGraphKeys(value: unknown): GraphKeys {
	if (typeof value !== 'object' || value === null) return { ...DEFAULT_GRAPH_KEYS };
	const raw = value as Record<string, unknown>;
	const previous = typeof raw.previous === 'string' && GRAPH_KEY_OPTIONS.includes(raw.previous) ? raw.previous : DEFAULT_GRAPH_KEYS.previous;
	const next = typeof raw.next === 'string' && GRAPH_KEY_OPTIONS.includes(raw.next) ? raw.next : DEFAULT_GRAPH_KEYS.next;
	return previous === next ? { ...DEFAULT_GRAPH_KEYS } : { previous, next };
}

/** Remaps selection navigation only on graph canvases, leaving the editor and modifiers alone. */
export function installGraphKeyboard(host: HTMLElement, keys: () => GraphKeys): () => void {
	const forwarded = new WeakSet<Event>();
	const onKey = (event: KeyboardEvent): void => {
		const win = host.ownerDocument.defaultView;
		if (!win || !(event.target instanceof win.HTMLCanvasElement) || forwarded.has(event)) return;
		if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.isComposing || event.defaultPrevented) return;
		const key = event.key.toLowerCase();
		const current = keys();
		const mapped = key === current.previous ? 'p' : key === current.next ? 'n' : null;
		if (!mapped && key !== 'n' && key !== 'p') return;
		event.preventDefault();
		event.stopImmediatePropagation();
		if (mapped) {
			const synthetic = new win.KeyboardEvent('keydown', { key: mapped, bubbles: true, cancelable: true });
			forwarded.add(synthetic);
			event.target.dispatchEvent(synthetic);
		}
	};
	host.addEventListener('keydown', onKey, true);
	return () => host.removeEventListener('keydown', onKey, true);
}
