-- Small key/value settings edited by the owner (e.g. the Android app's signing certificate fingerprint for assetlinks.json).
CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
