import { createMcpHandler } from '@modelcontextprotocol/server';
import { buildServer, type AppDef } from './server';
import type { CoreDeps } from './stores';
import type { Caller } from './types';

/**
 * Talk to an app over the real Streamable HTTP transport, in process, the way
 * a client would. Used by the conformance suite, your own tests and the agent
 * evals. `modern` sends stateless 2026-07-28 requests with those client
 * capabilities; leave it out to act as a 2025-11-25 client.
 */
export function testClient<D extends CoreDeps>(app: AppDef<D>, deps: D, caller: Caller, opts: { modern?: Record<string, unknown> } = {}) {
  async function rpc(method: string, params: Record<string, unknown> = {}) {
    const handler = createMcpHandler(() => buildServer(app, caller, deps), { legacy: 'stateless' });
    const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
    if (opts.modern) {
      headers['mcp-protocol-version'] = '2026-07-28';
      headers['mcp-method'] = method;
      if (typeof params.name === 'string') headers['mcp-name'] = params.name;
      else if (typeof params.uri === 'string' && method === 'resources/read') headers['mcp-name'] = params.uri;
      params = {
        ...params,
        _meta: {
          'io.modelcontextprotocol/protocolVersion': '2026-07-28',
          'io.modelcontextprotocol/clientInfo': { name: 'mcp-starter-test', version: '1' },
          'io.modelcontextprotocol/clientCapabilities': opts.modern,
        },
      };
    } else headers['mcp-protocol-version'] = '2025-11-25';
    const res = await handler.fetch(new Request('https://test.local/mcp', { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }));
    const text = await res.text();
    const line = text.startsWith('{') ? text : text.split('\n').find((l) => l.startsWith('data: '))?.slice(6);
    if (!line) throw new Error(`${method}: no JSON-RPC body (HTTP ${res.status})`);
    return { status: res.status, json: JSON.parse(line) as { result?: any; error?: any }, text };
  }
  return {
    rpc,
    async listTools(): Promise<any[]> {
      const r = await rpc('tools/list');
      if (!r.json.result) throw new Error(`tools/list failed: ${JSON.stringify(r.json.error)}`);
      return r.json.result.tools;
    },
    async call(name: string, args: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
      const r = await rpc('tools/call', { name, arguments: args, ...extra });
      if (!r.json.result) throw new Error(`tools/call ${name} failed: ${JSON.stringify(r.json.error)}`);
      return r.json.result as { content: { type: string; text: string }[]; structuredContent?: any; isError?: boolean; inputRequests?: any; requestState?: string };
    },
    async read(uri: string) {
      const r = await rpc('resources/read', { uri });
      if (!r.json.result) throw new Error(`resources/read ${uri} failed: ${JSON.stringify(r.json.error)}`);
      return r.json.result.contents as { uri: string; mimeType?: string; text?: string }[];
    },
  };
}
