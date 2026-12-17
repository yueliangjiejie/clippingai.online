ALTER TABLE shipsite_entitlements ADD COLUMN expires_at TEXT;
ALTER TABLE cloud_video_jobs ADD COLUMN upload_id TEXT;
CREATE TABLE cloud_engine_status (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  last_seen TEXT NOT NULL
);
