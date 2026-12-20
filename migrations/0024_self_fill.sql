-- Self-fill links: a private link per client / staff member to fill in their own details (/u/<token>).
-- Empty details are saved at once; changes to details already on file wait for the office (detail_updates).
ALTER TABLE clients ADD COLUMN fill_token TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_clients_fill_token ON clients (fill_token);
ALTER TABLE staff_members ADD COLUMN fill_token TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_staff_fill_token ON staff_members (fill_token);
CREATE TABLE IF NOT EXISTS detail_updates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_id INTEGER NOT NULL,
  branch_id INTEGER,
  subject_type TEXT NOT NULL,            -- clients | staff
  subject_id INTEGER NOT NULL,
  filled_json TEXT,                      -- empty details saved at once {key: value}
  changes_json TEXT,                     -- details already on file the person wants changed {key: {from, to}}
  status TEXT NOT NULL DEFAULT 'pending', -- pending (changes wait) | applied | dismissed
  ip TEXT,
  reviewed_by INTEGER, reviewed_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_detail_updates ON detail_updates (entity_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_detail_updates_subject ON detail_updates (subject_type, subject_id);
