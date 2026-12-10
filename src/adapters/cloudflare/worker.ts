import { linearTracker, mcpFetch } from '../../core';
import { APP } from '../../app/app';
import type { AppDeps } from '../../app/deps';
import { d1Audit, d1Confirms, d1Feedback, d1Idempotency, d1Keys, d1Notes } from './d1';

/**
 * Cloudflare Workers adapter (our default). D1 for every store.
 * People sign in: wrap this with @cloudflare/workers-oauth-provider the way
 * apps/aldr-mcp/src/index.ts does (apiRoute /mcp, CIMD on, DCR fallback, an
 * external token resolver for agent keys).
 */
export interface Env {
  DB: D1Database;
  LINEAR_API_KEY?: string;
  LINEAR_TEAM_ID?: string;
}

function deps(env: Env): AppDeps {
  return {
    confirms: d1Confirms(env.DB),
    idempotency: d1Idempotency(env.DB),
    feedback: d1Feedback(env.DB),
    audit: d1Audit(env.DB),
    notes: d1Notes(env.DB),
    tracker: env.LINEAR_API_KEY && env.LINEAR_TEAM_ID ? linearTracker({ apiKey: env.LINEAR_API_KEY, teamId: env.LINEAR_TEAM_ID, app: APP.name }) : undefined,
  };
}

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    return mcpFetch(APP, deps(env), d1Keys(env.DB), { waitUntil: (p) => ctx.waitUntil(p) })(request);
  },
} satisfies ExportedHandler<Env>;
