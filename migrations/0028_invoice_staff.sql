-- Who did the work on an invoice that is not tied to a duty (service invoices)
ALTER TABLE invoices ADD COLUMN staff_member_id INTEGER REFERENCES staff_members(id);
