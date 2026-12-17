// What a "complete" client or staff profile needs. Used by the Complete details page, the profile badge and the dashboard.
export type Need = { key: string; label: string; kind: 'text' | 'tel' | 'number' | 'date' | 'textarea' | 'select' | 'file'; options?: Record<string, string> };

const GENDER = { female: 'Female', male: 'Male', other: 'Other' };

export const NEEDS: Record<'clients' | 'staff', Need[]> = {
  clients: [
    { key: 'phone', label: 'Phone', kind: 'tel' },
    { key: 'patient_name', label: 'Patient name', kind: 'text' },
    { key: 'patient_age', label: 'Patient age', kind: 'number' },
    { key: 'patient_gender', label: 'Patient gender', kind: 'select', options: GENDER },
    { key: 'condition', label: 'Condition / care needs', kind: 'textarea' },
    { key: 'address', label: 'Address', kind: 'textarea' },
    { key: 'location', label: 'Area / landmark', kind: 'text' },
    { key: 'id_proof_last4', label: 'ID number (last 4 digits)', kind: 'text' },
    { key: 'id_proof_key', label: 'ID proof scan', kind: 'file' },
  ],
  staff: [
    { key: 'phone', label: 'Phone', kind: 'tel' },
    { key: 'gender', label: 'Gender', kind: 'select', options: GENDER },
    { key: 'dob', label: 'Date of birth', kind: 'date' },
    { key: 'address', label: 'Address', kind: 'textarea' },
    { key: 'home_area', label: 'Home area', kind: 'text' },
    { key: 'district', label: 'District', kind: 'text' },
    { key: 'languages', label: 'Languages', kind: 'text' },
    { key: 'experience_years', label: 'Experience (years)', kind: 'number' },
    { key: 'bank_details', label: 'Bank / UPI for salary', kind: 'text' },
    { key: 'id_proof_last4', label: 'ID number (last 4 digits)', kind: 'text' },
    { key: 'aadhaar_key', label: 'ID proof scan', kind: 'file' },
    { key: 'photo_key', label: 'Photo', kind: 'file' },
  ],
};

export const TABLE = { clients: 'clients', staff: 'staff_members' } as const;
/** Records that should be complete: clients being served or about to be, staff who are not inactive. */
export const LIVE = { clients: `t.status IN ('active','prospect')`, staff: `t.status != 'inactive'` } as const;

/** SQL that is 1 when the column is empty. */
export const emptySql = (col: string) => `(COALESCE(TRIM(CAST(${col} AS TEXT)), '') = '')`;
export const missingCountSql = (type: 'clients' | 'staff') => NEEDS[type].map((n) => emptySql('t.' + n.key)).join(' + ');

export function missingOf(type: 'clients' | 'staff', row: Record<string, any>): Need[] {
  return NEEDS[type].filter((n) => row[n.key] === null || row[n.key] === undefined || String(row[n.key]).trim() === '');
}
export function percentComplete(type: 'clients' | 'staff', row: Record<string, any>) {
  const all = NEEDS[type].length;
  return Math.round(((all - missingOf(type, row).length) / all) * 100);
}
