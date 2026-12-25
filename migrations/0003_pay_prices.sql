-- Stripe price ids per approved tier, filled by the payment setup with the
-- platform's own catalog lookups. GET /api/pay/status reads readiness from it.
CREATE TABLE IF NOT EXISTS shipsite_checkout_prices (
  tier TEXT PRIMARY KEY,
  price_id TEXT NOT NULL,
  period TEXT,
  amount_usd REAL,
  livemode INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
