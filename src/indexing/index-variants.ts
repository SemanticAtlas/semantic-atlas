import { sha256Hex, type IndexMeta, type IndexStore } from '@semanticatlas/core';

const encoder = new TextEncoder();
const VARIANT = /^variants\/[a-f0-9]{64}$/;

/** A valid local registry entry cannot escape this vault's index namespace. */
export function readIndexVariants(value: unknown): string[] {
	return Array.isArray(value) ? [...new Set(value.filter((entry): entry is string => typeof entry === 'string' && VARIANT.test(entry)))] : [];
}

/** Recover known variants even if the device's registry was lost. */
export async function discoverIndexVariants(factory: IDBFactory, vaultKey: string, stored: unknown): Promise<string[]> {
	const variants = new Set(readIndexVariants(stored));
	if (typeof factory.databases !== 'function') return [...variants];
	const prefix = `semantic-atlas/${vaultKey}/`;
	for (const database of await factory.databases()) {
		const name = database.name;
		if (!name?.startsWith(prefix) || !name.endsWith('/index')) continue;
		const variant = name.slice(prefix.length, -'/index'.length);
		if (VARIANT.test(variant)) variants.add(variant);
	}
	return [...variants];
}

/** Reuse the legacy index when compatible; otherwise open a separate configuration index. */
export async function openCompatibleIndex(
	vaultKey: string,
	desired: IndexMeta,
	open: (key: string) => Promise<IndexStore>,
	register: (variant: string) => void,
	cancelled: () => boolean,
): Promise<IndexStore | null> {
	let store: IndexStore | null = null;
	let returned = false;
	try {
		store = await open(vaultKey);
		if (cancelled()) return null;
		const meta = await store.meta();
		if (cancelled()) return null;
		const matches = (value: IndexMeta): boolean => value.formatVersion === desired.formatVersion && value.modelId === desired.modelId && value.settingsHash === desired.settingsHash;
		if (meta && matches(meta)) { returned = true; return store; }
		if (cancelled()) return null;
		store.close();
		store = null;
		const digest = await sha256Hex(encoder.encode(JSON.stringify([desired.formatVersion, desired.modelId, desired.settingsHash])));
		if (cancelled()) return null;
		const variant = `variants/${digest}`;
		register(variant);
		store = await open(`${vaultKey}/${variant}`);
		if (cancelled()) return null;
		const existing = await store.meta();
		if (cancelled()) return null;
		if (existing && !matches(existing)) throw new Error('The saved index configuration does not match; the existing index was preserved.');
		if (!existing) {
			if ((await store.hashes()).size !== 0 || await store.analysis()) throw new Error('The saved index has no metadata; it was preserved.');
			if (cancelled()) return null;
			await store.setMeta(desired);
		}
		if (cancelled()) return null;
		returned = true;
		return store;
	} finally {
		if (!returned) store?.close();
	}
}
