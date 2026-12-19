-- Client invoices get a private public link (/i/<token>) for sharing on WhatsApp or any app.
-- Applied automatically by GitHub Actions on push. Never edit after it has been applied.
ALTER TABLE invoices ADD COLUMN share_token TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_inv_share ON invoices (share_token) WHERE share_token IS NOT NULL;
