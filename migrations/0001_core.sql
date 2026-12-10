-- Core tables every server needs (D1 / SQLite).
CREATE TABLE IF NOT EXISTS mcp_confirmations (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  tool TEXT NOT NULL,
  args_digest TEXT NOT NULL,
  route TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  used_at INTEGER
);
CREATE TABLE IF NOT EXISTS mcp_idempotency (
  actor TEXT NOT NULL,
  tool TEXT NOT NULL,
  key TEXT NOT NULL,
  args_digest TEXT NOT NULL,
  result TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (actor, tool, key)
);
CREATE TABLE IF NOT EXISTS mcp_feedback (
  id TEXT PRIMARY KEY,
  actor TEXT NOT NULL,
  kind TEXT NOT NULL,
  tool TEXT,
  what_happened TEXT NOT NULL,
  at TEXT NOT NULL,
  tracker_id TEXT
);
CREATE INDEX IF NOT EXISTS mcp_feedback_dedupe ON mcp_feedback (tool, kind, at);
CREATE TABLE IF NOT EXISTS mcp_audit (
  actor TEXT NOT NULL,
  tool TEXT NOT NULL,
  target TEXT,
  ok INTEGER NOT NULL,
  code TEXT,
  ms INTEGER NOT NULL,
  at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS agent_keys (
  id TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  role TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
