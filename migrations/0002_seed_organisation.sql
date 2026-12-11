-- Base organisation. The first owner login is created on first visit at /setup.
INSERT INTO entities (id, code, name, legal_name, kind, color, phone, email, address) VALUES
 (1, 'TATA', 'Tata Home Nursing', 'Tata Home Nursing', 'home_nursing', '#0f766e', '9633212323', 'tatahomenursing@gmail.com', 'Room 19/1106, Spencer Plaza, Medical College P.O., Calicut - 673008'),
 (2, 'DCS', 'DearCare Services', 'DearCare Medical and Healthcare Service LLP', 'services', '#1d4ed8', '9645400035', 'dearcareclt@gmail.com', 'B Lounge, Highlight Business Park, Olavanna P.O., Kozhikode - 673014'),
 (3, 'DCA', 'DearCare Academy', 'DearCare Academy', 'academy', '#7c3aed', '9645400037', 'dearcareacademy@gmail.com', '65/265, Amar Building, West Nadakkavu, Kozhikode - 673011');

INSERT INTO branches (id, entity_id, code, name, zone, district) VALUES
 (1, 1, 'KKD', 'Kozhikode', 'North Kerala', 'Kozhikode'),
 (2, 1, 'MLP', 'Malappuram', 'North Kerala', 'Malappuram'),
 (3, 1, 'WYD', 'Wayanad', 'North Kerala', 'Wayanad'),
 (4, 1, 'KNR', 'Kannur (recruitment pilot)', 'North Kerala', 'Kannur'),
 (5, 2, 'KKD', 'Kozhikode', 'North Kerala', 'Kozhikode'),
 (6, 3, 'KKD', 'Kozhikode — Nadakkavu', 'North Kerala', 'Kozhikode');

INSERT INTO shifts (branch_id, name, starts_at, ends_at)
 SELECT id, 'Morning', '08:00', '14:00' FROM branches
 UNION ALL SELECT id, 'Evening', '14:00', '20:00' FROM branches;

INSERT INTO accounts (entity_id, name, type) VALUES
 (1, 'Cash in hand', 'cash'), (1, 'Bank account', 'bank'),
 (2, 'Cash in hand', 'cash'), (2, 'Bank account', 'bank'),
 (3, 'Cash in hand', 'cash'), (3, 'Bank account', 'bank');

INSERT INTO courses (entity_id, code, name, duration_days, fee, theory_hours, practical_hours, field_hours, eligibility) VALUES
 (3, 'GDA15', 'Blended Caregiver Programme (15 days)', 15, 0, 30, 40, 20, 'To be confirmed by the owner (curriculum & certification approvals pending).');
