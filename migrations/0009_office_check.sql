-- Two-step approval for Daybook entries: an office cross-check (step 1) plus the existing approval (step 2).
-- office_checked_name keeps the name from an imported Daybook ("Cross approval" column) when there is no user for it.
ALTER TABLE transactions ADD COLUMN office_checked_by INTEGER;
ALTER TABLE transactions ADD COLUMN office_checked_at TEXT;
ALTER TABLE transactions ADD COLUMN office_checked_name TEXT;
CREATE INDEX IF NOT EXISTS idx_tx_office_check ON transactions (entity_id, office_checked_at, status);
