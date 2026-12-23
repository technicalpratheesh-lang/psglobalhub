-- Separate fields for the payment voucher: the actual time money moved, and the department it belongs to.
ALTER TABLE transactions ADD COLUMN paid_time TEXT;
ALTER TABLE transactions ADD COLUMN department TEXT;
