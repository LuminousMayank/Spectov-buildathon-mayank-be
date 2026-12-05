CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, price_paise INTEGER NOT NULL CHECK(price_paise > 0));
CREATE TABLE IF NOT EXISTS stock (
  warehouse_id TEXT NOT NULL, product_id TEXT NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL CHECK(quantity >= 0), PRIMARY KEY(warehouse_id, product_id)
);
CREATE TABLE IF NOT EXISTS orders (
  ref TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, fingerprint TEXT NOT NULL,
  warehouse_id TEXT NOT NULL, packing_ref TEXT NOT NULL UNIQUE, shipment_ref TEXT NOT NULL UNIQUE,
  intent_id TEXT NOT NULL UNIQUE, payment_ref TEXT UNIQUE,
  total_paise INTEGER NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'reserved' CHECK(state IN ('reserved','paid','expired','canceled')),
  shipment_synced INTEGER NOT NULL DEFAULT 0, ready INTEGER NOT NULL DEFAULT 0,
  ready_synced INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'reserved'
);
CREATE TABLE IF NOT EXISTS order_lines (
  order_ref TEXT NOT NULL REFERENCES orders(ref), product_id TEXT NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL, unit_price_paise INTEGER NOT NULL, PRIMARY KEY(order_ref, product_id)
);
CREATE TABLE IF NOT EXISTS receipts (event_id TEXT PRIMARY KEY, shipment_ref TEXT NOT NULL, status TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS revoked_order_credentials (
  order_ref TEXT NOT NULL REFERENCES orders(ref), purpose TEXT NOT NULL CHECK(purpose IN ('tracking','delivery')),
  PRIMARY KEY(order_ref, purpose)
);
