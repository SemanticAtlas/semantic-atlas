/** Keep the open note and its ranked neighbours that belong to the current analysis. */
export function localSemanticIds(anchor: string, ranked: readonly string[], available: ReadonlyMap<string, unknown>, limit = 20): string[] {
	if (!available.has(anchor)) return [];
	const ids = new Set([anchor]);
	for (const id of ranked) {
		if (ids.size >= limit) break;
		if (available.has(id)) ids.add(id);
	}
	return [...ids];
}
