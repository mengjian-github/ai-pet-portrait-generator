CREATE TABLE IF NOT EXISTS shipsite_contact_messages (id TEXT PRIMARY KEY, path TEXT NOT NULL, payload TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS contact_created ON shipsite_contact_messages(created_at DESC);
CREATE TABLE IF NOT EXISTS shipsite_events (id TEXT PRIMARY KEY, name TEXT NOT NULL, path TEXT NOT NULL, props TEXT NOT NULL, occurred_at TEXT NOT NULL, sid TEXT);
CREATE INDEX IF NOT EXISTS events_time ON shipsite_events(occurred_at DESC);
