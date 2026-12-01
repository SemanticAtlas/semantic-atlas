import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_GRAPH_KEYS, installGraphKeyboard, readGraphKeys } from '../src/views/graph-keyboard';

describe('graph navigation keys', () => {
	it('defaults to J for previous and K for next', () => {
		expect(readGraphKeys(undefined)).toEqual({ previous: 'j', next: 'k' });
	});

	it('accepts distinct supported keys and rejects flight controls or collisions', () => {
		expect(readGraphKeys({ previous: 'p', next: 'n' })).toEqual({ previous: 'p', next: 'n' });
		expect(readGraphKeys({ previous: 'w', next: 'x' })).toEqual({ previous: 'j', next: 'x' });
		expect(readGraphKeys({ previous: 'p', next: 'p' })).toEqual(DEFAULT_GRAPH_KEYS);
	});

	it('forwards only graph selection keys and blocks the old defaults', () => {
		class Canvas extends EventTarget {}
		class KeyEvent extends Event {
			key: string;
			ctrlKey = false;
			metaKey = false;
			altKey = false;
			shiftKey = false;
			isComposing = false;
			constructor(type: string, options: KeyboardEventInit) {
				super(type, options);
				this.key = options.key ?? '';
			}
		}
		let listener: ((event: KeyboardEvent) => void) | undefined;
		const host = {
			ownerDocument: { defaultView: { HTMLCanvasElement: Canvas, KeyboardEvent: KeyEvent } },
			addEventListener: (_type: string, callback: (event: KeyboardEvent) => void) => { listener = callback; },
			removeEventListener: vi.fn(),
		};
		const canvas = new Canvas();
		const received: string[] = [];
		canvas.addEventListener('keydown', (event) => received.push((event as KeyEvent).key));
		const dispose = installGraphKeyboard(host as unknown as HTMLElement, () => ({ previous: 'j', next: 'k' }));
		const send = (key: string, ctrl = false) => {
			const event = new KeyEvent('keydown', { key, cancelable: true });
			event.ctrlKey = ctrl;
			Object.defineProperty(event, 'target', { value: canvas });
			listener?.(event as unknown as KeyboardEvent);
			return event;
		};
		expect(send('j').defaultPrevented).toBe(true);
		expect(send('k').defaultPrevented).toBe(true);
		expect(received).toEqual(['p', 'n']);
		expect(send('n').defaultPrevented).toBe(true);
		expect(send('p').defaultPrevented).toBe(true);
		expect(send('j', true).defaultPrevented).toBe(false);
		expect(received).toEqual(['p', 'n']);
		dispose();
		expect(host.removeEventListener).toHaveBeenCalledOnce();
	});
});
