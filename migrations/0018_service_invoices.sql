-- Service invoices (injection, drip, dressing … with rates typed on the invoice) and shareable payment receipts.
-- Applied automatically by GitHub Actions on push. Never edit after it has been applied.
ALTER TABLE invoices ADD COLUMN kind TEXT NOT NULL DEFAULT 'cycle';   -- cycle (duty billing) | service (itemised services)
ALTER TABLE invoices ADD COLUMN items_json TEXT;                      -- service invoices: [{name, qty, rate, amount}]
ALTER TABLE invoices ADD COLUMN discount REAL NOT NULL DEFAULT 0;
ALTER TABLE invoices ADD COLUMN invoice_date TEXT;
ALTER TABLE transactions ADD COLUMN share_token TEXT;                 -- public receipt link /r/<token>
CREATE UNIQUE INDEX IF NOT EXISTS idx_tx_share ON transactions (share_token) WHERE share_token IS NOT NULL;

-- Business addresses and phones as printed on invoices and receipts (given by the owner, 19/12/2026)
ALTER TABLE entities ADD COLUMN website TEXT;
UPDATE entities SET address = 'Room No. 19/1106, Ground Floor, Spencer Plaza Building, Medical College P.O., Calicut – 673008, Kerala',
  phone = '0495 2351412, 0495 4011412, 9142 113 114' WHERE code = 'TATA';
UPDATE entities SET address = '65/265 Amar Building (Third Floor), Above Canara Bank, Chakkorathu Kulam, Kannur Road, West Nadakkavu, Kozhikode 673011',
  phone = '9645400038, 9645400039', email = 'dearcareacademy@gmail.com', website = 'www.dearcareacademy.in' WHERE code = 'DCA';
UPDATE entities SET legal_name = 'DearCare Medical and Health Care Services LLP',
  address = 'B Lounge, Door No. 2211, 2/1149/I 100, 2nd Floor, Tower 2, HiLITE Business Park, Olavanna, Kozhikode, Kerala – 673014',
  phone = '9645400035' WHERE code = 'DCS';
