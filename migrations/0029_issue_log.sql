-- Errors and warnings met while entering data, plus data problems found by checking the records.
CREATE TABLE issue_log (
  id INTEGER PRIMARY KEY,
  dedup TEXT NOT NULL UNIQUE,                  -- the same problem is one row, counted
  kind TEXT NOT NULL,                          -- error | warning
  source TEXT NOT NULL,                        -- entry | check | crash
  message TEXT NOT NULL,
  detail TEXT,                                 -- staff / record details for data checks
  path TEXT,                                   -- page where it happened, or where to fix it
  user_id INTEGER,                             -- who was entering
  hits INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'open',         -- open (shown as Live) | fixed
  first_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fixed_at TEXT,
  fixed_by INTEGER,                            -- NULL = fixed automatically
  note TEXT
);
CREATE INDEX idx_issue_status ON issue_log(status, last_at);

-- A removed (test) login is hidden from the user list but its name stays on old records.
ALTER TABLE users ADD COLUMN removed_at TEXT;
