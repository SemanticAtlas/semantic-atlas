import { describe, expect, it } from 'vitest';
import { answerText, llmRequest } from '../src/llm/client';
import { migrateSettings, DEFAULT_SETTINGS } from '../src/settings/schema';
import { nameCluster, namedClusters } from '../src/analysis/snapshot';
import type { AnalysisResult } from '@semanticatlas/core';

const prompt = { system: 'S', user: 'U', sentTitles: 1 };

describe('llmRequest', () => {
	it('calls an OpenAI-compatible endpoint with the key and a JSON answer', () => {
		const r = llmRequest({ provider: 'openai', baseUrl: 'https://api.example.org/v1/', model: 'm1', secretId: 'k' }, 'sk-1', prompt);
		expect(r.url).toBe('https://api.example.org/v1/chat/completions');
		expect(r.method).toBe('POST');
		expect(r.headers.Authorization).toBe('Bearer sk-1');
		const body = JSON.parse(r.body) as { model: string; messages: { role: string; content: string }[]; response_format: unknown };
		expect(body.model).toBe('m1');
		expect(body.messages).toEqual([{ role: 'system', content: 'S' }, { role: 'user', content: 'U' }]);
		expect(body.response_format).toEqual({ type: 'json_object' });
	});

	it('calls Ollama without a key', () => {
		const r = llmRequest({ provider: 'ollama', baseUrl: 'http://localhost:11434', model: 'qwen3', secretId: '' }, null, prompt);
		expect(r.url).toBe('http://localhost:11434/api/chat');
		expect(r.headers.Authorization).toBeUndefined();
		expect(JSON.parse(r.body)).toMatchObject({ model: 'qwen3', stream: false, format: 'json' });
	});

	it('refuses when the model is off or incomplete', () => {
		expect(() => llmRequest({ provider: 'off', baseUrl: '', model: '', secretId: '' }, null, prompt)).toThrow();
		expect(() => llmRequest({ provider: 'openai', baseUrl: '', model: 'm', secretId: '' }, null, prompt)).toThrow();
	});
});

describe('answerText', () => {
	it('reads the text of both kinds of answers', () => {
		expect(answerText('openai', { choices: [{ message: { content: '{"a":1}' } }] })).toBe('{"a":1}');
		expect(answerText('ollama', { message: { content: '{"b":2}' } })).toBe('{"b":2}');
		expect(() => answerText('openai', { error: 'x' })).toThrow();
	});
});

describe('settings: language model', () => {
	it('is off by default and keeps a valid configuration', () => {
		expect(migrateSettings({}).settings.llm).toEqual({ provider: 'off', baseUrl: '', model: '', secretId: '' });
		const s = migrateSettings({ ...DEFAULT_SETTINGS, llm: { provider: 'ollama', baseUrl: 'http://localhost:11434', model: 'qwen3', secretId: 7 } }).settings.llm;
		expect(s).toEqual({ provider: 'ollama', baseUrl: 'http://localhost:11434', model: 'qwen3', secretId: '' });
		expect(migrateSettings({ ...DEFAULT_SETTINGS, llm: { provider: 'magic' } }).settings.llm.provider).toBe('off');
	});

	it('keeps the summary of a name given by hand', () => {
		const stored = { ...DEFAULT_SETTINGS, analysis: { ...DEFAULT_SETTINGS.analysis, names: [{ name: 'Jazz', anchors: ['a'], summary: 'Notes about jazz.' }] } };
		expect(migrateSettings(stored).settings.analysis.names).toEqual([{ name: 'Jazz', anchors: ['a'], summary: 'Notes about jazz.' }]);
	});
});

describe('names with a summary', () => {
	const result = {
		clusters: [{ id: 1, name: 'Auto', manual: false, terms: ['auto'], size: 3, stability: 1, conductance: 0, silhouette: 0, members: ['a', 'b', 'c'] }],
		notes: new Map(['a', 'b', 'c'].map((id) => [id, { cluster: 1 }])),
	} as unknown as AnalysisResult;

	it('records the summary with the name and finds it again for the cluster', () => {
		const names = nameCluster(result, 1, 'Jazz music', [], 'Notes about jazz.');
		expect(names).toEqual([{ name: 'Jazz music', anchors: ['a', 'b', 'c'], summary: 'Notes about jazz.' }]);
		expect(namedClusters(result, names).get(1)?.summary).toBe('Notes about jazz.');
	});
});
