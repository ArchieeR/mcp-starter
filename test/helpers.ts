import { createMcpHandler } from '@modelcontextprotocol/server';
import { buildServer, type Caller } from '../src/core';
import { APP } from '../src/app/app';
import { memoryAppDeps, type AppDeps } from '../src/app/deps';

export const member: Caller = { role: 'member', kind: 'user', actorId: 'user:abc', label: 'sam@example.com' };
export const agent: Caller = { role: 'admin', kind: 'agent', actorId: 'agent:muse', label: 'Muse' };

const META = (caps: Record<string, unknown>) => ({
  'io.modelcontextprotocol/protocolVersion': '2026-07-28',
  'io.modelcontextprotocol/clientInfo': { name: 'test', version: '1' },
  'io.modelcontextprotocol/clientCapabilities': caps,
});

/**
 * One JSON-RPC call over the real Streamable HTTP handler. `modern` sends it
 * as a stateless 2026-07-28 request with those client capabilities; leave it
 * out to act as a 2025-11-25 client.
 */
export async function rpc(deps: AppDeps, caller: Caller, method: string, params: Record<string, unknown> = {}, modern?: Record<string, unknown>) {
  const handler = createMcpHandler(() => buildServer(APP, caller, deps), { legacy: 'stateless' });
  const headers: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };
  if (modern) {
    headers['mcp-protocol-version'] = '2026-07-28';
    headers['mcp-method'] = method;
    if (typeof params.name === 'string') headers['mcp-name'] = params.name;
    else if (typeof params.uri === 'string' && method === 'resources/read') headers['mcp-name'] = params.uri;
    params = { ...params, _meta: META(modern) };
  } else headers['mcp-protocol-version'] = '2025-11-25';
  const res = await handler.fetch(
    new Request('https://example.test/mcp', { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }),
  );
  const text = await res.text();
  const json = text.startsWith('{') ? JSON.parse(text) : JSON.parse(text.split('\n').find((l) => l.startsWith('data: '))!.slice(6));
  return { status: res.status, json, text };
}

export const call = (deps: AppDeps, caller: Caller, name: string, args: Record<string, unknown>, modern?: Record<string, unknown>) =>
  rpc(deps, caller, 'tools/call', { name, arguments: args }, modern);

export const fresh = memoryAppDeps;
