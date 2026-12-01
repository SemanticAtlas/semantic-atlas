import { describe, expect, it } from 'vitest';
import { hydePrompt, parseHypothetical } from '../src/llm/hyde';
import { llmRequest } from '../src/llm/client';

describe('HyDE request', () => {
	it('sends only the query with the hypothetical-passage instruction', () => {
		const prompt = hydePrompt('How do stars form?');
		const request = llmRequest({ provider: 'ollama', baseUrl: 'http://localhost:11434', model: 'test', secretId: '' }, null, prompt);
		const body = JSON.parse(request.body) as { messages: { role: string; content: string }[] };
		expect(body.messages).toEqual([{ role: 'system', content: prompt.system }, { role: 'user', content: 'How do stars form?' }]);
	});

	it('rejects invalid, empty or oversized generated text', () => {
		expect(parseHypothetical('{"passage":"  Hypothetical passage.  "}')).toBe('Hypothetical passage.');
		for (const answer of ['{}', '{"passage":""}', '{"passage":3}', '{"passage":"' + 'a'.repeat(4001) + '"}', 'not json']) {
			expect(() => parseHypothetical(answer)).toThrow();
		}
	});
});
