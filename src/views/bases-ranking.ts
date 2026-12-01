/** Rank only rows admitted by Bases, keeping tied rows in their original order. */
export function rankBaseRows<T extends { file: { path: string } }>(
	rows: readonly T[],
	source: string,
	similarity: (source: string, target: string) => number | null,
): { ranked: { entry: T; score: number }[]; unindexed: number } {
	const ranked: { entry: T; score: number; order: number }[] = [];
	let unindexed = 0;
	rows.forEach((entry, order) => {
		if (entry.file.path === source) return;
		const score = similarity(source, entry.file.path);
		if (score === null || !Number.isFinite(score)) { unindexed++; return; }
		ranked.push({ entry, score, order });
	});
	ranked.sort((a, b) => b.score - a.score || a.order - b.order);
	return { ranked, unindexed };
}
