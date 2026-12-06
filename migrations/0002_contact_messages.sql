-- The contact table the owner's Studio inbox reads: one row per message,
-- the message kept as a JSON payload.

CREATE TABLE IF NOT EXISTS shipsite_contact_messages (
  id TEXT PRIMARY KEY,
  path TEXT,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS shipsite_contact_messages_created_at
  ON shipsite_contact_messages (created_at DESC);
