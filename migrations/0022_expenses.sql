-- Expenses tab: "paid for" on payments made from one business for another business or person
-- (other entity / external payments: DearCare costs paid by Tata, owner's personal payments, on someone's behalf).
ALTER TABLE transactions ADD COLUMN paid_for TEXT;
CREATE INDEX IF NOT EXISTS idx_tx_out_date ON transactions (entity_id, direction, date);
