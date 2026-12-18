CREATE TABLE IF NOT EXISTS portrait_accounts (subject TEXT PRIMARY KEY, email TEXT NOT NULL, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS shipsite_sessions (id TEXT PRIMARY KEY, subject TEXT NOT NULL REFERENCES portrait_accounts(subject), expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS portrait_expiry ON shipsite_sessions(expires);
