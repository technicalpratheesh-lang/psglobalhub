-- 1. One login, a different role in each business (main role stays on users.role / users.entity_id)
CREATE TABLE IF NOT EXISTS user_roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  entity_id INTEGER NOT NULL,
  role TEXT NOT NULL,
  branch_id INTEGER,                      -- NULL = every branch of that business
  active INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (user_id, entity_id)
);
-- 2. One staff profile, duties in more than one business
CREATE TABLE IF NOT EXISTS staff_entities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  staff_member_id INTEGER NOT NULL,
  entity_id INTEGER NOT NULL,
  branch_id INTEGER,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (staff_member_id, entity_id)
);
-- 3. Home check: admin / manager send a client to a field staff member, who visits and fills the assessment; then verified
CREATE TABLE IF NOT EXISTS home_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_id INTEGER NOT NULL,
  branch_id INTEGER,
  client_id INTEGER NOT NULL,
  assigned_user_id INTEGER NOT NULL,      -- the field staff login
  due_on TEXT,
  instructions TEXT,
  status TEXT NOT NULL DEFAULT 'assigned', -- assigned | submitted | verified | sent_back | cancelled
  assessment_id INTEGER,
  submitted_at TEXT,
  verified_by INTEGER, verified_at TEXT, verify_note TEXT,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_home_checks ON home_checks (entity_id, status);
CREATE INDEX IF NOT EXISTS idx_home_checks_user ON home_checks (assigned_user_id, status);
ALTER TABLE clients ADD COLUMN home_checked_at TEXT;
-- 4. Field staff verification (only verified field staff get clients to check)
ALTER TABLE users ADD COLUMN field_verified_at TEXT;
ALTER TABLE users ADD COLUMN field_verified_by INTEGER;
ALTER TABLE users ADD COLUMN field_verify_json TEXT;
-- 5. Service questions on the duty itself; payer / receiver name on payments
ALTER TABLE assignments ADD COLUMN care_json TEXT;
ALTER TABLE transactions ADD COLUMN counterparty_name TEXT;
