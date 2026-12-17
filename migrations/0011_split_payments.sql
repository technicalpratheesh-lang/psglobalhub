-- Split payments: one payment made in several ways (e.g. part cash + part UPI). Each part is its own Daybook entry in its
-- own account (so cash and bank balances stay right); split_group = id of the first part links them.
ALTER TABLE transactions ADD COLUMN split_group INTEGER;
CREATE INDEX IF NOT EXISTS idx_tx_split ON transactions (split_group);
