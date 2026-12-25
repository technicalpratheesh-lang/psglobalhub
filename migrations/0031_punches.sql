-- Location-locked attendance: one row per check-in / check-out, at the office or at a customer's home.
CREATE TABLE punches (
  id INTEGER PRIMARY KEY,
  entity_id INTEGER NOT NULL,
  branch_id INTEGER,                        -- the office branch, or the customer's branch
  user_id INTEGER NOT NULL,
  staff_member_id INTEGER,
  date TEXT NOT NULL,                       -- IST day of the check-in
  kind TEXT NOT NULL,                       -- office | customer
  client_id INTEGER,
  assignment_id INTEGER,
  place TEXT NOT NULL,                      -- name as it was on the day
  in_at TEXT NOT NULL, in_lat REAL, in_lng REAL, in_distance INTEGER, in_accuracy INTEGER,
  out_at TEXT, out_lat REAL, out_lng REAL, out_distance INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_punch_day ON punches (entity_id, date);
CREATE INDEX idx_punch_user ON punches (user_id, in_at);
