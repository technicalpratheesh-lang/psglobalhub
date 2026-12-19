-- Staff bills: staff make a bill for a customer (price list + distance charge from the branch), share it on WhatsApp
-- from their own phone, report the payment; the office verifies the money arrived (creates a Day book receipt).
-- Applied automatically by GitHub Actions on push. Never edit after it has been applied.
CREATE TABLE staff_bills (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL REFERENCES entities(id),
  branch_id INTEGER REFERENCES branches(id),
  bill_no TEXT NOT NULL UNIQUE,
  share_token TEXT NOT NULL UNIQUE,          -- public bill link /b/<token>
  client_id INTEGER NOT NULL REFERENCES clients(id),
  patient_id INTEGER REFERENCES patients(id),
  user_id INTEGER NOT NULL REFERENCES users(id),      -- staff who made it
  staff_member_id INTEGER REFERENCES staff_members(id),
  bill_date TEXT NOT NULL,
  items_json TEXT NOT NULL,                  -- [{name, qty, rate, amount}] — rates from the office price list
  service_total REAL NOT NULL DEFAULT 0,
  distance_km REAL,                          -- straight-line km from the branch office to the customer
  distance_source TEXT,                      -- client (saved client location) | gps (staff phone at billing) | none
  free_km REAL, per_km REAL, extra_km INTEGER NOT NULL DEFAULT 0, travel_charge REAL NOT NULL DEFAULT 0,
  total REAL NOT NULL,
  notes TEXT,
  lat REAL, lng REAL, accuracy INTEGER,      -- staff phone when the bill was made
  status TEXT NOT NULL DEFAULT 'unpaid',     -- unpaid | reported (staff says paid) | verified (office confirmed) | cancelled
  shared_at TEXT, share_count INTEGER NOT NULL DEFAULT 0,
  pay_mode TEXT, pay_reference TEXT, pay_proof_key TEXT, reported_at TEXT,
  verified_by INTEGER, verified_at TEXT, transaction_id INTEGER REFERENCES transactions(id), office_note TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_sbill_status ON staff_bills (entity_id, status, bill_date);
CREATE INDEX idx_sbill_user ON staff_bills (user_id, id DESC);
CREATE INDEX idx_sbill_client ON staff_bills (client_id);
