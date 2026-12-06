-- The site's own D1 database: the contact form's messages, the site's event
-- route, and the per-account cloud transcription counter the paid lane reads.
-- Applied with: npx wrangler d1 migrations apply DB --env preview --remote
-- (and the same with --env production).

CREATE TABLE IF NOT EXISTS contact_messages (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  name TEXT,
  email TEXT NOT NULL,
  message TEXT NOT NULL,
  page TEXT,
  user_agent TEXT
);

CREATE INDEX IF NOT EXISTS contact_messages_created_at ON contact_messages (created_at DESC);

CREATE TABLE IF NOT EXISTS site_events (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  name TEXT NOT NULL,
  path TEXT,
  props TEXT
);

CREATE INDEX IF NOT EXISTS site_events_created_at ON site_events (created_at DESC);

CREATE TABLE IF NOT EXISTS usage_counters (
  account_id TEXT NOT NULL,
  period TEXT NOT NULL,
  cloud_transcribe_minutes REAL NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (account_id, period)
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  account_email TEXT,
  tier_id TEXT,
  amount_usd REAL,
  currency TEXT DEFAULT 'USD',
  event_id TEXT,
  status TEXT
);

CREATE INDEX IF NOT EXISTS orders_created_at ON orders (created_at DESC);
