-- Orders, entitlements and provider notifications for this site's own checkout.
-- One row per checkout the Worker minted; the provider's session id is unique so a
-- retry of the same session can never become a second order.
CREATE TABLE IF NOT EXISTS portrait_orders (
  id TEXT PRIMARY KEY,
  project TEXT NOT NULL,
  mode TEXT NOT NULL,
  subject TEXT NOT NULL,
  tier TEXT NOT NULL,
  period TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  currency TEXT NOT NULL,
  intro INTEGER NOT NULL DEFAULT 0,
  offer TEXT,
  provider TEXT NOT NULL,
  provider_session TEXT UNIQUE,
  provider_subscription TEXT,
  provider_customer TEXT,
  provider_payment TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  paid_at TEXT,
  refunded_at TEXT
);
CREATE INDEX IF NOT EXISTS portrait_orders_subject ON portrait_orders(subject, created_at DESC);

-- What a paid order granted. order_id is the primary key: the same order grants once.
CREATE TABLE IF NOT EXISTS portrait_entitlements (
  order_id TEXT PRIMARY KEY REFERENCES portrait_orders(id),
  subject TEXT NOT NULL,
  tier TEXT NOT NULL,
  kind TEXT NOT NULL,
  credits INTEGER NOT NULL,
  credits_left INTEGER NOT NULL,
  granted_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS portrait_entitlements_subject ON portrait_entitlements(subject);

-- Every provider notification the Worker accepted, keyed by the provider's event id
-- and kind so a retried delivery is recorded once and grants nothing twice.
CREATE TABLE IF NOT EXISTS portrait_payment_events (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  order_id TEXT,
  amount_cents INTEGER,
  occurred_at TEXT NOT NULL
);
