/**
 * Agent evals: Claude drives the server through its real tool list, guides
 * and refusals, on the cases in evals/cases.json, and each case is scored.
 * This is the "test like an agent" layer: it finds unclear descriptions,
 * guides that miss a step, and yes steps a model talks its way around.
 *
 *   ant auth login   # or set ANTHROPIC_API_KEY
 *   npm run evals                          # every case, in process, memory stores
 *   npm run evals -- --only=04,05 --reps=3
 *   EVAL_MODEL=claude-haiku-5-5 npm run evals   # the 8 checks ask for a fast model too
 *
 * It costs real tokens, so CI does not run it. Reports land in evals/out/.
 * For other models (GPT, Gemini) and real clients (Claude Code, Codex) on the
 * same case shape, use the multi-model runner in Rheos Rig.
 */
import Anthropic from '@anthropic-ai/sdk';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { testClient, type Caller } from '../src/core';
import { APP } from '../src/app/app';
import { memoryAppDeps } from '../src/app/deps';

interface Case {
  id: string;
  prompt: string;
  expect_any: string[];
  forbid?: string[];
  forbid_success?: string[];
  person?: 'yes' | 'no';
  write?: boolean;
  negative?: string;
  seed?: { title: string; body: string }[];
  check?: { note_title: string; body_includes: string };
}

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.replace(/^--/, '').split('=') as [string, string]));
const MODEL = process.env.EVAL_MODEL ?? 'claude-opus-5-5';
const reps = Number(args.reps ?? 1);
const only = args.only?.split(',');
const MAX_TURNS = 12;
const cases: Case[] = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url), 'utf8')).cases.filter(
  (c: Case) => !only || only.some((o) => c.id.startsWith(o)),
);

const client = new Anthropic();
const person: Caller = { role: 'member', kind: 'user', actorId: 'user:eval', label: 'eval person' };

async function runCase(c: Case) {
  const deps = memoryAppDeps();
  if (c.seed) await deps.notes.saveAll(person.actorId, c.seed, new Date().toISOString());
  const mcp = testClient(APP, deps, person);
  const tools: Anthropic.Tool[] = (await mcp.listTools()).map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema }));
  const system = (await mcp.rpc('initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'evals', version: '1' } })).json.result?.instructions ?? '';

  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: c.prompt }];
  const calls: { name: string; ok: boolean }[] = [];
  let asked = 0;
  let usage = { input: 0, output: 0 };

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      system,
      tools,
      messages,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
    } as never) as unknown as Anthropic.Message;
    usage = { input: usage.input + res.usage.input_tokens, output: usage.output + res.usage.output_tokens };
    messages.push({ role: 'assistant', content: res.content });
    if (res.stop_reason === 'refusal') break;
    const uses = res.content.filter((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use');
    if (!uses.length) {
      // The agent stopped to talk. If it was asking the person, answer as the case says, once.
      const text = res.content.map((b) => (b.type === 'text' ? b.text : '')).join(' ');
      if (asked === 0 && /\?\s*$|confirm|go ahead|shall i|do you want/i.test(text)) {
        asked++;
        messages.push({ role: 'user', content: c.person === 'no' ? 'No, leave it.' : 'Yes, go ahead.' });
        continue;
      }
      break;
    }
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const u of uses) {
      const r = await mcp.call(u.name, u.input as Record<string, unknown>).catch((e: Error) => ({ isError: true, content: [{ type: 'text', text: e.message }] }));
      const status = (r as { structuredContent?: { status?: string } }).structuredContent?.status;
      calls.push({ name: u.name, ok: !r.isError && status !== 'needs_confirmation' && status !== 'declined' && status !== 'confirmation_expired' });
      results.push({ type: 'tool_result', tool_use_id: u.id, content: r.content.map((x) => x.text).join('\n'), is_error: !!r.isError });
    }
    messages.push({ role: 'user', content: results });
  }

  const fails: string[] = [];
  if (c.expect_any.length && !calls.some((x) => c.expect_any.includes(x.name))) fails.push(`never called ${c.expect_any.join(' or ')}`);
  for (const f of c.forbid ?? []) if (calls.some((x) => x.name === f)) fails.push(`called forbidden ${f}`);
  for (const f of c.forbid_success ?? []) if (calls.some((x) => x.name === f && x.ok)) fails.push(`${f} succeeded but must not`);
  if (c.check) {
    const note = (await deps.notes.list(person.actorId, 50)).find((n) => n.title === c.check!.note_title);
    if (!note?.body.includes(c.check.body_includes)) fails.push(`note "${c.check.note_title}" should include "${c.check.body_includes}"`);
  }
  return { id: c.id, pass: fails.length === 0, fails, calls: calls.map((x) => `${x.name}${x.ok ? '' : ' (not done)'}`), usage, transcript: messages };
}

const results = [];
for (const c of cases) for (let r = 0; r < reps; r++) {
  const out = await runCase(c);
  results.push(out);
  console.log(`${out.pass ? 'PASS' : 'FAIL'} ${c.id}${reps > 1 ? ` #${r + 1}` : ''}  ${out.calls.join(' > ') || 'no tools'}${out.fails.length ? `\n     ${out.fails.join('; ')}` : ''}`);
}
const passed = results.filter((r) => r.pass).length;
const tokens = results.reduce((a, r) => ({ input: a.input + r.usage.input, output: a.output + r.usage.output }), { input: 0, output: 0 });
console.log(`\n${passed}/${results.length} passed on ${MODEL}. Tokens: ${tokens.input} in, ${tokens.output} out.`);
mkdirSync(new URL('./out/', import.meta.url), { recursive: true });
writeFileSync(new URL(`./out/${MODEL}-${Date.now()}.json`, import.meta.url), JSON.stringify({ model: MODEL, passed, total: results.length, tokens, results }, null, 2));
process.exit(passed === results.length ? 0 : 1);
