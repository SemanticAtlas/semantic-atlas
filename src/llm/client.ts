/**
 * Optional language model, off by default: an OpenAI-compatible endpoint or a local Ollama. Only
 * used when the user asks (naming the clusters), after a confirmation that shows what is sent.
 * Pure helpers here; the request itself goes through Obsidian's requestUrl in the caller.
 */
import type { NamingPrompt } from '@semanticatlas/core';
import type { LlmSettings } from '../settings/schema';

export interface HttpRequest {
	url: string;
	method: 'POST';
	headers: Record<string, string>;
	body: string;
}

const join = (base: string, path: string): string => `${base.replace(/\/+$/, '')}/${path}`;

export function llmRequest(settings: LlmSettings, key: string | null, prompt: NamingPrompt): HttpRequest {
	if (settings.provider === 'off') throw new Error('No language model is configured');
	if (!settings.baseUrl.trim() || !settings.model.trim()) throw new Error('The address and the model of the language model are needed');
	const messages = [
		{ role: 'system', content: prompt.system },
		{ role: 'user', content: prompt.user },
	];
	const headers: Record<string, string> = { 'Content-Type': 'application/json' };
	if (settings.provider === 'ollama') {
		return { url: join(settings.baseUrl, 'api/chat'), method: 'POST', headers, body: JSON.stringify({ model: settings.model, messages, stream: false, format: 'json', options: { temperature: 0.2 } }) };
	}
	if (key) headers.Authorization = `Bearer ${key}`;
	return {
		url: join(settings.baseUrl, 'chat/completions'),
		method: 'POST',
		headers,
		body: JSON.stringify({ model: settings.model, messages, temperature: 0.2, response_format: { type: 'json_object' } }),
	};
}

/** The text of the model's answer. */
export function answerText(provider: LlmSettings['provider'], json: unknown): string {
	const j = json as { choices?: { message?: { content?: unknown } }[]; message?: { content?: unknown } };
	const content = provider === 'ollama' ? j.message?.content : j.choices?.[0]?.message?.content;
	if (typeof content !== 'string') throw new Error('Unexpected answer of the language model');
	return content;
}
