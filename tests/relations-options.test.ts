import { describe, expect, it, vi } from 'vitest';
import { createRelationsOptions, updateRelationsOptionsDefault, wrapRelationsList } from '../src/views/relations-options';

class Element {
	open = false;
	text = '';
	children: Element[] = [];
	listeners = new Map<string, () => void>();
	parentElement: Element | null = null;
	match: Element | null = null;
	querySelector(): Element | null { return this.match; }
	append(child: Element): void { this.children.push(child); child.parentElement = this; }
	createEl(_tag: string, options?: { text?: string }): Element { const el = new Element(); el.text = options?.text ?? ''; this.children.push(el); return el; }
	createDiv(): Element { const el = new Element(); this.children.push(el); return el; }
	addEventListener(event: string, callback: () => void): void { this.listeners.set(event, callback); }
}

describe('link graph options', () => {
	it('starts collapsed for a local graph, keeps options and legend together, and notifies the graph when toggled', () => {
		const root = new Element(), resized = vi.fn();
		const controls = createRelationsOptions(root as unknown as HTMLElement, 'Options et légende', 'Légende', true, resized);
		const container = controls.container as unknown as Element;
		expect(container.open).toBe(false);
		expect(container.children[0]?.text).toBe('Options et légende');
		expect(container.children).toContain(controls.toolbar);
		expect(container.children).toContain(controls.legend);
		container.listeners.get('toggle')?.();
		expect(resized).toHaveBeenCalledOnce();
	});
	it('keeps global graph controls visible and follows restored local state', () => {
		const root = new Element();
		const controls = createRelationsOptions(root as unknown as HTMLElement, 'Options', 'Legend', false, () => {});
		expect(controls.container.open).toBe(true);
		updateRelationsOptionsDefault(controls.container, true);
		expect(controls.container.open).toBe(false);
	});
	it('makes the accessible list expandable without hiding the graph', () => {
		const host = new Element(), parent = new Element(), list = new Element(), resized = vi.fn();
		host.match = list; list.parentElement = parent;
		const disclosure = wrapRelationsList(host as unknown as HTMLElement, 'Links between notes', false, resized)! as unknown as Element;
		expect(disclosure.open).toBe(false);
		expect(disclosure.children[0]?.text).toBe('Links between notes');
		expect(disclosure.children).toContain(list);
		disclosure.listeners.get('toggle')?.();
		expect(resized).toHaveBeenCalledOnce();
	});

});
