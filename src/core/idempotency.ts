import { argsDigest } from './confirm';
import type { IdempotencyStore } from './stores';
import { ToolRefusal, type ToolResult } from './types';

/**
 * Runs a write once per idempotency key. A retry with the same key and the
 * same arguments gets the first result back; different arguments are refused.
 * With no key it just runs.
 */
export async function once<R extends ToolResult>(
  store: IdempotencyStore,
  p: { actor: string; tool: string; key: string | undefined; args: Record<string, unknown>; at: string },
  run: () => Promise<R>,
): Promise<R> {
  if (!p.key) return run();
  const { idempotency_key: _k, ...rest } = p.args;
  const digest = await argsDigest(rest);
  const prior = await store.get(p.actor, p.tool, p.key);
  if (prior) {
    if (prior.argsDigest !== digest)
      throw new ToolRefusal('idempotency_conflict', 'This idempotency_key was already used with different arguments. Use a new key for a new change.');
    return prior.result as R;
  }
  const result = await run();
  await store.put(p.actor, p.tool, p.key, digest, result, p.at);
  return result;
}
