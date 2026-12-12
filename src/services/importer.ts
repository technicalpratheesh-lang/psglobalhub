// Imports staff / clients exported from the old ChatGPT-Sites V1 app (JSON snapshot or CSV with the same headers).
// Idempotent: rows are matched by old ID or phone, so running again updates instead of duplicating.
import type { App } from '../lib/app';
import { phone10 } from '../lib/util';
import { ID_PROOF_TYPES, SERVICE_TYPES } from '../lib/config';

const SERVICE_MAP: Record<string, string> = { 'home nurse': 'home_nursing', hm: 'home_maid', 'home maid': 'home_maid', 'baby care': 'baby_care', 'delivery care': 'delivery_care' };

export function parseRows(text: string): Record<string, any>[] {
  const t = text.replace(/^﻿/, '').trim();
  if (t.startsWith('[') || t.startsWith('{')) {
    const j = JSON.parse(t);
    return Array.isArray(j) ? j : j.rows ?? j.data ?? [];
  }
  const rows: string[][] = [];
  let cur: string[] = []; let cell = ''; let q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { cur.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; cur.push(cell); rows.push(cur); cur = []; cell = ''; }
    else cell += ch;
  }
  cur.push(cell); rows.push(cur);
  const head = rows.shift()!.map((h) => h.trim());
  return rows.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

export function detect(rows: Record<string, any>[]): 'staff' | 'clients' | null {
  const k = Object.keys(rows[0] ?? {});
  if (k.includes('Nurse ID') || k.includes('First Name')) return 'staff';
  if (k.includes('payerName') || k.includes('serviceType')) return 'clients';
  return null;
}

/** Last 4 digits of an ID number, whatever was typed (full Aadhaar number, spaces, "XXXX XXXX 1234") — or null */
export function idLast4(v: any): string | null {
  const digits = String(v ?? '').replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : null;
}

const clean = (v: any) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim().replace(/^,|,$/g, '').trim(); return s || null; };
const title = (v: any) => { const s = clean(v); return s ? s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : null; };
const dateOnly = (v: any) => {
  const s = clean(v);
  if (!s) return null;
  if (/^\d{5}(\.\d+)?$/.test(s)) return new Date(Math.round((Number(s) - 25569) * 86400000)).toISOString().slice(0, 10); // Excel date number
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s); // 25/12/1990 (Indian order)
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
};

/**
 * Import one chunk of rows. Uses 3–4 queries per chunk (preload + reserved numbers + one batch),
 * so it stays inside the Workers per-request query limit. The import page sends 200 rows at a time.
 */
export async function importRows(app: App, type: 'staff' | 'clients', rows: Record<string, any>[], branch: { id: number; entity_id: number }, dryRun: boolean) {
  const stats = { created: 0, updated: 0, skipped: 0, errors: [] as string[] };
  const table = type === 'staff' ? 'staff_members' : 'clients';
  const known = new Map<string, number>();
  for (const r of await app.db.all<{ id: number; legacy_id: string | null; phone: string | null }>(`SELECT id, legacy_id, phone FROM ${table} WHERE entity_id = ?`, branch.entity_id)) {
    if (r.legacy_id) known.set('L:' + r.legacy_id, r.id);
    if (r.phone) known.set('P:' + r.phone, r.id);
  }
  const updates: [number, Record<string, any>][] = [];
  const creates: Record<string, any>[] = [];
  rows.forEach((r, i) => {
    try {
      const m = r.__tpl ? (type === 'staff' ? mapTemplateStaff(r) : mapTemplateClient(r)) : type === 'staff' ? mapStaff(r) : mapClient(r);
      if (!m) { stats.skipped++; return; }
      // match by old ID; phone only when the row has no old ID (different people can share a family phone)
      const id = m.legacy ? known.get('L:' + m.legacy) : m.data.phone ? known.get('P:' + m.data.phone) : undefined;
      if (id === -1 && r.__tpl) throw new Error(`mobile number ${m.data.phone} is already used by an earlier row in this file — row not imported`);
      if (id) {
        updates.push([id, Object.fromEntries(Object.entries(m.data).filter(([, v]) => v !== null))]);
        stats.updated++;
      } else {
        creates.push({ ...m.data, ...m.extra, legacy_id: m.legacy });
        if (m.legacy) known.set('L:' + m.legacy, -1);
        if (m.data.phone) known.set('P:' + m.data.phone, -1);
        stats.created++;
      }
    } catch (e: any) {
      stats.errors.push(r.__tpl ? `${r.__tpl} sheet, row ${r.__row}: ${e.message}` : `Row ${i + 2}: ${e.message}`);
      stats.skipped++;
    }
  });
  if (dryRun) return stats;
  const codeField = type === 'staff' ? 'staff_code' : 'client_code';
  const codes = creates.length ? await app.reserveCodes(branch.entity_id, type === 'staff' ? 'ST' : 'CL', creates.length) : [];
  const stmts = [
    ...updates.map(([id, d]) => app.db.updateStmt(table, id, d)),
    ...creates.map((d, i) => app.db.insertStmt(table, { ...d, [codeField]: codes[i], entity_id: branch.entity_id, branch_id: branch.id })),
  ];
  for (let i = 0; i < stmts.length; i += 100) await app.db.batch(stmts.slice(i, i + 100));
  return stats;
}

function mapStaff(r: any) {
  const legacy = clean(r['Nurse ID'] ?? r.legacy_id);
  const first = clean(r['First Name'] ?? r.name) ?? '';
  const last = clean(r['Last Name']) ?? '';
  const oldReg = /^\d+$/.test(last) ? last : null; // V1 kept old register numbers in the last-name column
  const name = title(`${first} ${oldReg ? '' : last}`);
  if (!name) return null;
  const service = SERVICE_MAP[(clean(r['Service Type']) ?? '').toLowerCase()] ?? null;
  const emp = (clean(r.Category) ?? '').toLowerCase();
  const gender = (clean(r.Gender) ?? '').toLowerCase();
  const exp = Number(r['Experience (Years)']);
  return {
    legacy,
    data: {
      name, phone: phone10(r['Phone Number'] ?? r.phone), gender: ['female', 'male'].includes(gender) ? gender : null, dob: dateOnly(r['Date of Birth']),
      designation: service === 'home_maid' ? 'Home Maid' : service === 'baby_care' ? 'Baby Care Attendant' : 'Home Nurse',
      service_type: service, employment: ['permanent', 'temporary', 'trainee'].includes(emp) ? emp : 'temporary',
      languages: clean(r.Languages), experience_years: Number.isFinite(exp) && clean(r['Experience (Years)']) ? Math.min(60, Math.round(exp)) : null,
      address: clean(`${r.Address ?? ''}${r['PIN Code'] ? ' - ' + r['PIN Code'] : ''}`), home_area: title(r.Taluk), district: title(r.City),
      state: title(String(r.State ?? '').replace(/tamilnadu/i, 'Tamil Nadu')),
    } as Record<string, any>,
    extra: { status: 'available', verification: 'pending', joined_on: dateOnly(r['Created Date']), notes: `${oldReg ? `Old register no: ${oldReg}. ` : ''}Imported from V1.` },
  };
}

function mapClient(r: any) {
  const legacy = clean(r.oldNumber ?? r.code ?? r.legacy_id) ?? clean(r.id);
  const payer = title(r.payerName ?? r.name);
  const patient = title(r.name);
  if (!payer) return null;
  return {
    legacy,
    data: {
      name: payer, patient_name: patient !== payer ? patient : null, phone: phone10(r.phone), location: title(r.location),
      service_type: r.serviceType in SERVICE_TYPES ? r.serviceType : null,
    } as Record<string, any>,
    extra: { status: 'active', source: 'V1 import', notes: clean(r.currentStaffName) ? `Staff in V1: ${r.currentStaffName}` : null },
  };
}

/* ---------- PSGlobalHub Excel template (sheets "Staff" and "Clients") ---------- */

/** Header text → field key: lower case, words only, anything in brackets and the * dropped */
const headKey = (h: string) => h.toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

/** Rows from the template workbook, each tagged with its sheet and Excel row number. The grey example row is skipped. */
export function templateRows(book: Record<string, { row: number; cells: string[] }[]>) {
  const out: Record<string, any>[] = [];
  for (const [sheet, rows] of Object.entries(book)) {
    const kind = /staff|nurse/i.test(sheet) ? 'staff' : /client|patient|famil/i.test(sheet) ? 'clients' : null;
    if (!kind || !rows.length) continue;
    const head = rows[0].cells.map(headKey);
    for (const r of rows.slice(1)) {
      if (!r.cells.some((c) => c)) continue;
      const o: Record<string, any> = { __tpl: kind === 'staff' ? 'Staff' : 'Clients', __type: kind, __row: r.row };
      head.forEach((h, i) => { if (h) o[h] = r.cells[i] ?? ''; });
      if (/^example/i.test(String(o.name ?? ''))) continue;
      out.push(o);
    }
  }
  return out;
}

const pick = (v: any, list: Record<string, string>) => {
  const s = clean(v)?.toLowerCase();
  if (!s) return null;
  return Object.entries(list).find(([k, l]) => k === s || l.toLowerCase() === s)?.[0] ?? null;
};

/** The four fields every row must have */
function required(r: any) {
  const name = title(r.name);
  const phone = phone10(r['mobile number'] ?? r.phone);
  const idType = pick(r['id proof type'], ID_PROOF_TYPES);
  const last4 = idLast4(r['id number last 4 digits'] ?? r['id number']);
  const miss = [!name && 'name', !phone && 'a valid 10-digit mobile number', !idType && 'ID proof type', !last4 && 'last 4 digits of the ID number'].filter(Boolean);
  if (miss.length) throw new Error(`missing ${miss.join(', ')} — row not imported`);
  return { name: name!, phone: phone!, id_proof_type: idType, id_proof_last4: last4 };
}

const num = (v: any, max = 1e9) => { const n = Number(String(v ?? '').replace(/[₹,\s]/g, '')); return clean(v) && Number.isFinite(n) && n >= 0 && n <= max ? n : null; };
const gen = (v: any) => { const s = clean(v)?.toLowerCase(); return s === 'female' || s === 'f' ? 'female' : s === 'male' || s === 'm' ? 'male' : s ? 'other' : null; };

function mapTemplateStaff(r: any) {
  const req = required(r);
  const emp = pick(r.employment, { permanent: 'Permanent', temporary: 'Temporary', trainee: 'Trainee', part_time: 'Part time' });
  return {
    legacy: null,
    data: {
      ...req, gender: gen(r.gender), dob: dateOnly(r['date of birth']), designation: clean(r.designation),
      service_type: pick(r['service type'], SERVICE_TYPES), employment: emp, daily_rate: num(r['pay per day'], 100000),
      experience_years: num(r['experience'], 60) !== null ? Math.round(num(r['experience'], 60)!) : null,
      languages: clean(r.languages), skills: clean(r.skills), address: clean(r.address), home_area: title(r['area taluk'] ?? r.area),
      district: title(r.district), state: title(r.state), joined_on: dateOnly(r['joined on']), bank_details: clean(r['bank upi']), notes: clean(r.notes),
    } as Record<string, any>,
    extra: { status: 'available', verification: 'pending', designation: clean(r.designation) ?? 'Home Nurse', employment: emp ?? 'temporary' },
  };
}

function mapTemplateClient(r: any) {
  const req = required(r);
  return {
    legacy: null,
    data: {
      ...req, alt_phone: phone10(r['alternate mobile']), email: clean(r.email)?.toLowerCase() ?? null, patient_name: title(r['patient name']),
      patient_age: num(r['patient age'], 120), patient_gender: gen(r['patient gender']), condition: clean(r['condition care needs']),
      service_type: pick(r['service type'], SERVICE_TYPES), address: clean(r.address), location: title(r['area location']),
      lat: num(r.latitude, 90), lng: num(r.longitude, 180), notes: clean(r.notes),
    } as Record<string, any>,
    extra: { status: 'active', source: 'Excel import' },
  };
}
