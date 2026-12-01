export function randomItem<T>(items: readonly T[], random = Math.random): T | undefined {
	if (!items.length) return undefined;
	return items[Math.min(items.length - 1, Math.max(0, Math.floor(random() * items.length)))];
}

/** A stable selection from the oldest half of the notes, based on modification time, not reads. */
export function dailyNotes(notes: readonly { id: string; modified: number }[], day: string, limit = 5): string[] {
	const old = notes.filter((note) => Number.isFinite(note.modified))
		.sort((a, b) => a.modified - b.modified || a.id.localeCompare(b.id));
	const pool = old.slice(0, Math.max(1, Math.ceil(old.length / 2)));
	const hash = (id: string): number => {
		let value = 2166136261;
		for (const c of `${day}\0${id}`) value = Math.imul(value ^ c.charCodeAt(0), 16777619);
		return value >>> 0;
	};
	return pool.sort((a, b) => hash(a.id) - hash(b.id) || a.id.localeCompare(b.id)).slice(0, limit).map((note) => note.id);
}

/** Choose an unvisited neighbour: close favours the first three, adventurous the remaining ones. */
export function walkNext<T extends { id: string }>(hits: readonly T[], visited: ReadonlySet<string>, adventurous: boolean, random = Math.random): T | undefined {
	const available = hits.filter((hit) => !visited.has(hit.id));
	const pool = adventurous && available.length > 3 ? available.slice(3) : available.slice(0, 3);
	return randomItem(pool, random);
}

/** Fewest hops in the undirected semantic-neighbour graph, or null if disconnected. */
export function semanticBridge(result: { notes: ReadonlyMap<string, unknown>; knn: { k: number; neighbours: Uint32Array } }, start: string, end: string): string[] | null {
	const ids = [...result.notes.keys()];
	const row = new Map(ids.map((id, i) => [id, i]));
	const from = row.get(start);
	const to = row.get(end);
	if (from === undefined || to === undefined) return null;
	if (from === to) return [start];
	const { k, neighbours } = result.knn;
	if (!Number.isInteger(k) || k <= 0) return null;
	const edges = ids.map(() => new Set<number>());
	for (let i = 0; i < ids.length; i++) {
		for (let j = 0; j < k; j++) {
			const target = neighbours[i * k + j];
			if (target === undefined || target >= ids.length || target === i) continue;
			edges[i]!.add(target);
			edges[target]!.add(i);
		}
	}
	const previous = new Int32Array(ids.length).fill(-1);
	previous[from] = from;
	const queue = [from];
	for (let head = 0; head < queue.length && previous[to] === -1; head++) {
		for (const next of edges[queue[head]!]!) {
			if (previous[next] !== -1) continue;
			previous[next] = queue[head]!;
			queue.push(next);
		}
	}
	if (previous[to] === -1) return null;
	const path: string[] = [];
	for (let i = to; ; i = previous[i]!) {
		path.push(ids[i]!);
		if (i === from) break;
	}
	return path.reverse();
}
