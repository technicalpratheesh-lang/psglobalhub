-- Staff app: nurse self sign-up, open duties, daily work entries for internal staff, patients and care reports.
-- Applied automatically by GitHub Actions on push. Never edit after it has been applied.

-- ---------- Staff records ----------
-- approval: pending (signed up, waiting for the office) | approved | rejected
ALTER TABLE staff_members ADD COLUMN approval TEXT NOT NULL DEFAULT 'approved';
-- staff_type: nurse (works duties at client homes) | internal (DearCare office / field staff who log a daily work entry)
ALTER TABLE staff_members ADD COLUMN staff_type TEXT NOT NULL DEFAULT 'nurse';
ALTER TABLE staff_members ADD COLUMN monthly_salary REAL;   -- internal staff: pro-rated over the days of the month
ALTER TABLE staff_members ADD COLUMN signup_at TEXT;        -- set when the person registered themselves
ALTER TABLE staff_members ADD COLUMN approved_by INTEGER;
ALTER TABLE staff_members ADD COLUMN approved_at TEXT;
CREATE INDEX IF NOT EXISTS idx_staff_approval ON staff_members (entity_id, approval);

-- ---------- Patients (a client can have more than one patient; codes are the client code + -P1, -P2 …) ----------
CREATE TABLE patients (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  client_id INTEGER NOT NULL REFERENCES clients(id),
  patient_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL, age INTEGER, gender TEXT,
  family_contact TEXT, location TEXT, main_concern TEXT,
  family_report TEXT,          -- history, surgeries, medicines, allergies as told by the family
  reported_by TEXT, reported_on TEXT,
  status TEXT NOT NULL DEFAULT 'active',     -- active | closed
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_patients_client ON patients (client_id);
CREATE INDEX idx_patients_ent ON patients (entity_id, id DESC);
INSERT INTO patients (entity_id, branch_id, client_id, patient_code, name, age, gender, family_contact, location, main_concern)
  SELECT entity_id, branch_id, id, client_code || '-P1', patient_name, patient_age, patient_gender, phone, location, condition
  FROM clients WHERE patient_name IS NOT NULL AND trim(patient_name) != '';

-- ---------- Nurse assessment form ----------
CREATE TABLE care_assessments (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  ref_no TEXT NOT NULL UNIQUE,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  patient_id INTEGER REFERENCES patients(id),
  assignment_id INTEGER REFERENCES assignments(id),
  staff_member_id INTEGER REFERENCES staff_members(id),   -- staff assigned to the patient
  duty_from TEXT, duty_to TEXT,
  user_id INTEGER NOT NULL REFERENCES users(id),           -- who filled it
  assessor_name TEXT, assessor_role TEXT,
  visit_date TEXT, review_date TEXT,
  data_json TEXT NOT NULL,                                 -- every answer on the form
  lat REAL, lng REAL, accuracy INTEGER, distance_m INTEGER, geo_flag INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'submitted',                -- submitted | reviewed
  reviewed_by INTEGER, reviewed_at TEXT, review_note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_assess_patient ON care_assessments (patient_id, created_at);
CREATE INDEX idx_assess_client ON care_assessments (client_id, created_at);
CREATE INDEX idx_assess_status ON care_assessments (entity_id, status, created_at);

-- ---------- Patient care card: supervisor / nurse / doctor visits ----------
CREATE TABLE patient_visits (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  ref_no TEXT NOT NULL UNIQUE,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  patient_id INTEGER NOT NULL REFERENCES patients(id),
  visit_type TEXT NOT NULL,                                -- supervisor | nurse | doctor
  visit_at TEXT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  staff_member_id INTEGER REFERENCES staff_members(id),
  complaint TEXT, bp TEXT, sugar TEXT, pulse TEXT, spo2 TEXT, temperature TEXT, measured_at TEXT,
  next_visit TEXT, assigned_to TEXT,
  data_json TEXT NOT NULL,                                 -- every answer on the form
  lat REAL, lng REAL, accuracy INTEGER, distance_m INTEGER, geo_flag INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'submitted',                -- submitted | reviewed
  reviewed_by INTEGER, reviewed_at TEXT, review_note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_pvisit_patient ON patient_visits (patient_id, visit_at);
CREATE INDEX idx_pvisit_status ON patient_visits (entity_id, status, created_at);
CREATE INDEX idx_pvisit_next ON patient_visits (entity_id, next_visit);

-- ---------- Open duties: posted by the office, nurses apply, a manager picks one ----------
CREATE TABLE open_duties (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  ref_no TEXT NOT NULL UNIQUE,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  patient_id INTEGER REFERENCES patients(id),
  service_type TEXT, shift TEXT NOT NULL DEFAULT '24h',
  start_date TEXT NOT NULL, end_date TEXT, cycle_days INTEGER NOT NULL DEFAULT 28,
  client_rate REAL NOT NULL DEFAULT 0, staff_rate REAL NOT NULL DEFAULT 0,
  pref_gender TEXT, requirements TEXT, notes TEXT,
  status TEXT NOT NULL DEFAULT 'open',                     -- open | filled | cancelled
  assignment_id INTEGER REFERENCES assignments(id),
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_open_duties ON open_duties (entity_id, status, start_date);

CREATE TABLE duty_applications (
  id INTEGER PRIMARY KEY,
  open_duty_id INTEGER NOT NULL REFERENCES open_duties(id) ON DELETE CASCADE,
  staff_member_id INTEGER NOT NULL REFERENCES staff_members(id),
  note TEXT,
  status TEXT NOT NULL DEFAULT 'applied',                  -- applied | approved | rejected | withdrawn
  decided_by INTEGER, decided_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (open_duty_id, staff_member_id)
);
CREATE INDEX idx_dapp_staff ON duty_applications (staff_member_id, status);

-- ---------- Daily work entries (internal staff). Present only after a manager approves. ----------
CREATE TABLE work_logs (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  staff_member_id INTEGER NOT NULL REFERENCES staff_members(id),
  user_id INTEGER REFERENCES users(id),
  date TEXT NOT NULL,
  in_time TEXT NOT NULL, out_time TEXT NOT NULL,           -- HH:MM, IST
  minutes INTEGER NOT NULL DEFAULT 0,
  duty_types TEXT,                                         -- JSON list from the predefined duty list
  details TEXT,
  client_id INTEGER REFERENCES clients(id),
  doc_key TEXT,
  lat REAL, lng REAL, accuracy INTEGER,
  status TEXT NOT NULL DEFAULT 'pending',                  -- pending | approved | rejected
  decided_by INTEGER, decided_at TEXT, decision_note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (staff_member_id, date)
);
CREATE INDEX idx_wlog_status ON work_logs (entity_id, status, date);
