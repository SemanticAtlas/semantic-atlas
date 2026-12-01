import { answerText, llmRequest, type HttpRequest } from './client';
import type { LlmSettings } from '../settings/schema';

export class LlmTestError extends Error {
	constructor(readonly reason: 'configuration' | 'http' | 'response' | 'network', readonly status?: number) {
		super(reason);
	}
}

export async function testLlm(
	settings: LlmSettings,
	key: string | null,
	send: (request: HttpRequest) => Promise<{ status: number; json: unknown }>,
): Promise<void> {
	let request: HttpRequest;
	try {
		request = llmRequest(settings, key, {
			system: 'Return a JSON object with a non-empty string field named "reply".',
			user: 'Reply with a short greeting.',
		});
	} catch {
		throw new LlmTestError('configuration');
	}
	let response: { status: number; json: unknown };
	try {
		response = await send(request);
	} catch {
		throw new LlmTestError('network');
	}
	if (response.status < 200 || response.status >= 300) throw new LlmTestError('http', response.status);
	try {
		const result: unknown = JSON.parse(answerText(settings.provider, response.json));
		if (!result || typeof result !== 'object' || !('reply' in result) || typeof result.reply !== 'string' || !result.reply.trim()) {
			throw new Error('Invalid reply');
		}
	} catch {
		throw new LlmTestError('response');
	}
}
