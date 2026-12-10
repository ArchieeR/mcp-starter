/**
 * The example app's own data: notes. Replace this with your app's stores.
 * Interface first, so every adapter (D1, memory, Firestore) implements the same thing.
 */
export interface Note {
  id: string;
  owner: string;
  title: string;
  body: string;
  version: number;
  updatedAt: string;
}

export interface NoteChange {
  /** Omit to create a note. */
  id?: string;
  title: string;
  body: string;
  /** Required when editing: the version you read. A stale write is refused, never merged. */
  expectedVersion?: number;
}

export type SaveOutcome = { ok: true; notes: Note[] } | { ok: false; reason: 'stale' | 'not_found'; id: string };

export interface NotesStore {
  list(owner: string, limit: number): Promise<Note[]>;
  get(owner: string, id: string): Promise<Note | null>;
  /** All or nothing: if one change is stale or missing, nothing is saved. */
  saveAll(owner: string, changes: NoteChange[], now: string): Promise<SaveOutcome>;
}

export const newNoteId = () => 'n_' + crypto.randomUUID().replace(/-/g, '').slice(0, 16);

export class MemoryNotesStore implements NotesStore {
  readonly rows = new Map<string, Note>();
  async list(owner: string, limit: number) {
    return [...this.rows.values()].filter((n) => n.owner === owner).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, limit);
  }
  async get(owner: string, id: string) {
    const n = this.rows.get(id);
    return n && n.owner === owner ? n : null;
  }
  async saveAll(owner: string, changes: NoteChange[], now: string): Promise<SaveOutcome> {
    for (const c of changes) {
      if (!c.id) continue;
      const cur = await this.get(owner, c.id);
      if (!cur) return { ok: false, reason: 'not_found', id: c.id };
      if (cur.version !== c.expectedVersion) return { ok: false, reason: 'stale', id: c.id };
    }
    const notes = changes.map((c) => {
      const prev = c.id ? this.rows.get(c.id) : undefined;
      const n: Note = { id: c.id ?? newNoteId(), owner, title: c.title, body: c.body, version: (prev?.version ?? 0) + 1, updatedAt: now };
      this.rows.set(n.id, n);
      return n;
    });
    return { ok: true, notes };
  }
}
