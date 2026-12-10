import type { AuditStore, ConfirmStore, FeedbackStore, IdempotencyStore, KeyStore } from '../../core';
import { newNoteId, type Note, type NotesStore } from '../../app/notes-store';

/** D1 versions of the core stores. Tables in migrations/. */

export const d1Confirms = (db: D1Database): ConfirmStore => ({
  async put(r) {
    await db
      .prepare('INSERT INTO mcp_confirmations (id, actor, tool, args_digest, route, expires_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(r.id, r.actor, r.tool, r.argsDigest, r.route, r.expiresAt)
      .run();
  },
  async consume(id, m, now) {
    const row = await db
      .prepare(
        `UPDATE mcp_confirmations SET used_at = ?1 WHERE id = ?2 AND used_at IS NULL AND actor = ?3 AND tool = ?4
           AND args_digest = ?5 AND route = ?6 AND expires_at > ?1 RETURNING id`,
      )
      .bind(now, id, m.actor, m.tool, m.argsDigest, m.route)
      .first();
    return row !== null;
  },
});

export const d1Idempotency = (db: D1Database): IdempotencyStore => ({
  async get(actor, tool, key) {
    const r = await db.prepare('SELECT args_digest, result FROM mcp_idempotency WHERE actor = ?1 AND tool = ?2 AND key = ?3').bind(actor, tool, key).first<{ args_digest: string; result: string }>();
    return r ? { argsDigest: r.args_digest, result: JSON.parse(r.result) } : null;
  },
  async put(actor, tool, key, argsDigest, result, at) {
    await db
      .prepare('INSERT OR IGNORE INTO mcp_idempotency (actor, tool, key, args_digest, result, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(actor, tool, key, argsDigest, JSON.stringify(result), at)
      .run();
  },
});

export const d1Feedback = (db: D1Database): FeedbackStore => ({
  async save(r) {
    const id = 'fb_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16);
    await db
      .prepare('INSERT INTO mcp_feedback (id, actor, kind, tool, what_happened, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
      .bind(id, r.actor, r.kind, r.tool, r.whatHappened, r.at)
      .run();
    return { id };
  },
  async recentFiled(tool, kind, since) {
    const r = await db
      .prepare('SELECT tracker_id FROM mcp_feedback WHERE tracker_id IS NOT NULL AND tool IS ?1 AND kind = ?2 AND at >= ?3 ORDER BY at DESC LIMIT 1')
      .bind(tool, kind, since)
      .first<{ tracker_id: string }>();
    return r ? { trackerId: r.tracker_id } : null;
  },
  async markFiled(id, trackerId) {
    await db.prepare('UPDATE mcp_feedback SET tracker_id = ?1 WHERE id = ?2').bind(trackerId, id).run();
  },
});

export const d1Audit = (db: D1Database): AuditStore => ({
  async write(e) {
    await db
      .prepare('INSERT INTO mcp_audit (actor, tool, target, ok, code, ms, at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)')
      .bind(e.actor, e.tool, e.target, e.ok ? 1 : 0, e.code, e.ms, e.at)
      .run();
  },
});

export const d1Keys = (db: D1Database): KeyStore => ({
  async resolve(hash) {
    const r = await db.prepare('SELECT id, label, role FROM agent_keys WHERE key_hash = ?1 AND revoked_at IS NULL').bind(hash).first<{ id: string; label: string; role: string }>();
    return r && (r.role === 'member' || r.role === 'admin') ? { id: r.id, label: r.label, role: r.role } : null;
  },
});

type Row = { id: string; owner: string; title: string; body: string; version: number; updated_at: string };
const toNote = (r: Row): Note => ({ id: r.id, owner: r.owner, title: r.title, body: r.body, version: r.version, updatedAt: r.updated_at });

export const d1Notes = (db: D1Database): NotesStore => ({
  async list(owner, limit) {
    const { results } = await db.prepare('SELECT * FROM notes WHERE owner = ?1 ORDER BY updated_at DESC LIMIT ?2').bind(owner, limit).all<Row>();
    return results.map(toNote);
  },
  async get(owner, id) {
    const r = await db.prepare('SELECT * FROM notes WHERE owner = ?1 AND id = ?2').bind(owner, id).first<Row>();
    return r ? toNote(r) : null;
  },
  async saveAll(owner, changes, now) {
    for (const c of changes) {
      if (!c.id) continue;
      const cur = await this.get(owner, c.id);
      if (!cur) return { ok: false, reason: 'not_found', id: c.id };
      if (cur.version !== c.expectedVersion) return { ok: false, reason: 'stale', id: c.id };
    }
    const notes: Note[] = changes.map((c) => ({
      id: c.id ?? newNoteId(),
      owner,
      title: c.title,
      body: c.body,
      version: (c.expectedVersion ?? 0) + 1,
      updatedAt: now,
    }));
    // One batch is one transaction in D1. The version check in WHERE guards a race since the read above.
    const results = await db.batch(
      notes.map((n, i) =>
        changes[i]!.id
          ? db.prepare('UPDATE notes SET title = ?1, body = ?2, version = ?3, updated_at = ?4 WHERE id = ?5 AND owner = ?6 AND version = ?7').bind(n.title, n.body, n.version, n.updatedAt, n.id, owner, n.version - 1)
          : db.prepare('INSERT INTO notes (id, owner, title, body, version, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)').bind(n.id, owner, n.title, n.body, n.version, n.updatedAt),
      ),
    );
    const lost = results.findIndex((r) => r.meta.changes !== 1);
    if (lost >= 0) return { ok: false, reason: 'stale', id: notes[lost]!.id };
    return { ok: true, notes };
  },
});
