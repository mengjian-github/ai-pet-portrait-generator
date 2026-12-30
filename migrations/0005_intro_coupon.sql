-- Cached Stripe coupon id for the studio first-month intro offer ($2 first
-- month), keyed per tier and Stripe mode so preview (test) and production
-- (live) never share one.
CREATE TABLE IF NOT EXISTS shipsite_intro_coupons (
  tier TEXT NOT NULL,
  livemode INTEGER NOT NULL,
  coupon_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (tier, livemode)
);
