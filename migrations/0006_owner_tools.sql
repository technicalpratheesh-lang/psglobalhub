-- Owner tools: auto-renewing care plans, nurse matching, staff document expiry, fee reminders, GST settings.
-- Applied automatically by GitHub Actions on push. Never edit after it has been applied.

-- ---------- Care plans (a duty is the plan) ----------
-- auto_renew = 1: the plan repeats every cycle until an admin stops it. A fixed end date is pushed forward one
-- cycle at a time. auto_renew = 0: the duty closes on its end date.
ALTER TABLE assignments ADD COLUMN plan_name TEXT;
ALTER TABLE assignments ADD COLUMN auto_renew INTEGER NOT NULL DEFAULT 1;
ALTER TABLE assignments ADD COLUMN billing_mode TEXT NOT NULL DEFAULT 'per_day';  -- per_day | fixed
ALTER TABLE assignments ADD COLUMN plan_amount REAL;                              -- fixed amount per cycle
ALTER TABLE assignments ADD COLUMN renewed_cycles INTEGER NOT NULL DEFAULT 0;     -- cycles already billed by the daily job
ALTER TABLE assignments ADD COLUMN stop_reason TEXT;
ALTER TABLE assignments ADD COLUMN stopped_by INTEGER;
ALTER TABLE assignments ADD COLUMN stopped_at TEXT;

-- Cycles that finished before this update are treated as already handled, so the daily job never creates a flood of
-- back-dated invoices for duties that were running before the update.
UPDATE assignments SET renewed_cycles = MAX(0, CAST((julianday(date('now', '+330 minutes')) - julianday(start_date)) / cycle_days AS INTEGER));

-- ---------- Nurse matching ----------
ALTER TABLE staff_members ADD COLUMN home_lat REAL;
ALTER TABLE staff_members ADD COLUMN home_lng REAL;
ALTER TABLE clients ADD COLUMN pref_gender TEXT;      -- female | male (nurse gender the family prefers)
ALTER TABLE clients ADD COLUMN pref_language TEXT;

-- ---------- Staff documents with expiry ----------
CREATE TABLE staff_documents (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  staff_member_id INTEGER NOT NULL REFERENCES staff_members(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL,                    -- see STAFF_DOC_TYPES in src/lib/config.ts
  reference TEXT,                            -- certificate / report number (never an Aadhaar number)
  issued_on TEXT, expires_on TEXT,
  file_key TEXT,
  status TEXT NOT NULL DEFAULT 'valid',      -- valid | rejected
  notes TEXT, created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_sdoc_staff ON staff_documents(staff_member_id, doc_type);
CREATE INDEX idx_sdoc_expiry ON staff_documents(expires_on);

-- ---------- Academy fee reminders ----------
ALTER TABLE fee_installments ADD COLUMN last_reminded_at TEXT;

-- ---------- GST settings for the Tally / GST export ----------
ALTER TABLE entities ADD COLUMN gst_rate REAL NOT NULL DEFAULT 0;   -- 0 = exempt / nil rated
ALTER TABLE entities ADD COLUMN sac_code TEXT;
