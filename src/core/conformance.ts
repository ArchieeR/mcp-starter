import { allTools, visibleTools, type AppDef } from './server';
import { isGuideOpen, renderGuide, toolNamePattern } from './guides';
import { testClient } from './testing';
import { widgetProblems } from './ui';
import type { CoreDeps } from './stores';
import { ANONYMOUS, type Caller } from './types';

/**
 * The agent-first rules as checks any app gets for free. Each check throws
 * with a plain reason when the app breaks a rule. Framework agnostic: loop
 * over them in vitest, node:test or a CI script.
 *
 *   for (const c of conformance(APP, memoryAppDeps)) it(c.name, c.run);
 */
export interface Check {
  name: string;
  run: () => Promise<void>;
}

const VERBS = ['list', 'read', 'save', 'send', 'search', 'create', 'delete', 'edit', 'undo', 'open', 'submit', 'check'];

export function conformance<D extends CoreDeps>(app: AppDef<D>, makeDeps: () => D, opts: { member?: Caller; admin?: Caller } = {}): Check[] {
  const member: Caller = opts.member ?? { role: 'member', kind: 'user', actorId: 'user:conformance', label: 'conformance member' };
  const admin: Caller = opts.admin ?? { role: 'admin', kind: 'user', actorId: 'user:conformance-admin', label: 'conformance admin' };
  const all = allTools(app);
  const names = new Set(all.map((t) => t.name));
  const fail = (problems: string[]) => {
    if (problems.length) throw new Error(problems.join('\n'));
  };
  const check = (name: string, run: () => void | Promise<void>): Check => ({ name, run: async () => run() });

  return [
    check('tool names are <prefix>_<noun>_<verb> and unique', () => {
      const re = new RegExp(`^${app.prefix}_[a-z]+(_[a-z]+)*_(${VERBS.join('|')})$`);
      fail(all.filter((t) => !re.test(t.name)).map((t) => `${t.name}: rename to ${app.prefix}_<noun>_<verb> (verbs: ${VERBS.join(', ')})`));
      if (names.size !== all.length) throw new Error('duplicate tool names');
    }),
    check('descriptions open with the job, name only real tools, and have no long dashes', () => {
      const p: string[] = [];
      for (const t of all) {
        if (t.description.length < 40) p.push(`${t.name}: description too short to say the job and when not to use it`);
        if (/[\u2013\u2014]/.test(t.description + t.title)) p.push(`${t.name}: long dash`);
        for (const n of t.description.match(toolNamePattern(app.prefix)) ?? []) if (!names.has(n)) p.push(`${t.name}: names ${n}, which does not exist`);
      }
      fail(p);
    }),
    check('read tools never ask for a yes; gated tools can return the not-run-yet results', () => {
      const p: string[] = [];
      for (const t of all) {
        if (t.kind === 'read' && t.confirm) p.push(`${t.name}: a read tool must not need a yes`);
        if (t.confirm && !('status' in t.output.shape && 'saved' in t.output.shape)) p.push(`${t.name}: spread GATE_OUTPUT into its output schema`);
      }
      fail(p);
    }),
    check('guides: get-started exists, every tool is taught, every named tool exists', () => {
      const p: string[] = [];
      if (!app.guides.some((g) => g.name === `${app.prefix}-get-started`)) p.push(`add a ${app.prefix}-get-started guide`);
      const taught = new Set<string>();
      for (const g of app.guides) {
        if (!g.name.startsWith(`${app.prefix}-`)) p.push(`${g.name}: guide names start with ${app.prefix}-`);
        if (/[\u2013\u2014]/.test(g.body + g.description)) p.push(`${g.name}: long dash`);
        for (const n of g.body.match(toolNamePattern(app.prefix)) ?? []) (names.has(n) ? taught.add(n) : p.push(`${g.name}: names ${n}, which does not exist`));
        for (const r of g.requires ?? []) if (!names.has(r)) p.push(`${g.name}: requires ${r}, which does not exist`);
      }
      for (const t of app.tools) if (!taught.has(t.name)) p.push(`${t.name}: no guide line names it, so agents never learn when to use it`);
      fail(p);
    }),
    check('every unmarked guide line survives on an anonymous connection', () => {
      const visible = new Set(visibleTools(all, ANONYMOUS).map((t) => t.name));
      const p: string[] = [];
      for (const g of app.guides.filter((x) => isGuideOpen(x, visible))) {
        const served = renderGuide(app.prefix, app.guides, g, visible);
        for (const line of g.body.split('\n')) if (line.trim() && !line.startsWith('~ ') && !served.includes(line)) p.push(`${g.name}: mark with "~ " or reword: ${line}`);
      }
      fail(p);
    }),
    check('widgets: linked ones exist, and each works in a sandboxed host', () => {
      const widgets = new Map((app.widgets ?? []).map((w) => [w.name, w]));
      const p: string[] = [];
      for (const t of all) if (t.widget && !widgets.has(t.widget)) p.push(`${t.name}: widget ${t.widget} is not defined`);
      for (const w of widgets.values()) p.push(...widgetProblems(app.prefix, w));
      fail(p);
    }),
    check('over MCP: each role sees only its tools, for 2025 and 2026 clients', async () => {
      const deps = makeDeps();
      for (const modern of [undefined, {}]) {
        for (const caller of [ANONYMOUS, member, admin]) {
          const listed = new Set((await testClient(app, deps, caller, { modern }).listTools()).map((t) => t.name));
          const expected = new Set(visibleTools(all, caller).map((t) => t.name));
          const extra = [...listed].filter((n) => !expected.has(n));
          const missing = [...expected].filter((n) => !listed.has(n));
          if (extra.length || missing.length) throw new Error(`${caller.role} (${modern ? '2026' : '2025'}): extra ${extra.join(',') || 'none'}, missing ${missing.join(',') || 'none'}`);
        }
      }
    }),
    check('over MCP: every listed tool has an output schema and honest annotations', async () => {
      const tools = await testClient(app, makeDeps(), admin, { modern: {} }).listTools();
      const p: string[] = [];
      for (const t of tools) {
        const def = all.find((d) => d.name === t.name)!;
        if (!t.outputSchema) p.push(`${t.name}: no outputSchema`);
        if (t.annotations?.readOnlyHint !== (def.kind === 'read')) p.push(`${t.name}: readOnlyHint does not match kind`);
      }
      fail(p);
    }),
    check('over MCP: guides are served as skills and widgets as ui:// resources', async () => {
      const deps = makeDeps();
      const c = testClient(app, deps, admin, { modern: {} });
      const visible = new Set(visibleTools(all, admin).map((t) => t.name));
      for (const g of app.guides.filter((x) => isGuideOpen(x, visible))) {
        const [doc] = await c.read(`skill://${app.prefix}/${g.name}/SKILL.md`);
        if (!doc?.text?.includes(`name: ${g.name}`)) throw new Error(`skill ${g.name} not served`);
      }
      for (const w of app.widgets ?? []) {
        const [doc] = await c.read(w.uri);
        if (doc?.mimeType !== 'text/html;profile=mcp-app') throw new Error(`${w.uri}: mimeType must be text/html;profile=mcp-app`);
      }
    }),
    check('over MCP: the fallback guide tool works for an anonymous caller', async () => {
      const r = await testClient(app, makeDeps(), ANONYMOUS).call(`${app.prefix}_guide_read`, { topic: `${app.prefix}-get-started` });
      if (r.isError || !r.structuredContent?.guide) throw new Error('guide_read failed anonymously');
    }),
  ];
}
