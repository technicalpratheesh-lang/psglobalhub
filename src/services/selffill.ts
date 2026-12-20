// Self-fill links: each client / staff member gets a private link (/u/<token>) to fill in their own details.
// Details that are empty are saved at once; changes to details already on file wait for the office (detail_updates).
// The full ID number is never kept: only its last 4 digits.
import type { App } from '../lib/app';
import { UserError } from '../lib/app';
import { ID_PROOF_TYPES } from '../lib/config';
import { randomToken } from '../lib/util';
import { idLast4 } from './importer';
import { parseCoords, resolveCoords, coordsText } from '../lib/coords';
import { SERVICE_TYPES } from '../lib/config';
import { parseNeeds, readNeeds } from '../lib/careneeds';

export type Kind = 'clients' | 'staff';
export const TABLE: Record<Kind, string> = { clients: 'clients', staff: 'staff_members' };
type Fld = { key: string; label: string; kind: 'text' | 'tel' | 'email' | 'number' | 'date' | 'textarea' | 'select' | 'file' | 'coords' | 'last4'; options?: Record<string, string>; pair?: string; help?: string; image?: boolean };
const GENDER = { female: 'Female', male: 'Male', other: 'Other' };

export const FIELDS: Record<Kind, { title: string; fields: Fld[] }[]> = {
  clients: [
    { title: 'Contact', fields: [
      { key: 'phone', label: 'Mobile number', kind: 'tel' },
      { key: 'alt_phone', label: 'Another mobile number', kind: 'tel' },
      { key: 'email', label: 'Email', kind: 'email' },
    ] },
    { title: 'Patient', fields: [
      { key: 'patient_name', label: 'Patient name', kind: 'text' },
      { key: 'patient_age', label: 'Patient age', kind: 'number' },
      { key: 'patient_gender', label: 'Patient gender', kind: 'select', options: GENDER },
      { key: 'condition', label: 'Condition / care needs', kind: 'textarea' },
      { key: 'pref_language', label: 'Preferred language', kind: 'text' },
    ] },
    { title: 'Home', fields: [
      { key: 'address', label: 'Address', kind: 'textarea' },
      { key: 'location', label: 'Area / landmark', kind: 'text' },
      { key: 'lat', pair: 'lng', label: 'Home location', kind: 'coords', help: 'At the house, tap “Use my location”. Or paste a Google Maps link.' },
    ] },
    { title: 'ID proof', fields: [
      { key: 'id_proof_type', label: 'ID proof type', kind: 'select', options: ID_PROOF_TYPES },
      { key: 'id_proof_last4', label: 'ID number — last 4 digits only', kind: 'last4' },
      { key: 'id_proof_key', label: 'Photo / scan of the ID', kind: 'file' },
    ] },
  ],
  staff: [
    { title: 'Contact', fields: [
      { key: 'phone', label: 'Mobile number', kind: 'tel' },
      { key: 'alt_phone', label: 'Another mobile number (family)', kind: 'tel' },
    ] },
    { title: 'About you', fields: [
      { key: 'gender', label: 'Gender', kind: 'select', options: GENDER },
      { key: 'dob', label: 'Date of birth', kind: 'date' },
      { key: 'qualification', label: 'Qualification (e.g. GNM, ANM, BSc Nursing)', kind: 'text' },
      { key: 'experience_years', label: 'Experience (years)', kind: 'number' },
      { key: 'languages', label: 'Languages you speak', kind: 'text' },
      { key: 'skills', label: 'Skills (e.g. ICU care, tube feeding)', kind: 'textarea' },
    ] },
    { title: 'Address', fields: [
      { key: 'address', label: 'Home address', kind: 'textarea' },
      { key: 'home_area', label: 'Home area / town', kind: 'text' },
      { key: 'district', label: 'District', kind: 'text' },
      { key: 'state', label: 'State', kind: 'text' },
      { key: 'home_lat', pair: 'home_lng', label: 'Home location', kind: 'coords', help: 'At home, tap “Use my location”. Or paste a Google Maps link.' },
    ] },
    { title: 'Salary and ID', fields: [
      { key: 'bank_details', label: 'Bank account or UPI ID for salary', kind: 'text', help: 'Bank name, account number and IFSC — or your UPI ID.' },
      { key: 'id_proof_type', label: 'ID proof type', kind: 'select', options: ID_PROOF_TYPES },
      { key: 'id_proof_last4', label: 'ID number — last 4 digits only', kind: 'last4' },
      { key: 'aadhaar_key', label: 'Photo / scan of the ID', kind: 'file' },
      { key: 'photo_key', label: 'Your photo (face, plain background)', kind: 'file', image: true },
    ] },
  ],
};
export const allFields = (k: Kind) => FIELDS[k].flatMap((g) => g.fields);
const EXTRA: Record<string, string> = { care_json: 'Care requirements', service_type: 'Service needed' };
export const labelOf = (k: Kind, key: string) => allFields(k).find((f) => f.key === key)?.label ?? EXTRA[key] ?? key;
const SECRET = new Set(['bank_details']); // shown as "on file", never printed on the public page

export async function linkFor(app: App, kind: Kind, row: any): Promise<string> {
  if (row.fill_token) return row.fill_token;
  const tk = randomToken(18);
  await app.db.run(`UPDATE ${TABLE[kind]} SET fill_token = ? WHERE id = ? AND fill_token IS NULL`, tk, row.id);
  return (await app.db.value<string>(`SELECT fill_token FROM ${TABLE[kind]} WHERE id = ?`, row.id)) ?? tk;
}
export async function newLink(app: App, kind: Kind, row: any) {
  const tk = randomToken(18);
  await app.patch(TABLE[kind], row.id, { fill_token: tk }, row);
  return tk;
}

export async function byToken(app: App, token: string): Promise<{ kind: Kind; row: any } | null> {
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(token)) return null;
  const c = await app.db.first<any>('SELECT * FROM clients WHERE fill_token = ?', token);
  if (c) return { kind: 'clients', row: c };
  const s = await app.db.first<any>(`SELECT * FROM staff_members WHERE fill_token = ? AND status != 'inactive'`, token);
  return s ? { kind: 'staff', row: s } : null;
}

/** Value shown in the public form for a detail already on file. */
export function shownValue(f: Fld, row: any): string {
  if (f.kind === 'coords') return coordsText(row[f.key], row[f.pair!]);
  if (f.kind === 'file' || SECRET.has(f.key)) return '';
  if (f.kind === 'last4') return '';
  return row[f.key] === null || row[f.key] === undefined ? '' : String(row[f.key]);
}
export const onFile = (f: Fld, row: any) => (f.kind === 'coords' ? row[f.key] != null && row[f.pair!] != null : row[f.key] !== null && row[f.key] !== undefined && String(row[f.key]).trim() !== '');

function clean(f: Fld, raw: string, errs: string[]): any {
  const v = raw.trim();
  switch (f.kind) {
    case 'tel': {
      const d = v.replace(/\D/g, '');
      const p = d.length === 12 && d.startsWith('91') ? d.slice(2) : d.length === 11 && d.startsWith('0') ? d.slice(1) : d;
      if (!/^[6-9]\d{9}$/.test(p)) { errs.push(`${f.label}: enter a 10-digit mobile number.`); return undefined; }
      return p;
    }
    case 'email': if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { errs.push(`${f.label}: enter a valid email.`); return undefined; } return v.toLowerCase().slice(0, 120);
    case 'number': { const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > 110) { errs.push(`${f.label}: enter a number.`); return undefined; } return Math.round(n); }
    case 'date': if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || v < '1940-01-01' || v > '2012-12-31') { errs.push(`${f.label}: choose a valid date.`); return undefined; } return v;
    case 'select': if (!(v in (f.options ?? {}))) { errs.push(`${f.label}: choose from the list.`); return undefined; } return v;
    case 'last4': { const l4 = idLast4(v); if (!l4) { errs.push(`${f.label}: enter the last 4 digits.`); return undefined; } return l4; }
    case 'textarea': return v.slice(0, 1000);
    default: return v.slice(0, 200);
  }
}

/** Save what the person sent: empty details at once, changed details as a pending update for the office. */
export async function submit(app: App, kind: Kind, row: any, f: FormData, ip: string | null) {
  const errs: string[] = [];
  const filled: Record<string, any> = {}, changes: Record<string, { from: any; to: any }> = {};
  const put = (key: string, val: any, cur: any) => {
    if (val === undefined || val === null || val === '') return;
    if (cur === null || cur === undefined || String(cur).trim() === '') filled[key] = val;
    else if (String(cur) !== String(val)) changes[key] = { from: cur, to: val };
  };
  for (const fl of allFields(kind)) {
    if (fl.kind === 'file') {
      const file: any = f.get(fl.key);
      if (!(file instanceof File) || !file.size) continue;
      let key: string | null = null;
      try { key = await app.upload(kind === 'staff' ? 'staff-self' : 'clients-self', file, { imageOnly: !!fl.image }); } catch (e: any) { errs.push(`${fl.label}: ${e?.message ?? 'could not upload'}`); continue; }
      if (key) put(fl.key, key, row[fl.key]);
      continue;
    }
    const raw = String(f.get(fl.key) ?? '').trim();
    if (!raw) continue;
    if (fl.kind === 'coords') {
      if (raw === coordsText(row[fl.key], row[fl.pair!])) continue;
      const ll = parseCoords(raw) ?? (await resolveCoords(raw));
      if (!ll) { errs.push(`${fl.label}: tap “Use my location”, or paste a Google Maps link.`); continue; }
      if (row[fl.key] == null || row[fl.pair!] == null) { filled[fl.key] = ll.lat; filled[fl.pair!] = ll.lng; }
      else changes[fl.key] = { from: coordsText(row[fl.key], row[fl.pair!]), to: `${ll.lat}, ${ll.lng}` };
      continue;
    }
    put(fl.key, clean(fl, raw, errs), row[fl.key]);
  }
  if (kind === 'clients') {
    const svc = String(f.get('cn_service') ?? '');
    const service = svc in SERVICE_TYPES ? svc : row.service_type;
    if (svc in SERVICE_TYPES) put('service_type', svc, row.service_type);
    const answers = readNeeds(service, f);
    if (Object.keys(answers).length) {
      const merged = { ...parseNeeds(row.care_json), ...answers }; // the family's own description of the care: saved at once
      if (JSON.stringify(merged) !== (row.care_json ?? '')) filled.care_json = JSON.stringify(merged);
    }
  }
  if (errs.length) throw new UserError(errs);
  if (filled.phone || changes.phone) {
    const p = filled.phone ?? changes.phone.to;
    const dup = await app.db.first<any>(`SELECT id FROM ${TABLE[kind]} WHERE entity_id = ? AND phone = ? AND id != ?`, row.entity_id, p, row.id);
    if (dup) throw new UserError('This mobile number is already registered with us for someone else. Please call the office.');
  }
  if (filled.id_proof_last4 && !row.id_proof_type && !filled.id_proof_type) filled.id_proof_type = 'aadhaar';
  if (!Object.keys(filled).length && !Object.keys(changes).length) throw new UserError('Nothing new was filled in.');
  if (Object.keys(filled).length) await app.patch(TABLE[kind], row.id, filled, row);
  const pending = Object.keys(changes).length > 0;
  const id = await app.insert('detail_updates', {
    entity_id: row.entity_id, branch_id: row.branch_id ?? null, subject_type: kind, subject_id: row.id,
    filled_json: JSON.stringify(filled), changes_json: pending ? JSON.stringify(changes) : null, status: pending ? 'pending' : 'applied', ip,
  });
  const n = Object.keys(filled).filter((k) => !k.endsWith('_lng')).length;
  await app.alert('details_sent', `${row.name} sent ${pending ? 'details to check' : `${n} detail(s)`}`, {
    level: pending ? 'warning' : 'info', entity_id: row.entity_id, branch_id: row.branch_id ?? null, url: pending ? `/details-sent` : `/m/${kind}/${row.id}`,
    dedupe_key: `details-${kind}-${row.id}-${id}`,
    body: `${n ? `${n} empty detail(s) saved. ` : ''}${pending ? `${Object.keys(changes).length} change(s) to details on file wait for the office.` : ''}`,
  });
  return { saved: n, pending: Object.keys(changes).length };
}

/** Office applies the ticked changes of a pending update. */
export async function applyChanges(app: App, u: any, keys: string[]) {
  const kind = u.subject_type as Kind;
  const row = await app.db.find(TABLE[kind], u.subject_id);
  if (!row) throw new UserError('This record no longer exists.');
  const changes = JSON.parse(u.changes_json || '{}');
  const data: Record<string, any> = {};
  for (const k of keys) {
    if (!(k in changes)) continue;
    const fl = allFields(kind).find((x) => x.key === k);
    if (fl?.kind === 'coords') { const ll = parseCoords(String(changes[k].to)); if (ll) { data[fl.key] = ll.lat; data[fl.pair!] = ll.lng; } }
    else if (k === 'service_type') { if (changes[k].to in SERVICE_TYPES) data[k] = changes[k].to; }
    else data[k] = changes[k].to;
  }
  if (Object.keys(data).length) await app.patch(TABLE[kind], row.id, data, row);
  await app.patch('detail_updates', u.id, { status: 'applied', reviewed_by: app.user!.id, reviewed_at: app.now() }, u);
  return Object.keys(data).filter((k) => !k.endsWith('_lng')).length;
}
