-- 1. Client invoices on SERVICE days: a client cycle is 28 days of actual service; leave days (family took care)
--    extend it and the invoice is made the day after the 28th service day. 'calendar' = the old 28 calendar days.
ALTER TABLE assignments ADD COLUMN client_cycle_basis TEXT NOT NULL DEFAULT 'service';
-- 2. New Tata Home Nursing logo colours (blue + green)
UPDATE entities SET color = '#0a7fe0' WHERE code = 'TATA';
-- 3. Commission per service: the company's share (staff pay = client charge − commission) and an optional staff
--    incentive (% of the client amount, added to the salary).
CREATE TABLE IF NOT EXISTS service_commissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_id INTEGER NOT NULL,
  service_type TEXT NOT NULL,
  company_pct REAL NOT NULL DEFAULT 0,
  staff_incentive_pct REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (entity_id, service_type)
);
ALTER TABLE assignments ADD COLUMN incentive_pct REAL NOT NULL DEFAULT 0;
ALTER TABLE salaries ADD COLUMN incentive REAL NOT NULL DEFAULT 0;
