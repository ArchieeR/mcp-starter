import type { z } from 'zod';

/**
 * Who is calling. The credential decides the role, never an argument.
 * - public: no sign in (the /public endpoint)
 * - member: a signed in person
 * - admin: a signed in person on the admin list
 * kind says whether a person or their agent (API key) is on the other end.
 */
export type Role = 'public' | 'member' | 'admin';

export interface Caller {
  role: Role;
  kind: 'anonymous' | 'user' | 'agent';
  /** Stable id for audit, confirmations and ownership: 'anon', 'user:<sub>', 'agent:<key id>'. */
  actorId: string;
  label: string;
}

export const ANONYMOUS: Caller = { role: 'public', kind: 'anonymous', actorId: 'anon', label: 'anonymous' };

/**
 * Who may see a tool. A tool a caller can't use is never listed for them.
 * signed_in: any signed in caller, people and agents (e.g. feedback).
 * member: signed in people only (agents have no account of their own).
 */
export type Audience = 'public' | 'member' | 'signed_in' | 'admin';

/**
 * Refusal codes a caller can act on. Reuse one before adding one.
 * A refusal is a result, not an exception on the wire: { error, hint }.
 */
export type RefusalCode =
  | 'not_found'
  | 'bad_input'
  | 'limit'
  | 'stale'
  | 'idempotency_conflict'
  | 'login_required'
  | 'forbidden';

export class ToolRefusal extends Error {
  constructor(
    readonly code: RefusalCode,
    readonly hint: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(hint);
  }
}

/**
 * Every result has two forms (code mode, typed outputs in MCP 2026-07-28):
 * `data` is structuredContent, checked against `output`, for scripts that
 * chain tools; `text` is a complete plain answer for an assistant reading it.
 * Put the ids the next tool needs in `data`.
 */
export interface ToolResult<O extends z.ZodObject = z.ZodObject> {
  text: string;
  data: z.infer<O>;
}

export function reply<O extends z.ZodObject>(text: string, data: z.infer<O>): ToolResult<O> {
  return { text, data };
}

export interface ToolContext<D = unknown> {
  caller: Caller;
  deps: D;
  now: () => Date;
  /** Tools this caller can call, so answers and guides only name those. */
  visibleToolNames: Set<string>;
}

export interface ToolDef<S extends z.ZodObject = z.ZodObject, O extends z.ZodObject = z.ZodObject, D = any> {
  /** <prefix>_<noun>_<verb>, e.g. starter_notes_list. Names must search well. */
  name: string;
  title: string;
  /** Opens with the job in the person's words, then when NOT to use it and what to use instead. */
  description: string;
  audience: Audience;
  /** A read tool only reads, a write tool only writes. */
  kind: 'read' | 'write';
  /** Flat and strict. */
  input: S;
  /** Shape of `data` in every successful result, advertised as outputSchema. */
  output: O;
  /**
   * The person's yes. Return the question to ask, or null when this call
   * needs none (e.g. it changes nothing risky). Thrown refusals are sent as refusals.
   */
  confirm?: (input: z.infer<S>, ctx: ToolContext<D>) => string | null | Promise<string | null>;
  /** An MCP Apps widget (ui:// resource) that renders this tool's result. The text still stands alone. */
  widget?: string;
  run: (ctx: ToolContext<D>, input: z.infer<S>) => Promise<ToolResult<O>>;
}

export function defineTool<S extends z.ZodObject, O extends z.ZodObject, D = any>(def: ToolDef<S, O, D>): ToolDef<S, O, D> {
  return def;
}

/** defineTool with your app's deps fixed, so inputs and outputs still infer: `const tool = toolsWith<AppDeps>()`. */
export function toolsWith<D>() {
  return <S extends z.ZodObject, O extends z.ZodObject>(def: ToolDef<S, O, D>): ToolDef<S, O, D> => def;
}
