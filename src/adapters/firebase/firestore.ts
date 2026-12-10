import type { AuditStore, ConfirmStore, FeedbackStore, IdempotencyStore, KeyStore } from '../../core';
import { newNoteId, type Note, type NotesStore } from '../../app/notes-store';
import type { AppDeps } from '../../app/deps';

/**
 * Firestore versions of the stores, typed against a minimal slice of
 * firebase-admin so the template builds without it installed. Pass
 * getFirestore() from firebase-admin/firestore.
 */
interface Snap {
  exists: boolean;
  id: string;
  data(): any;
}
interface DocRef {
  id: string;
  get(): Promise<Snap>;
  set(v: unknown): Promise<unknown>;
  create(v: unknown): Promise<unknown>;
  update(v: unknown): Promise<unknown>;
}
interface Query {
  where(f: string, op: string, v: unknown): Query;
  orderBy(f: string, dir?: 'asc' | 'desc'): Query;
  limit(n: number): Query;
  get(): Promise<{ docs: Snap[] }>;
}
interface Coll extends Query {
  doc(id?: string): DocRef;
  add(v: unknown): Promise<{ id: string }>;
}
interface Tx {
  get(ref: DocRef): Promise<Snap>;
  set(ref: DocRef, v: unknown): Tx;
  update(ref: DocRef, v: unknown): Tx;
}
export interface FirestoreLike {
  collection(name: string): Coll;
  runTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
}

export const firestoreConfirms = (db: FirestoreLike): ConfirmStore => ({
  async put(r) {
    await db.collection('mcp_confirmations').doc(r.id).create({ ...r, used: false });
  },
  async consume(id, m, now) {
    const ref = db.collection('mcp_confirmations').doc(id);
    return db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      const d = s.exists ? s.data() : null;
      if (!d || d.used || d.expiresAt <= now || d.actor !== m.actor || d.tool !== m.tool || d.argsDigest !== m.argsDigest || d.route !== m.route) return false;
      tx.update(ref, { used: true, usedAt: now });
      return true;
    });
  },
});

const idemId = (actor: string, tool: string, key: string) => encodeURIComponent(`${actor}|${tool}|${key}`);

export const firestoreIdempotency = (db: FirestoreLike): IdempotencyStore => ({
  async get(actor, tool, key) {
    const s = await db.collection('mcp_idempotency').doc(idemId(actor, tool, key)).get();
    return s.exists ? { argsDigest: s.data().argsDigest, result: s.data().result } : null;
  },
  async put(actor, tool, key, argsDigest, result, at) {
    await db.collection('mcp_idempotency').doc(idemId(actor, tool, key)).set({ argsDigest, result: JSON.parse(JSON.stringify(result)), at });
  },
});

export const firestoreFeedback = (db: FirestoreLike): FeedbackStore => ({
  async save(r) {
    const ref = await db.collection('mcp_feedback').add({ ...r, trackerId: null });
    return { id: ref.id };
  },
  async recentFiled(tool, kind, since) {
    const q = await db.collection('mcp_feedback').where('tool', '==', tool).where('kind', '==', kind).where('at', '>=', since).orderBy('at', 'desc').limit(20).get();
    const hit = q.docs.find((d) => d.data().trackerId);
    return hit ? { trackerId: hit.data().trackerId } : null;
  },
  async markFiled(id, trackerId) {
    await db.collection('mcp_feedback').doc(id).update({ trackerId });
  },
});

export const firestoreAudit = (db: FirestoreLike): AuditStore => ({
  async write(e) {
    await db.collection('mcp_audit').add(e);
  },
});

export const firestoreKeys = (db: FirestoreLike): KeyStore => ({
  async resolve(hash) {
    const q = await db.collection('agent_keys').where('keyHash', '==', hash).limit(1).get();
    const d = q.docs[0]?.data();
    return d && !d.revokedAt && (d.role === 'member' || d.role === 'admin') ? { id: q.docs[0]!.id, label: d.label, role: d.role } : null;
  },
});

export const firestoreNotes = (db: FirestoreLike): NotesStore => ({
  async list(owner, limit) {
    const q = await db.collection('notes').where('owner', '==', owner).orderBy('updatedAt', 'desc').limit(limit).get();
    return q.docs.map((d) => ({ ...d.data(), id: d.id }) as Note);
  },
  async get(owner, id) {
    const s = await db.collection('notes').doc(id).get();
    return s.exists && s.data().owner === owner ? ({ ...s.data(), id: s.id } as Note) : null;
  },
  async saveAll(owner, changes, now) {
    return db.runTransaction(async (tx) => {
      const refs = changes.map((c) => db.collection('notes').doc(c.id ?? newNoteId()));
      const snaps = await Promise.all(refs.map((r, i) => (changes[i]!.id ? tx.get(r) : Promise.resolve(null))));
      for (let i = 0; i < changes.length; i++) {
        const c = changes[i]!;
        const s = snaps[i];
        if (!c.id || !s) continue;
        if (!s.exists || s.data().owner !== owner) return { ok: false as const, reason: 'not_found' as const, id: c.id };
        if (s.data().version !== c.expectedVersion) return { ok: false as const, reason: 'stale' as const, id: c.id };
      }
      const notes: Note[] = changes.map((c, i) => ({ id: refs[i]!.id, owner, title: c.title, body: c.body, version: (c.expectedVersion ?? 0) + 1, updatedAt: now }));
      notes.forEach((n, i) => {
        const { id: _id, ...rest } = n;
        tx.set(refs[i]!, rest);
      });
      return { ok: true as const, notes };
    });
  },
});

export function firestoreDeps(db: FirestoreLike): AppDeps {
  return {
    confirms: firestoreConfirms(db),
    idempotency: firestoreIdempotency(db),
    feedback: firestoreFeedback(db),
    audit: firestoreAudit(db),
    notes: firestoreNotes(db),
  };
}
