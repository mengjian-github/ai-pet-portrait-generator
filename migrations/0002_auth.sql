CREATE TABLE auth_users (google_sub TEXT PRIMARY KEY NOT NULL, email TEXT NOT NULL, name TEXT);
CREATE TABLE auth_sessions (token_hash TEXT PRIMARY KEY NOT NULL, google_sub TEXT NOT NULL REFERENCES auth_users(google_sub) ON DELETE CASCADE, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL CHECK(expires_at>created_at AND expires_at<=created_at+604800));
CREATE INDEX idx_sessions_user ON auth_sessions(google_sub);
CREATE INDEX idx_sessions_expiry ON auth_sessions(expires_at);
CREATE TABLE auth_oauth_states (state_hash TEXT PRIMARY KEY NOT NULL, browser_hash TEXT NOT NULL, nonce_hash TEXT NOT NULL, pkce_verifier TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE INDEX idx_oauth_expiry ON auth_oauth_states(expires_at);
CREATE TABLE request_rate_limits (bucket_hash TEXT PRIMARY KEY NOT NULL, hits INTEGER NOT NULL DEFAULT 1, expires_at INTEGER NOT NULL);
CREATE INDEX idx_limits_expiry ON request_rate_limits(expires_at);
