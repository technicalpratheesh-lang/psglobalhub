-- Care requirement answers per service (housemaid: whole family or one member; baby care: how many children,
-- expecting, mother care…) and one-time sign-in links for staff logins created from the share link.
ALTER TABLE clients ADD COLUMN care_json TEXT;
ALTER TABLE users ADD COLUMN must_change_pw INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS login_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  token TEXT NOT NULL UNIQUE,            -- one-time, expires; used_at set on first sign-in
  expires_at TEXT NOT NULL,
  used_at TEXT, used_ip TEXT,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_login_links_user ON login_links (user_id, used_at);
