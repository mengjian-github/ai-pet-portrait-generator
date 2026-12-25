-- Seed the checkout price rows (test-mode Stripe price ids; production seeds
-- its own live price ids when the live catalog exists).
INSERT OR IGNORE INTO shipsite_checkout_prices (tier, price_id, period, amount_usd, livemode, created_at) VALUES
 ('studio','price_1Uq5WsGILeKe9UoajcC7JuR5','month',6.99,0,datetime('now')),
 ('studio-annual','price_1Uq5WwGILeKe9Uoat4m9WkSI','year',69.00,0,datetime('now')),
 ('pack-10','price_1Uq5X0GILeKe9Uoa26e6qhs6','once',6.49,0,datetime('now')),
 ('pack-25','price_1Uq5X5GILeKe9Uoa10sZeElF','once',14.99,0,datetime('now')),
 ('pack-60','price_1Uq5XAGILeKe9UoavJfcPPmT','once',33.99,0,datetime('now'));
