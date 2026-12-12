-- Proof of identity for staff and clients (required by the Excel import template).
-- Only the document type and its LAST 4 digits are stored (Aadhaar numbers are never stored in full);
-- the scan of the card is a private file (staff: the existing aadhaar_key upload; clients: id_proof_key).
ALTER TABLE staff_members ADD COLUMN id_proof_type TEXT;
ALTER TABLE staff_members ADD COLUMN id_proof_last4 TEXT;
ALTER TABLE clients ADD COLUMN id_proof_type TEXT;
ALTER TABLE clients ADD COLUMN id_proof_last4 TEXT;
ALTER TABLE clients ADD COLUMN id_proof_key TEXT;
