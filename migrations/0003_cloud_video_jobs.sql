-- The paid cloud video lane (站主决策 2026-12): the whole video goes to R2 by
-- presigned direct upload, a cloud engine renders real 9:16 MP4s with ffmpeg,
-- and the job ledger meters cloud minutes by the input video's duration.
-- Applied with: npx wrangler d1 migrations apply DB --env preview --remote
-- (and the same with --env production).

CREATE TABLE IF NOT EXISTS cloud_video_jobs (
  id TEXT PRIMARY KEY,
  -- awaiting_upload | queued | processing | done | failed
  status TEXT NOT NULL DEFAULT 'awaiting_upload',
  owner_email TEXT,
  tier_id TEXT,
  filename TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  duration_seconds REAL NOT NULL,
  language TEXT NOT NULL DEFAULT 'zh',
  source_key TEXT NOT NULL,
  output_key TEXT,
  output_size_bytes INTEGER,
  billed_minutes INTEGER,
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS cloud_video_jobs_status ON cloud_video_jobs (status, created_at);

-- One row per billed job: the minute meter of the cloud lane, computed
-- server-side as ceil(duration_seconds / 60) from the input video length.
CREATE TABLE IF NOT EXISTS cloud_minutes_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_id TEXT NOT NULL,
  owner_email TEXT,
  tier_id TEXT,
  minutes INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS cloud_minutes_ledger_created ON cloud_minutes_ledger (created_at DESC);
