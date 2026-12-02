import { describe, expect, it, vi } from 'vitest';
import type { IndexMeta, IndexStore } from '@semanticatlas/core';
import { discoverIndexVariants, openCompatibleIndex, readIndexVariants } from '../src/indexing/index-variants';

const legacyMeta: IndexMeta = { formatVersion: 1, modelId: 'old-model', modelSha256: 'old-sha', settingsHash: 'old-settings' };
const newMeta: IndexMeta = { formatVersion: 1, modelId: 'new-model', modelSha256: 'new-sha', settingsHash: 'new-settings' };

function stores() {
	const saved = new Map<string, { meta: IndexMeta | null; notes: Map<string, string>; analysis: boolean }>();
	const close = vi.fn();
	const clear = vi.fn();
	const open = vi.fn(async (key: string) => {
		let data = saved.get(key);
		if (!data) { data = { meta: null, notes: new Map(), analysis: false }; saved.set(key, data); }
		const entry = data;
		return {
			meta: async () => entry.meta,
			setMeta: async (meta: IndexMeta) => { entry.meta = meta; },
			hashes: async () => new Map(entry.notes),
			analysis: async () => entry.analysis ? { createdAt: 1, clusterOf: {}, positions: {}, clusters: [] } : null,
			close, clear,
		} as unknown as IndexStore;
	});
	const registry: string[] = [];
	return { saved, open, close, clear, registry, register: (variant: string) => { if (!registry.includes(variant)) registry.push(variant); } };
}

describe('configuration-specific local indexes', () => {
	it('reuses a matching legacy index and creates a separate empty index without clearing', async () => {
		const f = stores();
		f.saved.set('vault', { meta: legacyMeta, notes: new Map([['note', 'hash']]), analysis: true });
		const existing = await openCompatibleIndex('vault', legacyMeta, f.open, f.register, () => false);
		expect(existing).not.toBeNull();
		expect(f.open).toHaveBeenCalledTimes(1);
		expect(f.saved.get('vault')?.notes.size).toBe(1);
		expect(f.clear).not.toHaveBeenCalled();
		const empty = stores();
		expect(await openCompatibleIndex('vault', legacyMeta, empty.open, empty.register, () => false)).not.toBeNull();
		expect(empty.saved.get('vault')?.meta).toBeNull();
		expect(empty.saved.get(`vault/${empty.registry[0]}`)?.meta).toEqual(legacyMeta);
		expect(empty.clear).not.toHaveBeenCalled();
	});

	it('keeps the previous index intact and reuses the new one on later switches', async () => {
		const f = stores();
		f.saved.set('vault', { meta: legacyMeta, notes: new Map([['old', 'old-hash']]), analysis: true });
		await openCompatibleIndex('vault', newMeta, f.open, f.register, () => false);
		expect(f.registry).toHaveLength(1);
		const key = `vault/${f.registry[0]}`;
		expect(f.saved.get('vault')?.notes.get('old')).toBe('old-hash');
		expect(f.saved.get('vault')?.analysis).toBe(true);
		f.saved.get(key)!.notes.set('new', 'new-hash');
		await openCompatibleIndex('vault', legacyMeta, f.open, f.register, () => false);
		await openCompatibleIndex('vault', newMeta, f.open, f.register, () => false);
		expect(f.saved.get(key)?.notes.get('new')).toBe('new-hash');
		expect(f.registry).toHaveLength(1);
		expect(f.clear).not.toHaveBeenCalled();
	});

	it('preserves indexes with missing or inconsistent metadata instead of overwriting them', async () => {
		const f = stores();
		f.saved.set('vault', { meta: null, notes: new Map([['unknown', 'hash']]), analysis: false });
		await openCompatibleIndex('vault', newMeta, f.open, f.register, () => false);
		const key = `vault/${f.registry[0]}`;
		f.saved.get(key)!.meta = null;
		f.saved.get(key)!.notes.set('saved', 'hash');
		await expect(openCompatibleIndex('vault', newMeta, f.open, f.register, () => false)).rejects.toThrow('preserved');
		expect(f.saved.get('vault')?.notes.has('unknown')).toBe(true);
		expect(f.saved.get(key)?.notes.has('saved')).toBe(true);
		expect(f.clear).not.toHaveBeenCalled();
	});

	it('discovers only indexes belonging to this vault for an explicit clear', async () => {
		const a = `variants/${'a'.repeat(64)}`, b = `variants/${'b'.repeat(64)}`;
		const factory = { databases: async () => [
			{ name: `semantic-atlas/vault/${b}/index` },
			{ name: `semantic-atlas/other/${a}/index` },
			{ name: 'semantic-atlas/vault/variants/invalid/index' },
		] } as unknown as IDBFactory;
		expect(await discoverIndexVariants(factory, 'vault', [a])).toEqual([a, b]);
	});

	it('closes a cancelled store and accepts only safe variant registry entries', async () => {
		const f = stores();
		expect(await openCompatibleIndex('vault', newMeta, f.open, f.register, () => true)).toBeNull();
		expect(f.close).toHaveBeenCalledOnce();
		const valid = `variants/${'a'.repeat(64)}`;
		expect(readIndexVariants([valid, valid, '../other', 'variants/123', 7])).toEqual([valid]);
	});
});
