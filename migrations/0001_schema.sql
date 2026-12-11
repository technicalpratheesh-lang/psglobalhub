-- CareHub ERP schema for Cloudflare D1 (SQLite).
-- Dates are 'YYYY-MM-DD'; timestamps are UTC 'YYYY-MM-DD HH:MM:SS'; money is REAL rupees.
-- Never edit an applied migration: add a new numbered file instead.

-- ===================== Organisation =====================
CREATE TABLE entities (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,                 -- TATA, DCS, DCA (prefix for all numbers)
  name TEXT NOT NULL,
  legal_name TEXT,
  kind TEXT NOT NULL,                        -- home_nursing | services | academy
  gstin TEXT, phone TEXT, email TEXT, address TEXT,
  color TEXT NOT NULL DEFAULT '#0f766e',
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE branches (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  zone TEXT, district TEXT, state TEXT DEFAULT 'Kerala', address TEXT, phone TEXT,
  lat REAL, lng REAL,
  manager_id INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (entity_id, code)
);

CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE,
  phone TEXT UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL,                        -- see src/lib/config.ts ROLES
  entity_id INTEGER REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id), -- home branch
  is_active INTEGER NOT NULL DEFAULT 1,
  api_token_hash TEXT UNIQUE,
  last_lat REAL, last_lng REAL, last_accuracy INTEGER, last_battery INTEGER,
  last_seen_at TEXT, sharing_location INTEGER NOT NULL DEFAULT 0,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_users_role ON users(role);
CREATE INDEX idx_users_seen ON users(last_seen_at);

CREATE TABLE branch_user (
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (branch_id, user_id)
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,                       -- sha256 of the cookie token
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope_entity_id INTEGER, scope_branch_id INTEGER,  -- owner's entity/branch switcher
  ip TEXT, user_agent TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

CREATE TABLE login_attempts (
  key TEXT PRIMARY KEY, attempts INTEGER NOT NULL DEFAULT 0, locked_until TEXT
);

CREATE TABLE sequences (key TEXT PRIMARY KEY, value INTEGER NOT NULL DEFAULT 0);

CREATE TABLE audit_logs (
  id INTEGER PRIMARY KEY,
  user_id INTEGER, entity_id INTEGER,
  action TEXT NOT NULL, subject_type TEXT, subject_id INTEGER,
  before_json TEXT, after_json TEXT, ip TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_audit_subject ON audit_logs(subject_type, subject_id);
CREATE INDEX idx_audit_created ON audit_logs(created_at);

CREATE TABLE alerts (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER, branch_id INTEGER, user_id INTEGER,  -- user_id NULL = managers/owner
  level TEXT NOT NULL DEFAULT 'info',        -- info | warning | critical
  type TEXT NOT NULL, title TEXT NOT NULL, body TEXT, url TEXT,
  dedupe_key TEXT UNIQUE,
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_alerts_open ON alerts(read_at, created_at);

-- ===================== Care operations =====================
CREATE TABLE staff_members (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  user_id INTEGER REFERENCES users(id),
  staff_code TEXT NOT NULL UNIQUE, legacy_id TEXT,
  name TEXT NOT NULL, phone TEXT, alt_phone TEXT, gender TEXT, dob TEXT,
  designation TEXT NOT NULL DEFAULT 'Home Nurse',
  service_type TEXT, grade TEXT,
  employment TEXT NOT NULL DEFAULT 'temporary',   -- permanent | temporary | trainee | part_time
  languages TEXT, experience_years INTEGER, skills TEXT,
  address TEXT, home_area TEXT, district TEXT, state TEXT,
  daily_rate REAL, bank_details TEXT, photo_key TEXT, aadhaar_key TEXT,
  verification TEXT NOT NULL DEFAULT 'pending',  -- pending | verified | rejected
  status TEXT NOT NULL DEFAULT 'available',      -- available | on_duty | leave | inactive
  joined_on TEXT, student_id INTEGER, notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_staff_scope ON staff_members(entity_id, branch_id, status);
CREATE INDEX idx_staff_phone ON staff_members(phone);
CREATE INDEX idx_staff_legacy ON staff_members(legacy_id);

CREATE TABLE clients (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  client_code TEXT NOT NULL UNIQUE, legacy_id TEXT,
  name TEXT NOT NULL, phone TEXT, alt_phone TEXT, email TEXT,
  patient_name TEXT, patient_age INTEGER, patient_gender TEXT, condition TEXT,
  service_type TEXT, address TEXT, location TEXT, lat REAL, lng REAL, source TEXT,
  kind TEXT NOT NULL DEFAULT 'family',       -- family | institution
  status TEXT NOT NULL DEFAULT 'active',     -- active | prospect | paused | closed
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_clients_scope ON clients(entity_id, branch_id, status);
CREATE INDEX idx_clients_phone ON clients(phone);

CREATE TABLE enquiries (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  enquiry_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL, phone TEXT NOT NULL, location TEXT,
  interest TEXT NOT NULL DEFAULT 'care_service', -- care_service | staff_job | academy_course | other
  service_type TEXT, source TEXT, campaign TEXT,
  status TEXT NOT NULL DEFAULT 'new',        -- new | contacted | follow_up | converted | lost
  follow_up_on TEXT, assigned_to INTEGER REFERENCES users(id), client_id INTEGER REFERENCES clients(id),
  is_test INTEGER NOT NULL DEFAULT 0, notes TEXT, created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_enq_scope ON enquiries(entity_id, branch_id, status);
CREATE INDEX idx_enq_follow ON enquiries(follow_up_on);

CREATE TABLE assignments (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  duty_code TEXT NOT NULL UNIQUE,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  staff_member_id INTEGER NOT NULL REFERENCES staff_members(id),
  service_type TEXT,
  shift TEXT NOT NULL DEFAULT '24h',         -- 24h | day_12h | night_12h | hourly
  start_date TEXT NOT NULL, end_date TEXT,
  cycle_days INTEGER NOT NULL DEFAULT 28,
  client_rate REAL NOT NULL DEFAULT 0, staff_rate REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active',     -- active | completed | cancelled | replaced
  replaces_id INTEGER, scope TEXT, notes TEXT, created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_duty_scope ON assignments(entity_id, branch_id, status);
CREATE INDEX idx_duty_staff ON assignments(staff_member_id, status);

CREATE TABLE attendances (
  id INTEGER PRIMARY KEY,
  assignment_id INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  staff_member_id INTEGER NOT NULL REFERENCES staff_members(id),
  date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'present',    -- present | half_day | absent | leave | replacement
  check_in_at TEXT, check_in_lat REAL, check_in_lng REAL, check_in_distance INTEGER,
  check_out_at TEXT, check_out_lat REAL, check_out_lng REAL,
  geo_flag INTEGER NOT NULL DEFAULT 0, office_verified INTEGER NOT NULL DEFAULT 0,
  leave_reason TEXT, notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (assignment_id, date)
);
CREATE INDEX idx_att_staff_date ON attendances(staff_member_id, date);

CREATE TABLE invoices (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  invoice_no TEXT NOT NULL UNIQUE,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  assignment_id INTEGER REFERENCES assignments(id),
  period_start TEXT, period_end TEXT,
  days REAL NOT NULL DEFAULT 0, rate REAL NOT NULL DEFAULT 0,
  amount REAL NOT NULL, paid_amount REAL NOT NULL DEFAULT 0,
  due_on TEXT,
  status TEXT NOT NULL DEFAULT 'issued',     -- draft | issued | partly_paid | paid | cancelled
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_inv_scope ON invoices(entity_id, branch_id, status);

CREATE TABLE client_reviews (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  assignment_id INTEGER REFERENCES assignments(id),
  client_id INTEGER NOT NULL REFERENCES clients(id),
  staff_member_id INTEGER REFERENCES staff_members(id),
  review_type TEXT NOT NULL DEFAULT 'monthly', -- monthly | six_month | exit | complaint
  client_score INTEGER, office_score INTEGER, comments TEXT,
  status TEXT NOT NULL DEFAULT 'closed',     -- open | closed
  reviewed_on TEXT NOT NULL, created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE location_pings (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lat REAL NOT NULL, lng REAL NOT NULL, accuracy INTEGER, speed REAL, battery INTEGER,
  source TEXT NOT NULL DEFAULT 'web',
  recorded_at TEXT NOT NULL
);
CREATE INDEX idx_pings_user_time ON location_pings(user_id, recorded_at);

CREATE TABLE field_visits (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  client_id INTEGER REFERENCES clients(id),
  institution TEXT, work_type TEXT NOT NULL,
  started_at TEXT NOT NULL, start_lat REAL, start_lng REAL,
  ended_at TEXT, end_lat REAL, end_lng REAL,
  outcome TEXT, evidence_key TEXT, follow_up_on TEXT,
  claim_amount REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open',       -- open | submitted | approved | rejected
  approved_by INTEGER, approved_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_visits_user ON field_visits(user_id, status);

CREATE TABLE shifts (
  id INTEGER PRIMARY KEY,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  name TEXT NOT NULL, starts_at TEXT NOT NULL, ends_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE shift_handovers (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  shift_id INTEGER REFERENCES shifts(id),
  from_user_id INTEGER NOT NULL REFERENCES users(id),
  to_user_id INTEGER REFERENCES users(id),
  summary TEXT NOT NULL, pending_tasks TEXT, acknowledged_at TEXT, ack_note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE call_logs (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  direction TEXT NOT NULL,                   -- incoming | outgoing | missed
  phone TEXT NOT NULL, caller_name TEXT, purpose TEXT,
  enquiry_id INTEGER REFERENCES enquiries(id),
  duration_sec INTEGER, verified INTEGER NOT NULL DEFAULT 0,
  called_at TEXT NOT NULL, notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_calls_phone ON call_logs(phone);

CREATE TABLE visitors (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  name TEXT NOT NULL, phone TEXT, purpose TEXT, meeting_with TEXT,
  in_at TEXT NOT NULL, out_at TEXT, created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- ===================== Finance =====================
CREATE TABLE accounts (                       -- cash & bank books belong to an entity
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'bank',         -- cash | bank | upi | wallet
  account_no_last4 TEXT,
  opening_balance REAL NOT NULL DEFAULT 0, opening_date TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE transactions (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id), -- NULL = head-office entry
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  voucher_no TEXT NOT NULL UNIQUE,
  date TEXT NOT NULL,
  direction TEXT NOT NULL,                   -- in | out
  category TEXT NOT NULL,
  amount REAL NOT NULL,
  mode TEXT, reference TEXT, party_name TEXT, party_type TEXT, party_id INTEGER,
  batch_id INTEGER,                          -- academy batch (batch P&L)
  link_type TEXT, link_id INTEGER,           -- invoice | salary | fee_installment | advance | field_visit
  transfer_group TEXT,                       -- contra / inter-entity pair
  description TEXT, attachment_key TEXT,
  status TEXT NOT NULL DEFAULT 'draft',      -- draft | approved | rejected | void
  created_by INTEGER, approved_by INTEGER, approved_at TEXT, reject_reason TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_tx_scope ON transactions(entity_id, branch_id, date);
CREATE INDEX idx_tx_status ON transactions(status);
CREATE INDEX idx_tx_link ON transactions(link_type, link_id);
CREATE INDEX idx_tx_account ON transactions(account_id, status);
CREATE INDEX idx_tx_group ON transactions(transfer_group);

CREATE TABLE salaries (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  payee_type TEXT NOT NULL,                  -- staff | faculty
  payee_id INTEGER NOT NULL, payee_name TEXT NOT NULL,
  assignment_id INTEGER,
  period_start TEXT NOT NULL, period_end TEXT NOT NULL, due_on TEXT,
  units REAL NOT NULL DEFAULT 0, unit_label TEXT NOT NULL DEFAULT 'days',
  rate REAL NOT NULL DEFAULT 0, gross REAL NOT NULL DEFAULT 0,
  allowances REAL NOT NULL DEFAULT 0, advance_deduction REAL NOT NULL DEFAULT 0,
  other_deduction REAL NOT NULL DEFAULT 0, net REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft',      -- draft | approved | paid | cancelled
  transaction_id INTEGER, breakdown TEXT, approved_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_sal_payee ON salaries(payee_type, payee_id);
CREATE INDEX idx_sal_duty ON salaries(assignment_id, period_start);

CREATE TABLE advances (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  payee_type TEXT NOT NULL, payee_id INTEGER NOT NULL, payee_name TEXT NOT NULL,
  date TEXT NOT NULL, amount REAL NOT NULL, recovered REAL NOT NULL DEFAULT 0,
  kind TEXT NOT NULL DEFAULT 'advance',      -- advance | loan
  transaction_id INTEGER, notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_adv_payee ON advances(payee_type, payee_id);

CREATE TABLE daily_closings (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  date TEXT NOT NULL,
  ledger_balance REAL NOT NULL, actual_balance REAL NOT NULL, difference REAL NOT NULL,
  evidence_key TEXT, notes TEXT, closed_by INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (account_id, date)
);

-- ===================== DearCare Academy =====================
CREATE TABLE courses (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  code TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
  duration_days INTEGER NOT NULL DEFAULT 15,
  theory_hours INTEGER DEFAULT 0, practical_hours INTEGER DEFAULT 0, field_hours INTEGER DEFAULT 0,
  fee REAL NOT NULL DEFAULT 0,
  pass_mark INTEGER NOT NULL DEFAULT 50, min_attendance INTEGER NOT NULL DEFAULT 80,
  eligibility TEXT, syllabus TEXT, active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE faculties (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  user_id INTEGER REFERENCES users(id),
  faculty_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL, phone TEXT, email TEXT, qualification TEXT, specialisation TEXT,
  pay_type TEXT NOT NULL DEFAULT 'per_session', -- monthly | per_session | per_hour
  rate REAL NOT NULL DEFAULT 0, bank_details TEXT,
  status TEXT NOT NULL DEFAULT 'active', joined_on TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE batches (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  course_id INTEGER NOT NULL REFERENCES courses(id),
  lead_faculty_id INTEGER REFERENCES faculties(id),
  batch_code TEXT NOT NULL UNIQUE,
  start_date TEXT NOT NULL, end_date TEXT,
  capacity INTEGER NOT NULL DEFAULT 30,
  mode TEXT NOT NULL DEFAULT 'blended',
  status TEXT NOT NULL DEFAULT 'planned',    -- planned | running | completed | cancelled
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE students (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  user_id INTEGER REFERENCES users(id),
  enquiry_id INTEGER REFERENCES enquiries(id),
  student_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT, gender TEXT, dob TEXT,
  education TEXT, address TEXT, district TEXT, guardian_name TEXT, guardian_phone TEXT,
  photo_key TEXT,
  eligibility TEXT NOT NULL DEFAULT 'pending',  -- pending | eligible | not_eligible
  status TEXT NOT NULL DEFAULT 'registered',    -- registered | admitted | completed | placed | dropped
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_students_phone ON students(phone);

CREATE TABLE student_documents (
  id INTEGER PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  doc_type TEXT NOT NULL, file_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',    -- pending | verified | rejected
  remarks TEXT, uploaded_by INTEGER, verified_by INTEGER, verified_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE admissions (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  student_id INTEGER NOT NULL REFERENCES students(id),
  batch_id INTEGER NOT NULL REFERENCES batches(id),
  admission_no TEXT NOT NULL UNIQUE,
  admitted_on TEXT NOT NULL,
  fee_total REAL NOT NULL, discount REAL NOT NULL DEFAULT 0, fee_paid REAL NOT NULL DEFAULT 0,
  payment_plan TEXT NOT NULL DEFAULT 'full', -- full | installments | salary_deduction
  status TEXT NOT NULL DEFAULT 'active',     -- active | completed | failed | dropped
  final_score REAL, notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (student_id, batch_id)
);

CREATE TABLE fee_installments (
  id INTEGER PRIMARY KEY,
  admission_id INTEGER NOT NULL REFERENCES admissions(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL, due_on TEXT NOT NULL,
  amount REAL NOT NULL, paid REAL NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'direct',     -- direct | salary_deduction
  status TEXT NOT NULL DEFAULT 'due',        -- due | partly_paid | paid | waived
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_fee_due ON fee_installments(status, due_on);

CREATE TABLE faculty_sessions (
  id INTEGER PRIMARY KEY,
  faculty_id INTEGER NOT NULL REFERENCES faculties(id),
  batch_id INTEGER NOT NULL REFERENCES batches(id),
  date TEXT NOT NULL,
  session_type TEXT NOT NULL DEFAULT 'theory', -- theory | practical | field
  hours REAL NOT NULL DEFAULT 1, topic TEXT, salary_id INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_fsess ON faculty_sessions(faculty_id, date);

CREATE TABLE class_attendances (
  id INTEGER PRIMARY KEY,
  batch_id INTEGER NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
  admission_id INTEGER NOT NULL REFERENCES admissions(id) ON DELETE CASCADE,
  date TEXT NOT NULL,
  session_type TEXT NOT NULL DEFAULT 'theory',
  status TEXT NOT NULL DEFAULT 'present',    -- present | absent | late | excused
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (admission_id, date, session_type)
);

CREATE TABLE assessments (
  id INTEGER PRIMARY KEY,
  admission_id INTEGER NOT NULL REFERENCES admissions(id) ON DELETE CASCADE,
  kind TEXT NOT NULL, title TEXT NOT NULL,
  max_marks REAL NOT NULL DEFAULT 100, marks REAL,
  assessed_on TEXT NOT NULL, faculty_id INTEGER, remarks TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE certificates (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  admission_id INTEGER NOT NULL REFERENCES admissions(id),
  student_id INTEGER NOT NULL REFERENCES students(id),
  certificate_no TEXT NOT NULL UNIQUE,
  verify_code TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL, issued_on TEXT, grade TEXT, file_key TEXT,
  status TEXT NOT NULL DEFAULT 'draft',      -- draft | issued | revoked
  revoke_reason TEXT, issued_by INTEGER, verify_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE placements (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  student_id INTEGER NOT NULL REFERENCES students(id),
  admission_id INTEGER REFERENCES admissions(id),
  placed_entity_id INTEGER REFERENCES entities(id),
  staff_member_id INTEGER REFERENCES staff_members(id),
  employer TEXT, position TEXT, placed_on TEXT NOT NULL, salary REAL,
  fee_deduction_per_month REAL NOT NULL DEFAULT 0, deduction_months INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'active', notes TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
