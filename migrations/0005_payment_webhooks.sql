-- Payment webhook events and paid entitlements.
-- shipsite_payment_events: every verified provider webhook, stored once
-- (idempotent by provider event id) before any effect is applied.
-- shipsite_entitlements: the paid plan granted to a customer, keyed by the
-- customer/account id the provider's event carries.
CREATE TABLE IF NOT EXISTS shipsite_payment_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload TEXT NOT NULL,
  occurred_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS shipsite_entitlements (
  customer_id TEXT PRIMARY KEY,
  tier TEXT NOT NULL,
  status TEXT NOT NULL,
  order_id TEXT,
  updated_at TEXT NOT NULL
);
