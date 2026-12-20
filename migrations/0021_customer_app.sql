-- Customer / family login in the same app (role 'client'): sees only their own care, reports, activity and payments.
-- New DearCare logos (Dec 2026): teal brand colour.
ALTER TABLE clients ADD COLUMN user_id INTEGER REFERENCES users(id);
CREATE INDEX IF NOT EXISTS idx_clients_user ON clients (user_id);
UPDATE entities SET color = '#015962' WHERE code = 'DCS';
UPDATE entities SET color = '#5fae2e' WHERE code = 'DCA';
