export interface WebSource { path: string; excerpt: string }

/** Brave Web Search receives only the explicitly submitted query. */
export function webSearchRequest(query: string, key: string): { url: string; method: 'GET'; headers: Record<string, string> } {
	const q = query.trim();
	if (!q || !key) throw new Error('Search query and API key required');
	const url = new URL('https://api.search.brave.com/res/v1/web/search');
	url.searchParams.set('q', q);
	url.searchParams.set('count', '5');
	return { url: url.toString(), method: 'GET', headers: { Accept: 'application/json', 'X-Subscription-Token': key } };
}

export function parseWebSources(json: unknown): WebSource[] {
	if (!json || typeof json !== 'object' || !('web' in json) || !json.web || typeof json.web !== 'object' || !('results' in json.web) || !Array.isArray(json.web.results)) return [];
	const sources: WebSource[] = [];
	for (const item of json.web.results as unknown[]) {
		if (!item || typeof item !== 'object' || !('url' in item) || typeof item.url !== 'string' || !('description' in item) || typeof item.description !== 'string') continue;
		let url: URL;
		try { url = new URL(item.url); } catch { continue; }
		if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) continue;
		const title = 'title' in item && typeof item.title === 'string' ? item.title : '';
		const excerpt = `${title}\n${item.description}`.replace(/<[^>]*>/g, '').trim().slice(0, 1200);
		if (excerpt && !sources.some((source) => source.path === url.href)) sources.push({ path: url.href, excerpt });
		if (sources.length === 5) break;
	}
	return sources;
}
