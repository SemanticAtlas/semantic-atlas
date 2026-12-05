/**
 * The analysis a phone or tablet computed itself from a shared snapshot, kept on the device
 * (IndexedDB, one record) so that it is not computed again at each start while the snapshot is
 * the same. Deleted with the plugin's data.
 */

const STORE = 'analysis';
const KEY = 'last';

export const analysisCacheName = (vaultKey: string): string => `semantic-atlas/${vaultKey}/analysis-cache`;

function open(name: string, factory: IDBFactory): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const req = factory.open(name, 1);
		req.onupgradeneeded = () => {
			req.result.createObjectStore(STORE);
		};
		req.onsuccess = () => resolve(req.result);
		req.onerror = () => reject(req.error ?? new Error(`Cannot open ${name}`));
	});
}

export async function readAnalysisCache(vaultKey: string, factory: IDBFactory = indexedDB): Promise<Uint8Array | null> {
	const db = await open(analysisCacheName(vaultKey), factory);
	try {
		return await new Promise((resolve, reject) => {
			const req = db.transaction(STORE).objectStore(STORE).get(KEY);
			req.onsuccess = () => resolve(req.result instanceof Uint8Array ? req.result : null);
			req.onerror = () => reject(req.error ?? new Error('Cannot read the analysis cache'));
		});
	} finally {
		db.close();
	}
}

export async function writeAnalysisCache(vaultKey: string, bytes: Uint8Array, factory: IDBFactory = indexedDB): Promise<void> {
	const db = await open(analysisCacheName(vaultKey), factory);
	try {
		await new Promise<void>((resolve, reject) => {
			const tx = db.transaction(STORE, 'readwrite');
			tx.objectStore(STORE).put(bytes, KEY);
			tx.oncomplete = () => resolve();
			tx.onerror = () => reject(tx.error ?? new Error('Cannot write the analysis cache'));
		});
	} finally {
		db.close();
	}
}

export function deleteAnalysisCache(vaultKey: string, factory: IDBFactory = indexedDB): Promise<void> {
	return new Promise((resolve, reject) => {
		const req = factory.deleteDatabase(analysisCacheName(vaultKey));
		req.onsuccess = () => resolve();
		req.onerror = () => reject(req.error ?? new Error('Cannot delete the analysis cache'));
		req.onblocked = () => resolve();
	});
}
