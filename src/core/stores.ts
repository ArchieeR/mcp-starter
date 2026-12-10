/**
 * Everything the core persists goes through these small interfaces, so the
 * same tools run on Workers (D1), Node (memory or any DB) or Firebase
 * (Firestore). Adapters implement them; the core never imports a runtime.
 */

export interface ConfirmRecord {
  id: string;
  actor: string;
  tool: string;
  argsDigest: string;
  route: 'elicitation' | 'token';
  expiresAt: number;
}

export interface ConfirmStore {
  put(rec: ConfirmRecord): Promise<void>;
  /**
   * Spend a pending yes atomically: true only if it exists, is unused, matches
   * every field and has not expired. Must be one atomic step (an UPDATE ...
   * WHERE used_at IS NULL, or a transaction), so a token can't be spent twice.
   */
  consume(id: string, match: Omit<ConfirmRecord, 'id' | 'expiresAt'>, now: number): Promise<boolean>;
}

export interface FeedbackReport {
  actor: string;
  kind: 'error' | 'wrong_answer' | 'slow' | 'confusing' | 'missing' | 'other';
  tool: string | null;
  whatHappened: string;
  at: string;
}

export interface FeedbackStore {
  save(r: FeedbackReport): Promise<{ id: string }>;
  /** Most recent report filed to the tracker for this tool and kind since `since`, for de-duplication. */
  recentFiled(tool: string | null, kind: FeedbackReport['kind'], since: string): Promise<{ trackerId: string } | null>;
  markFiled(id: string, trackerId: string): Promise<void>;
}

export interface AuditEntry {
  actor: string;
  tool: string;
  target: string | null;
  ok: boolean;
  code: string | null;
  ms: number;
  at: string;
}

export interface AuditStore {
  write(e: AuditEntry): Promise<void>;
}

/**
 * Safe retries: a write that takes an idempotency key stores its result once.
 * The same key with the same arguments returns the stored result; the same key
 * with different arguments is refused (idempotency_conflict).
 */
export interface IdempotencyStore {
  get(actor: string, tool: string, key: string): Promise<{ argsDigest: string; result: unknown } | null>;
  put(actor: string, tool: string, key: string, argsDigest: string, result: unknown, at: string): Promise<void>;
}

/** What every server needs. Apps add their own stores alongside. */
export interface CoreDeps {
  confirms: ConfirmStore;
  idempotency: IdempotencyStore;
  feedback: FeedbackStore;
  audit: AuditStore;
  /** Optional: files feedback in a tracker (Linear). Failing to file is never the agent's problem. */
  tracker?: FeedbackTracker;
}

export interface FeedbackTracker {
  create(r: FeedbackReport): Promise<string>;
  comment(trackerId: string, r: FeedbackReport): Promise<void>;
}

/* In-memory versions, for tests, the Node adapter and local dev. */

export class MemoryConfirmStore implements ConfirmStore {
  readonly rows = new Map<string, ConfirmRecord & { used: boolean }>();
  async put(rec: ConfirmRecord) {
    this.rows.set(rec.id, { ...rec, used: false });
  }
  async consume(id: string, m: Omit<ConfirmRecord, 'id' | 'expiresAt'>, now: number) {
    const r = this.rows.get(id);
    if (!r || r.used || r.expiresAt <= now) return false;
    if (r.actor !== m.actor || r.tool !== m.tool || r.argsDigest !== m.argsDigest || r.route !== m.route) return false;
    r.used = true;
    return true;
  }
}

export class MemoryFeedbackStore implements FeedbackStore {
  readonly rows: (FeedbackReport & { id: string; trackerId: string | null })[] = [];
  async save(r: FeedbackReport) {
    const id = `fb_${this.rows.length + 1}`;
    this.rows.push({ ...r, id, trackerId: null });
    return { id };
  }
  async recentFiled(tool: string | null, kind: FeedbackReport['kind'], since: string) {
    const hit = [...this.rows].reverse().find((r) => r.trackerId && r.tool === tool && r.kind === kind && r.at >= since);
    return hit?.trackerId ? { trackerId: hit.trackerId } : null;
  }
  async markFiled(id: string, trackerId: string) {
    const r = this.rows.find((x) => x.id === id);
    if (r) r.trackerId = trackerId;
  }
}

export class MemoryAuditStore implements AuditStore {
  readonly rows: AuditEntry[] = [];
  async write(e: AuditEntry) {
    this.rows.push(e);
  }
}

export class MemoryIdempotencyStore implements IdempotencyStore {
  readonly rows = new Map<string, { argsDigest: string; result: unknown }>();
  async get(actor: string, tool: string, key: string) {
    return this.rows.get(`${actor}|${tool}|${key}`) ?? null;
  }
  async put(actor: string, tool: string, key: string, argsDigest: string, result: unknown) {
    this.rows.set(`${actor}|${tool}|${key}`, { argsDigest, result });
  }
}

export function memoryCoreDeps(): CoreDeps {
  return { confirms: new MemoryConfirmStore(), idempotency: new MemoryIdempotencyStore(), feedback: new MemoryFeedbackStore(), audit: new MemoryAuditStore() };
}
