-- Duty break: family looks after the patient for a while (e.g. 30 days). The running duty closes the day before the
-- break; a continuation duty (paused_from_id) waits ON HOLD and starts by itself on resume_date with a fresh cycle.
ALTER TABLE assignments ADD COLUMN paused_from_id INTEGER;
ALTER TABLE assignments ADD COLUMN resume_date TEXT;
ALTER TABLE assignments ADD COLUMN pause_staff_leave INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_duty_resume ON assignments (status, resume_date);
