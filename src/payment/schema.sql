CREATE TABLE IF NOT EXISTS payments (
  intent_id TEXT PRIMARY KEY, payment_ref TEXT NOT NULL UNIQUE, amount INTEGER NOT NULL,
  currency TEXT NOT NULL CHECK(currency = 'INR'), expires_at INTEGER NOT NULL,
  state TEXT NOT NULL CHECK(state IN ('pending','verified','rejected')), receipt TEXT NOT NULL, created_at INTEGER NOT NULL
);
