CREATE TABLE IF NOT EXISTS drivers (id TEXT PRIMARY KEY, display_name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS shipments (
  ref TEXT PRIMARY KEY, warehouse_id TEXT NOT NULL, pin TEXT,
  address_line TEXT, city TEXT, driver_id TEXT REFERENCES drivers(id),
  ready INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'awaiting_address'
);
CREATE TABLE IF NOT EXISTS handoffs (
  shipment_ref TEXT PRIMARY KEY REFERENCES shipments(ref), token_hash TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS outbox (
  event_id TEXT PRIMARY KEY, shipment_ref TEXT NOT NULL REFERENCES shipments(ref),
  status TEXT NOT NULL, sent_at INTEGER
);
