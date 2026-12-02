import { describe, expect, it, vi } from 'vitest';
import type { ExplorerView } from '@semanticatlas/core';
import { EdgeInteraction } from '../src/explorer/edge-interaction';

class FakeCanvas extends EventTarget {
	querySelector(): FakeCanvas { return this; }
	getBoundingClientRect(): { left: number; top: number } { return { left: 0, top: 0 }; }
}
function pointer(type: string, x: number, y: number): Event {
	return Object.assign(new Event(type), { clientX: x, clientY: y, pointerId: 1, pointerType: 'mouse', button: 0 });
}
function fixture() {
	const host = new FakeCanvas();
	const open = vi.fn();
	const select = vi.fn();
	let enabled = true;
	const view = { worldAt: (x: number, y: number) => ({ x, y }), visibleIds: () => ['a', 'b'], select } as unknown as ExplorerView;
	const interaction = new EdgeInteraction(host as unknown as HTMLElement, { view, maxEdges: 100, enabled: () => enabled, kinds: () => ['suggested'], selected: () => 'a', open });
	interaction.setData([{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 100, y: 0 }], [{ a: 0, b: 1, kind: 'suggested' }]);
	return { host, interaction, open, select, disable: () => { enabled = false; } };
}

describe('suggested edge interaction', () => {
	it('opens the clicked edge and restores selection; unmount removes its listeners', () => {
		const { host, interaction, open, select } = fixture();
		const unmount = interaction.mount();
		host.dispatchEvent(pointer('pointerdown', 50, 0));
		host.dispatchEvent(pointer('pointerup', 50, 0));
		expect(select).toHaveBeenCalledWith('a');
		expect(open).toHaveBeenCalledWith('a', 'b');
		unmount();
		host.dispatchEvent(pointer('pointerdown', 50, 0));
		host.dispatchEvent(pointer('pointerup', 50, 0));
		expect(open).toHaveBeenCalledTimes(1);
	});
	it('does not open a dialog for drags, cancelled pointers or a disabled layer', () => {
		const { host, interaction, open, disable } = fixture();
		interaction.mount();
		host.dispatchEvent(pointer('pointerdown', 50, 0));
		host.dispatchEvent(pointer('pointerup', 60, 0));
		host.dispatchEvent(pointer('pointerdown', 50, 0));
		host.dispatchEvent(pointer('pointercancel', 50, 0));
		host.dispatchEvent(pointer('pointerup', 50, 0));
		disable();
		host.dispatchEvent(pointer('pointerdown', 50, 0));
		host.dispatchEvent(pointer('pointerup', 50, 0));
		expect(open).not.toHaveBeenCalled();
	});
});
