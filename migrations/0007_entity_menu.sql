-- Menu tabs per business: JSON {"tab_key": true|false} overriding the defaults in src/lib/menu.ts.
-- NULL = defaults (care tabs for Tata / DearCare Services, academy tabs for DearCare Academy).
ALTER TABLE entities ADD COLUMN menu TEXT;
