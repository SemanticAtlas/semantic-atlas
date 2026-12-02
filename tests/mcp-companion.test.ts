import { afterEach, describe, expect, it } from 'vitest';
import { createServer } from 'node:net';
import { request, type Server } from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { allowed, parseFolders } from '../companion/src/access';
import { startServer, type ServerPorts } from '../companion/src/server';

const secret = 'a'.repeat(48);
let server: Server | undefined;
afterEach(async () => { if (server) { server.closeAllConnections(); await new Promise<void>((done) => server!.close(() => done())); server = undefined; } });
async function freePort(): Promise<number> {
	const probe = createServer();
	await new Promise<void>((done) => probe.listen(0, '127.0.0.1', done));
	const port = (probe.address() as { port: number }).port;
	await new Promise<void>((done) => probe.close(() => done()));
	return port;
}
function ports(): ServerPorts {
	return {
		secret: () => secret, folders: () => ['shared'], writeEnabled: () => false,
		api: () => ({ version: 1, status: () => ({ phase: 'ready', indexedNotes: 2, ready: true }), search: async () => [{ path: 'private/a.md', score: 1 }, { path: 'shared/a.md', score: .8 }], related: () => [{ path: 'private/a.md', score: 1 }, { path: 'shared/b.md', score: .7 }] }),
		read: async () => 'original', propose: async () => '00000000-0000-4000-8000-000000000001', proposalStatus: () => 'pending_review',
	};
}

describe('MCP companion', () => {
	it('enforces explicit folder boundaries and rejects traversal', () => {
		expect(parseFolders('shared/\n../bad\n.')).toEqual(['shared', '.']);
		expect(allowed('shared/a.md', ['shared'])).toBe(true);
		expect(allowed('sharedness/a.md', ['shared'])).toBe(false);
		expect(allowed('shared/../private.md', ['.'])).toBe(false);
		expect(allowed('.obsidian/config.md', ['.'])).toBe(false);
		expect(allowed('a.md', [])).toBe(false);
	});
	it('authenticates, checks origins and handles real MCP calls with filtered results and opt-in writes', async () => {
		const port = await freePort(), adapter = ports();
		server = await startServer(port, adapter);
		const url = `http://127.0.0.1:${port}/mcp`;
		expect((await fetch(url, { method: 'POST' })).status).toBe(403);
		expect((await fetch(url, { method: 'POST', headers: { authorization: `Bearer ${secret}`, origin: 'https://attacker.example' } })).status).toBe(403);
		const invalidHost = await new Promise<number | undefined>((resolve, reject) => { const req = request({ host: '127.0.0.1', port, path: '/mcp', method: 'POST', headers: { authorization: `Bearer ${secret}`, host: `attacker.example:${port}` } }, (res) => { res.resume(); resolve(res.statusCode); }); req.on('error', reject); req.end(); });
		expect(invalidHost).toBe(403);
		const client = new Client({ name: 'test', version: '1.0.0' });
		const transport = new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${secret}` } } });
		await client.connect(transport);
		const search = JSON.stringify(await client.callTool({ name: 'semantic_search', arguments: { query: 'example' } }));
		expect(search).toContain('shared/a.md'); expect(search).not.toContain('private/a.md');
		const forbidden = await client.callTool({ name: 'read_note', arguments: { path: 'private/a.md' } });
		expect(forbidden.isError).toBe(true);
		const args = { path: 'shared/a.md', before: 'original', content: 'changed' };
		expect((await client.callTool({ name: 'propose_edit', arguments: args })).isError).toBe(true);
		adapter.writeEnabled = () => true;
		const proposed = await client.callTool({ name: 'propose_edit', arguments: args });
		expect(proposed.isError).not.toBe(true); expect(JSON.stringify(proposed)).toContain('pending_review');
		await client.close();
	});
});
