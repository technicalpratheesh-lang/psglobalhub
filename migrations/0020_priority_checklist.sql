-- Engineer priority checklist (20/12/2026) + Tata migration workbook.
-- Applied automatically by GitHub Actions. Never edit after it is applied.

-- 1. Client billing and staff salary on separate dates: the client's 28-day billing cycle can start on a different
--    day from the staff member's salary cycle (e.g. the client started with an earlier nurse). NULL = same as start_date.
ALTER TABLE assignments ADD COLUMN bill_start_date TEXT;
-- 2. Duty status 'hold' (imported or disputed duties waiting for office verification: no attendance, no billing).
ALTER TABLE assignments ADD COLUMN hold_reason TEXT;

-- New Tata Home Nursing logo colours (orange)
UPDATE entities SET color = '#ef7d16' WHERE code = 'TATA';

-- 3. Bank / cash reconciliation: the actual balance from the bank statement or cash count against the book balance
CREATE TABLE account_reconciliations (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL, account_id INTEGER NOT NULL REFERENCES accounts(id),
  as_of TEXT NOT NULL, book_balance REAL NOT NULL, actual_balance REAL NOT NULL, difference REAL NOT NULL,
  evidence TEXT, note TEXT, user_id INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_recon ON account_reconciliations (account_id, as_of);

-- 10. Online agreements: client and staff agreements, sent as a personal link, accepted online; the accepted text is kept
CREATE TABLE agreements (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL, branch_id INTEGER,
  kind TEXT NOT NULL,                       -- client | staff
  client_id INTEGER, staff_member_id INTEGER, assignment_id INTEGER,
  token TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL, body TEXT NOT NULL,  -- personalised text at the time it was sent
  status TEXT NOT NULL DEFAULT 'sent',      -- sent | accepted | cancelled
  signed_name TEXT, signed_at TEXT, signed_ip TEXT, signed_ua TEXT,
  sent_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_agree_client ON agreements (client_id);
CREATE INDEX idx_agree_staff ON agreements (staff_member_id);

-- 11. Shareable staff biodata link (/bio/<token>)
ALTER TABLE staff_members ADD COLUMN bio_token TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_staff_bio ON staff_members (bio_token) WHERE bio_token IS NOT NULL;

-- Migration workbook: keep the source row id so re-importing changes nothing
CREATE INDEX IF NOT EXISTS idx_tx_legacy ON transactions (legacy_ref);
ALTER TABLE staff_members ADD COLUMN qualification TEXT;
