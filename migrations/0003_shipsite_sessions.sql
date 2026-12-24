-- Platform session rows written by lib/shipsite-auth.mjs: token_hash is the
-- lowercase hex SHA-256 of the shipsite_session cookie token, user_sub is the
-- signed-in subject, user_email the address, expires_at an ISO timestamp.
-- Same shape the module itself ensures at runtime (CREATE TABLE IF NOT
-- EXISTS), so this migration also works where the table did not exist yet.
-- Legacy rows (id/subject/expires, from the pre-platform account flow) keep
-- their columns and stay valid; both shapes live in the same table.
CREATE TABLE IF NOT EXISTS shipsite_sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL,
  user_sub TEXT NOT NULL,
  user_email TEXT,
  expires_at TEXT NOT NULL,
  subject TEXT,
  expires INTEGER
);
CREATE INDEX IF NOT EXISTS shipsite_sessions_token ON shipsite_sessions(token_hash);
CREATE INDEX IF NOT EXISTS shipsite_sessions_sub ON shipsite_sessions(user_sub);
