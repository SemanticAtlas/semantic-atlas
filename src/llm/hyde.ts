/** Only the user's query is sent; it may itself contain selected note text. */
export function hydePrompt(query: string): { system: string; user: string } {
	return {
		system: 'Write a short hypothetical passage that could answer the query. It will be used only for semantic retrieval, not as evidence. Return a JSON object with one string field named "passage".',
		user: query,
	};
}

export function parseHypothetical(answer: string): string {
	const parsed: unknown = JSON.parse(answer);
	if (typeof parsed !== 'object' || parsed === null || !('passage' in parsed) || typeof parsed.passage !== 'string') {
		throw new Error('The model did not return a passage');
	}
	const text = parsed.passage.trim();
	if (!text) throw new Error('The model returned an empty passage');
	if (text.length > 4000) throw new Error('The hypothetical passage exceeds 4,000 characters');
	return text;
}
