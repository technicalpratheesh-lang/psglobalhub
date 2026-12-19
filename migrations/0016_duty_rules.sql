-- No duplicate duties: a second carer for the same client and shift must have a written position.
-- Applied automatically by GitHub Actions on push. Never edit after it has been applied.
ALTER TABLE assignments ADD COLUMN position TEXT;   -- e.g. "Second carer — night help"; allows two carers on one shift
CREATE INDEX IF NOT EXISTS idx_duty_client ON assignments (client_id, status);
