-- Indexes for the queries that run on most pages. On D1's free plan every row a query scans counts toward the
-- 5-million-rows-a-day limit; without these, counters and lists scanned the whole Day book on every page.
CREATE INDEX IF NOT EXISTS idx_tx_ent_status_date ON transactions (entity_id, status, date);
CREATE INDEX IF NOT EXISTS idx_tx_ent_date_id ON transactions (entity_id, date DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_tx_acct_status_date ON transactions (account_id, status, date);
CREATE INDEX IF NOT EXISTS idx_tx_branch_status_date ON transactions (branch_id, status, date);
CREATE INDEX IF NOT EXISTS idx_sal_ent_status ON salaries (entity_id, status);
CREATE INDEX IF NOT EXISTS idx_visits_ent_status ON field_visits (entity_id, status);
CREATE INDEX IF NOT EXISTS idx_certs_ent_status ON certificates (entity_id, status);
CREATE INDEX IF NOT EXISTS idx_enq_ent_created ON enquiries (entity_id, created_at);
CREATE INDEX IF NOT EXISTS idx_att_date_status ON attendances (date, status);
CREATE INDEX IF NOT EXISTS idx_att_duty_date ON attendances (assignment_id, date);
CREATE INDEX IF NOT EXISTS idx_alerts_ent_read ON alerts (entity_id, read_at, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_subject_created ON audit_logs (subject_type, created_at);
CREATE INDEX IF NOT EXISTS idx_adm_ent_status ON admissions (entity_id, status);
CREATE INDEX IF NOT EXISTS idx_clients_ent_status ON clients (entity_id, status);
CREATE INDEX IF NOT EXISTS idx_staff_ent_status ON staff_members (entity_id, status);
-- lists ordered newest first
CREATE INDEX IF NOT EXISTS idx_clients_ent_id ON clients (entity_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_staff_ent_id ON staff_members (entity_id, id DESC);
CREATE INDEX IF NOT EXISTS idx_duty_ent_id ON assignments (entity_id, id DESC);
