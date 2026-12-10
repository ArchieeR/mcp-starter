import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { builtinTools } from './builtins';
import { CONFIRM_TOKEN_ARG, gate, type McpReqView } from './confirm';
import type { Guide } from './guides';
import { skillsFor } from './skills';
import type { CoreDeps } from './stores';
import { ToolRefusal, type Audience, type Caller, type Role, type ToolContext, type ToolDef } from './types';

/** An MCP Apps widget: self-contained HTML served as a ui:// resource. */
export interface Widget {
  /** ui://<prefix>/<name>.html */
  uri: string;
  name: string;
  html: string;
}

/** Everything app specific. The core turns it into a server; adapters serve it. */
export interface AppDef<D extends CoreDeps = CoreDeps> {
  /** Tool and guide prefix, lowercase: starter, aldr, rheos. */
  prefix: string;
  /** Display name. */
  name: string;
  version: string;
  /** One or two lines. The workflow lives in guides, not here. */
  about: string;
  tools: ToolDef<any, any, D>[];
  guides: readonly Guide[];
  widgets?: Widget[];
}

const VISIBLE: Record<Role, Audience[]> = {
  public: ['public'],
  member: ['public', 'member', 'signed_in'],
  admin: ['public', 'member', 'signed_in', 'admin'],
};

export function allTools<D extends CoreDeps>(app: AppDef<D>): ToolDef[] {
  return [...(app.tools as ToolDef[]), ...builtinTools(app)];
}

/** Which tools a caller can see. Agents have no account of their own, so no member tools. */
export function visibleTools(all: ToolDef[], caller: Caller): ToolDef[] {
  const audiences = VISIBLE[caller.role].filter((a) => !(caller.kind === 'agent' && a === 'member'));
  return all.filter((t) => audiences.includes(t.audience));
}

export function instructions(app: AppDef<any>): string {
  return `${app.about} Before anything else, load the ${app.prefix}-get-started skill from this server if your app loads MCP skills; otherwise call ${app.prefix}_guide_read with topic "${app.prefix}-get-started". Then follow it. Report errors, wrong results, slow calls and confusing descriptions with ${app.prefix}_feedback_send as soon as you hit them.`;
}

export function refusalData(r: ToolRefusal): Record<string, unknown> {
  return { error: r.code, hint: r.hint, ...r.extra };
}

const TOKEN_ARG = z
  .string()
  .max(80)
  .optional()
  .describe('Only after the person said yes to the question this tool returned (status needs_confirmation): the confirm_token from that answer, with the same other arguments. Never invent one.');

/** A short audit target (an id or kind), never free text. */
function auditTarget(input: Record<string, unknown>): string | null {
  for (const key of ['id', 'slug', 'kind', 'topic']) {
    const v = input[key];
    if (typeof v === 'string') return `${key}:${v.slice(0, 120)}`;
  }
  return null;
}

/**
 * A fresh server per request (MCP 2026-07-28 is stateless, any instance can
 * answer). Tools are registered only for what this caller may call. The
 * cross-cutting rules (annotations, strict inputs, confirm gate, refusal
 * shape, audit) run here, once, for every tool.
 */
export async function buildServer<D extends CoreDeps>(
  app: AppDef<D>,
  caller: Caller,
  deps: D,
  opts: { now?: () => Date; waitUntil?: (p: Promise<unknown>) => void } = {},
): Promise<McpServer> {
  const now = opts.now ?? (() => new Date());
  const server = new McpServer({ name: app.prefix, title: app.name, version: app.version }, { instructions: instructions(app) });
  const tools = visibleTools(allTools(app), caller);
  const ctx: ToolContext<D> = { caller, deps, now, visibleToolNames: new Set(tools.map((t) => t.name)) };
  const widgets = new Map((app.widgets ?? []).map((w) => [w.name, w]));

  for (const tool of tools) {
    const inputSchema = tool.confirm ? tool.input.extend({ [CONFIRM_TOKEN_ARG]: TOKEN_ARG }).strict() : tool.input;
    const widget = tool.widget ? widgets.get(tool.widget) : undefined;
    if (tool.widget && !widget) throw new Error(`${tool.name} names widget ${tool.widget}, which the app does not define`);
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema,
        outputSchema: tool.output,
        annotations: {
          title: tool.title,
          readOnlyHint: tool.kind === 'read',
          destructiveHint: false,
          idempotentHint: tool.kind === 'read',
          openWorldHint: false,
        },
        ...(widget ? { _meta: { ui: { resourceUri: widget.uri } } } : {}),
      },
      async (raw: Record<string, unknown>, sdkCtx: unknown) => {
        const started = Date.now();
        let outcome: { ok: boolean; code: string | null } = { ok: true, code: null };
        try {
          let input = raw;
          if (tool.confirm) {
            const { [CONFIRM_TOKEN_ARG]: _t, ...plain } = raw;
            // Validate before asking, so a bad call is refused rather than confirmed.
            const question = await tool.confirm(tool.input.parse(plain) as never, ctx as never);
            if (question) {
              const req = (sdkCtx as { mcpReq?: McpReqView } | undefined)?.mcpReq;
              const g = await gate(deps.confirms, { actor: caller.actorId, tool: tool.name, question, args: raw, req, now: now().getTime() });
              if (!g.run) {
                outcome = { ok: true, code: 'asked' };
                return g.result as never;
              }
              input = g.args;
            } else input = plain;
          }
          const res = await tool.run(ctx as never, input as never);
          return { content: [{ type: 'text' as const, text: res.text }], structuredContent: res.data as Record<string, unknown> };
        } catch (err) {
          if (err instanceof ToolRefusal) {
            outcome = { ok: false, code: err.code };
            const data = refusalData(err);
            return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify(data) }], structuredContent: data };
          }
          outcome = { ok: false, code: 'internal' };
          console.error(`tool ${tool.name} failed`, err);
          const data = { error: 'internal', hint: `Something went wrong on our side. Report it with ${app.prefix}_feedback_send if you can, and try again in a minute.` };
          return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify(data) }], structuredContent: data };
        } finally {
          if (caller.kind !== 'anonymous' || !outcome.ok) {
            const write = deps.audit
              .write({ actor: caller.actorId, tool: tool.name, target: auditTarget(raw), ok: outcome.ok, code: outcome.code, ms: Date.now() - started, at: now().toISOString() })
              .catch((e) => console.error('audit failed', e));
            if (opts.waitUntil) opts.waitUntil(write);
            else await write;
          }
        }
      },
    );
  }

  for (const w of widgets.values()) {
    server.registerResource(w.name, w.uri, { title: w.name, mimeType: 'text/html;profile=mcp-app' }, async (uri: URL) => ({
      contents: [{ uri: uri.href, mimeType: 'text/html;profile=mcp-app', text: w.html }],
    }));
  }

  (await skillsFor(app.prefix, app.guides, caller, ctx.visibleToolNames)).attach(server);
  return server;
}
