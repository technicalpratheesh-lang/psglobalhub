-- Re-runnable imports from the old systems (V1 ChatGPT site, DearCare Daybook).
-- legacy_ref holds the record's id in the old system, so importing the same file again updates/skips instead of duplicating.
ALTER TABLE assignments ADD COLUMN legacy_ref TEXT;
ALTER TABLE salaries ADD COLUMN legacy_ref TEXT;
ALTER TABLE transactions ADD COLUMN legacy_ref TEXT;
ALTER TABLE enquiries ADD COLUMN legacy_ref TEXT;
CREATE UNIQUE INDEX idx_assign_legacy ON assignments(legacy_ref) WHERE legacy_ref IS NOT NULL;
CREATE UNIQUE INDEX idx_sal_legacy ON salaries(legacy_ref) WHERE legacy_ref IS NOT NULL;
CREATE UNIQUE INDEX idx_tx_legacy ON transactions(legacy_ref) WHERE legacy_ref IS NOT NULL;
CREATE UNIQUE INDEX idx_enq_legacy ON enquiries(legacy_ref) WHERE legacy_ref IS NOT NULL;
-- Salary rows with status 'history' are read-only records from the old system: payroll, dues and reminders ignore them.
