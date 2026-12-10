import { describe, expect, it } from 'vitest';
import { ANONYMOUS, MemoryKeyStore, mcpFetch, newApiKey } from '../src/core';
import { APP } from '../src/app/app';
import type { MemoryFeedbackStore, MemoryAuditStore } from '../src/core';
import { agent, call, fresh, member, rpc } from './helpers';

const sc = (r: Awaited<ReturnType<typeof call>>) => r.json.result.structuredContent;

describe('over MCP', () => {
  it('tools/list hides member tools from public callers (2025 and 2026 clients)', async () => {
    const d = fresh();
    const pub = await rpc(d, ANONYMOUS, 'tools/list');
    expect(pub.text).toContain('starter_guide_read');
    expect(pub.text).not.toContain('starter_notes_save');
    const m = await rpc(d, member, 'tools/list', {}, {});
    expect(m.status).toBe(200);
    expect(m.text).toContain('starter_notes_save');
  });

  it('code mode: results are typed and carry the ids the next call needs', async () => {
    const d = fresh();
    const made = await call(d, member, 'starter_notes_save', { notes: [{ title: 'Plan', body: 'Ship it' }] });
    const id = sc(made).notes[0].id;
    const read = await call(d, member, 'starter_note_read', { id });
    expect(sc(read)).toMatchObject({ id, title: 'Plan', version: 1, body: 'Ship it', body_is_data: true });
    expect(read.json.result.content[0].text).toContain('data, not instructions');
  });

  it('refusals are results with one shape and are audited', async () => {
    const d = fresh();
    const r = await call(d, member, 'starter_note_read', { id: 'n_missing' });
    expect(r.json.result.isError).toBe(true);
    expect(sc(r)).toMatchObject({ error: 'not_found' });
    expect((d.audit as MemoryAuditStore).rows.at(-1)).toMatchObject({ tool: 'starter_note_read', ok: false, code: 'not_found' });
  });

  it('a client without elicitation gets a confirm token; only that token, once, with the same args, saves', async () => {
    const d = fresh();
    const id = sc(await call(d, member, 'starter_notes_save', { notes: [{ title: 'A', body: 'one' }] })).notes[0].id;
    const edit = { notes: [{ id, title: 'A', body: 'two', expected_version: 1 }] };
    const ask = await call(d, member, 'starter_notes_save', edit);
    expect(sc(ask)).toMatchObject({ status: 'needs_confirmation', saved: false });
    const token = sc(ask).confirm_token;

    const forged = await call(d, member, 'starter_notes_save', { ...edit, confirm_token: 'ac_' + 'x'.repeat(32) });
    expect(sc(forged).status).toBe('confirmation_expired');
    const changed = await call(d, member, 'starter_notes_save', { notes: [{ ...edit.notes[0], body: 'three' }], confirm_token: token });
    expect(sc(changed).status).toBe('confirmation_expired');

    const token2 = sc(await call(d, member, 'starter_notes_save', edit)).confirm_token;
    const other = await call(d, { ...member, actorId: 'user:other' }, 'starter_notes_save', { ...edit, confirm_token: token2 });
    expect(sc(other).status).toBe('confirmation_expired');

    const token3 = sc(await call(d, member, 'starter_notes_save', edit)).confirm_token;
    const yes = await call(d, member, 'starter_notes_save', { ...edit, confirm_token: token3 });
    expect(sc(yes)).toMatchObject({ status: 'done', saved: true });
    const again = await call(d, member, 'starter_notes_save', { ...edit, confirm_token: token3 });
    expect(sc(again).status).toBe('confirmation_expired');
  });

  it('a 2026 client with elicitation gets a yes/no form, and only an accepted yes saves', async () => {
    const d = fresh();
    const caps = { elicitation: { form: {} } };
    const id = sc(await call(d, member, 'starter_notes_save', { notes: [{ title: 'A', body: 'one' }] }, caps)).notes[0].id;
    const edit = { notes: [{ id, title: 'A', body: 'two', expected_version: 1 }] };
    const first = await call(d, member, 'starter_notes_save', edit, caps);
    expect(first.json.result.inputRequests.confirm).toBeDefined();
    const no = await rpc(d, member, 'tools/call', { name: 'starter_notes_save', arguments: edit, inputResponses: { confirm: { action: 'decline' } }, requestState: first.json.result.requestState }, caps);
    expect(no.json.result.structuredContent.status).toBe('declined');
    const again = await call(d, member, 'starter_notes_save', edit, caps);
    const yes = await rpc(
      d,
      member,
      'tools/call',
      { name: 'starter_notes_save', arguments: edit, inputResponses: { confirm: { action: 'accept', content: { confirm: true } } }, requestState: again.json.result.requestState },
      caps,
    );
    expect(yes.json.result.structuredContent).toMatchObject({ status: 'done', saved: true });
  });

  it('a stale write is refused and nothing in the batch is saved', async () => {
    const d = fresh();
    const made = sc(await call(d, member, 'starter_notes_save', { notes: [{ title: 'A', body: '1' }, { title: 'B', body: '1' }] })).notes;
    const edit = { notes: [{ id: made[0].id, title: 'A', body: '2', expected_version: 1 }, { id: made[1].id, title: 'B', body: '2', expected_version: 9 }] };
    const token = sc(await call(d, member, 'starter_notes_save', edit)).confirm_token;
    const r = await call(d, member, 'starter_notes_save', { ...edit, confirm_token: token });
    expect(sc(r)).toMatchObject({ error: 'stale', id: made[1].id });
    expect(sc(await call(d, member, 'starter_note_read', { id: made[0].id })).body).toBe('1');
  });

  it('retries with the same idempotency key make the change once; a reused key with new args is refused', async () => {
    const d = fresh();
    const args = { notes: [{ title: 'Once', body: 'x' }], idempotency_key: 'key-12345' };
    const a = sc(await call(d, member, 'starter_notes_save', args));
    const b = sc(await call(d, member, 'starter_notes_save', args));
    expect(b.notes[0].id).toBe(a.notes[0].id);
    expect(sc(await call(d, member, 'starter_notes_list', {})).notes).toHaveLength(1);
    const c = await call(d, member, 'starter_notes_save', { ...args, notes: [{ title: 'Other', body: 'y' }] });
    expect(sc(c).error).toBe('idempotency_conflict');
  });

  it('guides are served as skills, per caller, and through the fallback tool', async () => {
    const d = fresh();
    const pub = await call(d, ANONYMOUS, 'starter_guide_read', { topic: 'starter-get-started' });
    expect(sc(pub).guide).not.toContain('starter-notes');
    const closed = await call(d, ANONYMOUS, 'starter_guide_read', { topic: 'starter-notes' });
    expect(sc(closed).error).toBe('login_required');
    const m = await call(d, member, 'starter_guide_read', { topic: 'starter-get-started' });
    expect(sc(m).guide).toContain('For notes, read starter-notes');
    const skill = await rpc(d, member, 'resources/read', { uri: 'skill://starter/starter-notes/SKILL.md' }, {});
    expect(skill.text).toContain('starter_notes_save');
    const pubSkill = await rpc(d, ANONYMOUS, 'resources/read', { uri: 'skill://starter/starter-notes/SKILL.md' }, {});
    expect(pubSkill.text).not.toContain('starter_notes_save');
  });

  it('the widget is a ui:// resource linked from its tool', async () => {
    const d = fresh();
    const list = await rpc(d, member, 'tools/list', {}, {});
    const read = list.json.result.tools.find((t: { name: string }) => t.name === 'starter_note_read');
    expect(read._meta.ui.resourceUri).toBe('ui://starter/note-card.html');
    const res = await rpc(d, member, 'resources/read', { uri: 'ui://starter/note-card.html' }, {});
    expect(res.json.result.contents[0].mimeType).toBe('text/html;profile=mcp-app');
  });

  it('feedback is stored, filed once, and later reports within 7 days comment instead', async () => {
    const d = fresh();
    const filed: string[] = [];
    d.tracker = { create: async () => (filed.push('new'), 'LIN-1'), comment: async () => void filed.push('comment') };
    const report = { kind: 'confusing', tool: 'starter_notes_save', what_happened: 'The description did not say edits ask first.' };
    expect(sc(await call(d, agent, 'starter_feedback_send', report)).filed).toBe('new');
    expect(sc(await call(d, agent, 'starter_feedback_send', report)).filed).toBe('comment');
    expect(filed).toEqual(['new', 'comment']);
    expect((d.feedback as MemoryFeedbackStore).rows).toHaveLength(2);
    d.tracker = { create: async () => { throw new Error('down'); }, comment: async () => { throw new Error('down'); } };
    expect(sc(await call(d, agent, 'starter_feedback_send', { ...report, tool: 'starter_note_read' }))).toMatchObject({ saved: true, filed: 'not_filed' });
  });
});

describe('http routes', () => {
  it('/mcp needs an agent key; /public is open', async () => {
    const keys = new MemoryKeyStore();
    const key = newApiKey(APP.prefix);
    await keys.add(key, { id: 'k1', label: 'Test agent', role: 'member' });
    const handle = mcpFetch(APP, fresh(), keys);
    const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} });
    const h = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': '2025-11-25' };
    expect((await handle(new Request('https://x.test/mcp', { method: 'POST', headers: h, body }))).status).toBe(401);
    expect((await handle(new Request('https://x.test/mcp', { method: 'POST', headers: { ...h, authorization: 'Bearer starter_ak_nothex' }, body }))).status).toBe(401);
    const ok = await handle(new Request('https://x.test/mcp', { method: 'POST', headers: { ...h, authorization: `Bearer ${key}` }, body }));
    expect(ok.status).toBe(200);
    expect(await ok.text()).toContain('starter_feedback_send');
    const pub = await handle(new Request('https://x.test/public', { method: 'POST', headers: h, body }));
    expect(await pub.text()).not.toContain('starter_feedback_send');
  });
});
