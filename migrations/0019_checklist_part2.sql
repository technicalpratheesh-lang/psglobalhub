-- Developer checklist part 2 (20/12/2026): client statements, monthly feedback, recruitment pipeline,
-- performance & retention, message outbox. Applied automatically by GitHub Actions. Never edit after it is applied.

-- Client account statement link (/s/<token>)
ALTER TABLE clients ADD COLUMN statement_token TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_client_stmt ON clients (statement_token) WHERE statement_token IS NOT NULL;

-- Monthly feedback: five scores, suggestions, complaint follow-up
ALTER TABLE client_reviews ADD COLUMN care_score INTEGER;
ALTER TABLE client_reviews ADD COLUMN punctuality_score INTEGER;
ALTER TABLE client_reviews ADD COLUMN behaviour_score INTEGER;
ALTER TABLE client_reviews ADD COLUMN hygiene_score INTEGER;
ALTER TABLE client_reviews ADD COLUMN communication_score INTEGER;
ALTER TABLE client_reviews ADD COLUMN suggestions TEXT;
ALTER TABLE client_reviews ADD COLUMN source TEXT;              -- office | feedback_link
ALTER TABLE client_reviews ADD COLUMN resolution TEXT;
ALTER TABLE client_reviews ADD COLUMN resolved_by INTEGER;
ALTER TABLE client_reviews ADD COLUMN resolved_at TEXT;
CREATE INDEX IF NOT EXISTS idx_reviews_staff ON client_reviews (staff_member_id, reviewed_on);

CREATE TABLE feedback_requests (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL, branch_id INTEGER,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  assignment_id INTEGER NOT NULL REFERENCES assignments(id),
  staff_member_id INTEGER NOT NULL REFERENCES staff_members(id),
  period TEXT NOT NULL,                                  -- YYYY-MM
  token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending',                -- pending | answered | expired
  review_id INTEGER, answered_at TEXT, reminded_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (assignment_id, period)
);
CREATE INDEX idx_fb_status ON feedback_requests (entity_id, status, created_at);

-- Messages to send (WhatsApp / email from the office phone or computer) with sent / failed tracking
CREATE TABLE messages (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER, branch_id INTEGER,
  kind TEXT NOT NULL,                  -- payment_reminder | feedback | feedback_reminder | interview | joining | duty | salary | document
  to_name TEXT, to_phone TEXT, to_email TEXT,
  body TEXT NOT NULL, link TEXT,
  status TEXT NOT NULL DEFAULT 'pending',   -- pending | sent | failed | skipped
  channel TEXT, sent_at TEXT, sent_by INTEGER, error TEXT,
  ref_type TEXT, ref_id INTEGER,
  dedupe_key TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_msg_status ON messages (entity_id, status, created_at);

-- Recruitment pipeline on the staff record
ALTER TABLE staff_members ADD COLUMN recruit_stage TEXT;          -- applied | screening | interview | verification | hold | training | approved | rejected
ALTER TABLE staff_members ADD COLUMN source TEXT;                 -- whatsapp | facebook | instagram | website | referral | walk_in | other
ALTER TABLE staff_members ADD COLUMN referred_by_staff_id INTEGER;
ALTER TABLE staff_members ADD COLUMN screening_json TEXT;
ALTER TABLE staff_members ADD COLUMN interview_at TEXT;
ALTER TABLE staff_members ADD COLUMN interview_mode TEXT;         -- phone | video | office
ALTER TABLE staff_members ADD COLUMN interview_link TEXT;
ALTER TABLE staff_members ADD COLUMN interview_score INTEGER;
ALTER TABLE staff_members ADD COLUMN interview_remarks TEXT;
ALTER TABLE staff_members ADD COLUMN ref_name TEXT;
ALTER TABLE staff_members ADD COLUMN ref_phone TEXT;
ALTER TABLE staff_members ADD COLUMN ref_result TEXT;
ALTER TABLE staff_members ADD COLUMN verify_json TEXT;            -- {identity, qualification, experience, police, noc}: checked by / on
ALTER TABLE staff_members ADD COLUMN agreement_accepted_at TEXT;
ALTER TABLE staff_members ADD COLUMN agreement_ip TEXT;
ALTER TABLE staff_members ADD COLUMN joined_confirmed_at TEXT;
CREATE INDEX IF NOT EXISTS idx_staff_stage ON staff_members (entity_id, recruit_stage);

-- Skills / supervisor assessments (six-monthly)
CREATE TABLE staff_assessments (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL, branch_id INTEGER,
  staff_member_id INTEGER NOT NULL REFERENCES staff_members(id),
  kind TEXT NOT NULL DEFAULT 'skills',   -- skills | supervisor
  assessed_on TEXT NOT NULL, user_id INTEGER,
  scores_json TEXT, overall INTEGER, remarks TEXT, next_due TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_assess_staff ON staff_assessments (staff_member_id, assessed_on);

-- Referral incentives and performance bonuses
CREATE TABLE incentives (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL, branch_id INTEGER,
  staff_member_id INTEGER NOT NULL REFERENCES staff_members(id),
  kind TEXT NOT NULL,                     -- referral | performance_bonus
  referred_staff_id INTEGER, period TEXT,
  amount REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'tracking', -- tracking | eligible | approved | paid | rejected
  eligible_on TEXT, decided_by INTEGER, decided_at TEXT, transaction_id INTEGER, notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_incent ON incentives (entity_id, status);
CREATE UNIQUE INDEX idx_incent_ref ON incentives (kind, referred_staff_id) WHERE kind = 'referral';
