import { createMcpHandler } from '@modelcontextprotocol/server';
import { sha256Hex } from './confirm';
import { buildServer, type AppDef } from './server';
import type { CoreDeps } from './stores';
import { ANONYMOUS, type Caller, type Role } from './types';

/**
 * Agent API keys: `<prefix>_ak_<64 hex>`, stored only as a SHA-256 hash.
 * The key decides the role. People sign in with OAuth instead (see README).
 */
export interface KeyStore {
  resolve(hash: string): Promise<{ id: string; label: string; role: Role } | null>;
}

export function newApiKey(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return `${prefix}_ak_${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export async function callerFromKey(prefix: string, keys: KeyStore, header: string | null): Promise<Caller | null> {
  const m = header?.match(/^Bearer\s+(\S+)$/i);
  if (!m || !new RegExp(`^${prefix}_ak_[0-9a-f]{64}$`).test(m[1]!)) return null;
  const k = await keys.resolve(await sha256Hex(m[1]!));
  return k ? { role: k.role, kind: 'agent', actorId: `agent:${k.id}`, label: k.label } : null;
}

/**
 * The same web-standard handler for every runtime:
 *   /public  open, public tools only
 *   /mcp     signed in (an agent key here; add OAuth for people)
 * Workers pass a Request straight in; Node and Firebase convert first.
 */
export function mcpFetch<D extends CoreDeps>(app: AppDef<D>, deps: D, keys: KeyStore, opts: { waitUntil?: (p: Promise<unknown>) => void } = {}) {
  const serve = (request: Request, caller: Caller) =>
    createMcpHandler(() => buildServer(app, caller, deps, { waitUntil: opts.waitUntil }), { legacy: 'stateless' }).fetch(request);

  return async function fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/public') return serve(request, ANONYMOUS);
    if (url.pathname === '/mcp') {
      const caller = await callerFromKey(app.prefix, keys, request.headers.get('authorization'));
      if (!caller)
        return new Response(JSON.stringify({ error: 'login_required', hint: `Send an ${app.prefix}_ak_ API key as a Bearer token, or use /public.` }), {
          status: 401,
          headers: { 'content-type': 'application/json', 'www-authenticate': 'Bearer' },
        });
      return serve(request, caller);
    }
    if (url.pathname === '/') return new Response(`${app.name} MCP server.\n\nSigned in: /mcp\nOpen: /public\n`, { headers: { 'content-type': 'text/plain' } });
    return new Response('Not found', { status: 404 });
  };
}

export class MemoryKeyStore implements KeyStore {
  constructor(private readonly keys: Map<string, { id: string; label: string; role: Role }> = new Map()) {}
  async add(key: string, v: { id: string; label: string; role: Role }) {
    this.keys.set(await sha256Hex(key), v);
  }
  async resolve(hash: string) {
    return this.keys.get(hash) ?? null;
  }
}
