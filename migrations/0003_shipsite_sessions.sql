-- Platform session rows written by lib/shipsite-auth.mjs: token_hash is the
-- lowercase hex SHA-256 of the shipsite_session cookie token, user_sub is the
-- signed-in subject, user_email the address, expires_at an ISO timestamp.
-- Legacy rows (id/subject/expires, from migrations/0002_auth.sql) keep their
-- columns and stay valid; both shapes live in the same table.
ALTER TABLE shipsite_sessions ADD COLUMN token_hash TEXT;
ALTER TABLE shipsite_sessions ADD COLUMN user_sub TEXT;
ALTER TABLE shipsite_sessions ADD COLUMN user_email TEXT;
ALTER TABLE shipsite_sessions ADD COLUMN user_name TEXT;
ALTER TABLE shipsite_sessions ADD COLUMN user_picture TEXT;
ALTER TABLE shipsite_sessions ADD COLUMN expires_at TEXT;
CREATE INDEX IF NOT EXISTS shipsite_sessions_token ON shipsite_sessions(token_hash);
CREATE INDEX IF NOT EXISTS shipsite_sessions_sub ON shipsite_sessions(user_sub);
