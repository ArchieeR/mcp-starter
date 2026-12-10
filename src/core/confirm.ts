import { inputRequired, inputResponse } from '@modelcontextprotocol/server';
import { z } from 'zod';
import type { ConfirmStore } from './stores';

/**
 * The person's yes before a risky action runs, by one of two routes:
 *
 * 1. Elicitation, for a client that declares a form capability. The tool
 *    answers input_required with a yes/no form; the client asks the person in
 *    its own UI (not the model) and retries with the answer.
 * 2. A confirm token, for every other client. The first call changes nothing
 *    and returns the question plus a token; only a second call carrying it runs.
 *
 * Either way the server holds the proof: a random id in the ConfirmStore,
 * bound to the caller, the tool and these exact arguments, good for ten
 * minutes and spent on first use. Never take the yes from an argument the
 * model filled in itself.
 */
export const CONFIRM_TOKEN_ARG = 'confirm_token';
export const CONFIRM_INPUT_KEY = 'confirm';
export const CONFIRM_TTL_MS = 10 * 60 * 1000;

type Args = Record<string, unknown>;
type Route = 'elicitation' | 'token';

function stable(value: unknown, top = false): unknown {
  if (Array.isArray(value)) return value.map((v) => stable(v));
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.keys(value as Args)
        .filter((k) => !(top && k === CONFIRM_TOKEN_ARG))
        .sort()
        .map((k) => [k, stable((value as Args)[k])]),
    );
  return value;
}

export async function sha256Hex(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function argsDigest(args: Args): Promise<string> {
  return sha256Hex(JSON.stringify(stable(args, true)));
}

/** Loose view of the SDK's per-request context, so this works for 2025 and 2026 clients. */
export interface McpReqView {
  envelope?: Record<string, unknown>;
  inputResponses?: Record<string, unknown>;
  requestState?: () => unknown;
}

export function clientCanElicitForm(req: McpReqView | undefined): boolean {
  const caps = req?.envelope?.['io.modelcontextprotocol/clientCapabilities'] as { elicitation?: Record<string, unknown> } | undefined;
  const e = caps?.elicitation;
  if (!e || typeof e !== 'object') return false;
  return 'form' in e || !('url' in e);
}

const FORM = {
  type: 'object' as const,
  properties: { confirm: { type: 'boolean' as const, title: 'Yes, go ahead', default: false } },
  required: ['confirm'],
};

const typed = (payload: Record<string, unknown>) => ({
  content: [{ type: 'text' as const, text: JSON.stringify(payload, null, 2) }],
  structuredContent: payload,
});

/** Fields every gated tool's output schema must allow, for the not-run-yet results. */
export const GATE_OUTPUT = {
  status: z.enum(['done', 'needs_confirmation', 'declined', 'cancelled', 'confirmation_expired']),
  saved: z.boolean(),
  question: z.string().optional(),
  [CONFIRM_TOKEN_ARG]: z.string().optional(),
  expires_in_minutes: z.number().optional(),
  next_step: z.string().optional(),
};

function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return 'ac_' + btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const ID_SHAPE = /^ac_[A-Za-z0-9_-]{32}$/;

export type GateResult = { run: true; args: Args } | { run: false; result: unknown };

/** Decides whether a gated call may run now: the args to run with (token removed), or the result to send instead. */
export async function gate(
  store: ConfirmStore,
  opts: { actor: string; tool: string; question: string; args: Args; req: McpReqView | undefined; now: number },
): Promise<GateResult> {
  const { [CONFIRM_TOKEN_ARG]: token, ...rest } = opts.args;
  const digest = await argsDigest(opts.args);
  const match = (route: Route) => ({ actor: opts.actor, tool: opts.tool, argsDigest: digest, route });
  const spend = (id: unknown, route: Route) => (typeof id === 'string' && ID_SHAPE.test(id) ? store.consume(id, match(route), opts.now) : Promise.resolve(false));

  const answer = inputResponse(opts.req?.inputResponses, CONFIRM_INPUT_KEY);
  if (answer.kind === 'elicit') {
    if (!(await spend(opts.req?.requestState?.(), 'elicitation'))) return { run: false, result: expired() };
    if (answer.action === 'cancel') return { run: false, result: notDone('cancelled') };
    if (answer.action !== 'accept' || answer.content?.confirm !== true) return { run: false, result: notDone('declined') };
    return { run: true, args: rest };
  }

  if (typeof token === 'string' && token.length > 0) {
    if (!(await spend(token, 'token'))) return { run: false, result: expired() };
    return { run: true, args: rest };
  }

  const route: Route = clientCanElicitForm(opts.req) ? 'elicitation' : 'token';
  const id = newId();
  await store.put({ id, ...match(route), expiresAt: opts.now + CONFIRM_TTL_MS });
  if (route === 'elicitation')
    return {
      run: false,
      result: inputRequired({
        inputRequests: { [CONFIRM_INPUT_KEY]: inputRequired.elicit({ message: opts.question, requestedSchema: FORM }) },
        requestState: id,
      }),
    };
  return {
    run: false,
    result: typed({
      status: 'needs_confirmation',
      saved: false,
      question: opts.question,
      [CONFIRM_TOKEN_ARG]: id,
      expires_in_minutes: CONFIRM_TTL_MS / 60_000,
      next_step: `Nothing was saved yet. Ask the person this in your own words: ${opts.question} Only after they say yes, call this tool again with the same arguments plus ${CONFIRM_TOKEN_ARG}: "${id}". A yes given before they saw this question does not count. If they say no, do not call it again.`,
    }),
  };
}

function notDone(reason: 'declined' | 'cancelled') {
  return typed({
    status: reason,
    saved: false,
    next_step:
      reason === 'cancelled'
        ? 'The person closed the question without answering. Nothing was saved. Ask them in chat whether they still want this.'
        : 'The person said no. Nothing was saved. Do not try again unless they ask.',
  });
}

function expired() {
  return typed({
    status: 'confirmation_expired',
    saved: false,
    next_step: `That yes is no longer valid (used, older than ${CONFIRM_TTL_MS / 60_000} minutes, or for different arguments). Nothing was saved. Call the tool again without ${CONFIRM_TOKEN_ARG} to ask again.`,
  });
}
