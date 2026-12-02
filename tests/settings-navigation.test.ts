import { describe, expect, it, vi } from 'vitest';
import { openPluginSettings } from '../src/settings/navigation';

describe('plugin settings navigation', () => {
	it('opens settings and the plugin tab before focusing the requested section', async () => {
		const order: string[] = [];
		const setting = { open: async () => { order.push('open'); }, openTabById: async (id: string) => { order.push(id); } };
		const focus = vi.fn(() => { order.push('focus'); return true; });
		expect(await openPluginSettings({ setting }, 'semantic-atlas', focus)).toBe(true);
		expect(order).toEqual(['open', 'semantic-atlas', 'focus']);
	});
	it('returns false if navigation is unavailable, fails, or the section cannot be focused', async () => {
		const focus = vi.fn(() => true);
		expect(await openPluginSettings({}, 'semantic-atlas', focus)).toBe(false);
		expect(await openPluginSettings({ setting: { open: () => { throw new Error('unavailable'); }, openTabById: () => {} } }, 'semantic-atlas', focus)).toBe(false);
		expect(focus).not.toHaveBeenCalled();
		expect(await openPluginSettings({ setting: { open: () => {}, openTabById: () => {} } }, 'semantic-atlas', () => false)).toBe(false);
	});
});
