CREATE TABLE IF NOT EXISTS learning_state (
  key INTEGER PRIMARY KEY CHECK(key = 1), version INTEGER NOT NULL, model TEXT NOT NULL,
  round_id TEXT NOT NULL, expires_at INTEGER NOT NULL, last_count INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS contributions (
  round_id TEXT NOT NULL, grant_hash TEXT NOT NULL, update_json TEXT NOT NULL, PRIMARY KEY(round_id, grant_hash)
);
