-- Unexpected errors (500s), so the owner can see what failed on which page (Organisation → Errors).
CREATE TABLE IF NOT EXISTS error_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  path TEXT, method TEXT, message TEXT, stack TEXT, user_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_error_logs_created ON error_logs (created_at);
