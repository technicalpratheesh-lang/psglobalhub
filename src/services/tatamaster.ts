// Tata "Staff, Nurses & Customers — complete" workbook (e.g. Tata_Staff_Nurses_Customers_Complete_20-12-2026.xlsx).
// Import order from its Migration Guide:
//  1. "Staff Nurses"  → staff profiles. Matched by old register no. (salary ledger / last-name column = legacy_id used by
//     the duty sheet and Daybook imports), then mobile, then the V1 nurse ID. Existing profiles only get EMPTY details
//     filled; differences are listed for the office. Religion, health status, disability and marital status are not
//     imported (not needed for the work).
//  2. "Customers" and "V1 Customers" → client profiles, matched by mobile then exact name; same rule (fill empty only).
//  3. "Dec Office Duties" → the migration-register duty import (new duties ON HOLD, existing codes never changed).
// Review sheets (Dec Staff/Customer Review, Legacy Client IDs, Receipt Name Review, Assignment History, Oct Active
// Mapping, Dec Duty Evidence) never create records; they are counted for the report only.
import type { App } from '../lib/app';
import { SERVICE_TYPES } from '../lib/config';
import { phone10 } from '../lib/util';
import { migrationBookRows, importMigrationBook } from './migrationbook';

type Book = Record<string, { row: number; cells: string[] }[]>;
const key = (h: string) => String(h ?? '').toLowerCase().replace(/₹/g, '').replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const clean = (v: any) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim().replace(/^[,.]+|[,.]+$/g, '').trim(); return s && !/^(n\/?a|null|undefined|-|none)$/i.test(s) ? s : null; };
const title = (v: any) => { const s = clean(v); return s ? s.toLowerCase().replace(/(^|[\s.(/-])\w/g, (c) => c.toUpperCase()) : null; };
const norm = (v: any) => String(v ?? '').toLowerCase().replace(/[^a-z]/g, '');
const dateOnly = (v: any) => {
  const s = clean(v); if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  if (/^\d{5}(\.\d+)?$/.test(s)) return new Date(Math.round((Number(s) - 25569) * 86400000)).toISOString().slice(0, 10);
  const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s); // these exports write M/D/YYYY ("6/23/2025")
  if (us) return `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}`;
  return null;
};

function table(rows: { row: number; cells: string[] }[] | undefined, must: string[]) {
  if (!rows) return [];
  const hi = rows.findIndex((r) => must.every((m) => r.cells.some((c) => key(c) === m)));
  if (hi < 0) return [];
  const head = rows[hi].cells.map(key);
  return rows.slice(hi + 1).filter((r) => r.cells.some((c) => String(c ?? '').trim())).map((r) => {
    const o: Record<string, string> = { __row: String(r.row) }; head.forEach((h, i) => { if (h) o[h] = r.cells[i] ?? ''; }); return o;
  });
}

const SVC: [RegExp, string][] = [
  [/housemaid cum|maid cum|maid.*nurs/i, 'housemaid_nursing'], [/^hm$|house ?maid|home ?maid|housekeep|maid/i, 'home_maid'],
  [/baby|delivery|post ?natal|mother/i, 'baby_care'], [/elder|old age|geriatric|24-hour care|24 hour/i, 'elderly_care'],
  [/bystander|hospital/i, 'hospital_bystander'], [/physio/i, 'physiotherapy'], [/nurs|home nurse|gda|anm|gnm/i, 'home_nursing'],
];
const svcOf = (v: any) => { const s = clean(v); if (!s) return null; if (s in SERVICE_TYPES) return s; return SVC.find(([re]) => re.test(s))?.[1] ?? null; };

/** Rows for the importer, tagged by part (staff, client, v1client, duty), in import order; null when not this workbook */
export function tataMasterRows(book: Book): Record<string, any>[] | null {
  const staff = table(book['Staff Nurses'], ['nurse id', 'first name']);
  const cust = table(book['Customers'], ['requestor name', 'requestor phone']);
  if (!staff.length && !cust.length) return null;
  const v1 = table(book['V1 Customers'], ['client code', 'payer name']);
  const out: Record<string, any>[] = [];
  for (const r of staff) out.push({ __part: 'staff', __sheet: 'Staff Nurses', ...r });
  for (const r of cust) out.push({ __part: 'client', __sheet: 'Customers', ...r });
  for (const r of v1) out.push({ __part: 'v1client', __sheet: 'V1 Customers', ...r });
  const duties = migrationBookRows({ 'Office duties': book['Dec Office Duties'] ?? [] }) ?? [];
  for (const d of duties) out.push({ ...d, __sheet: 'Dec Office Duties' });
  const review = ['Dec Staff Review', 'Dec Customer Review', 'Legacy Client IDs', 'Receipt Name Review', 'Assignment History', 'Oct Active Mapping', 'Dec Duty Evidence']
    .map((s) => `${s}: ${Math.max(0, (book[s]?.length ?? 1) - 1)}`).join(' · ');
  if (out.length) out[0].__review = review;
  return out;
}

type Stats = { created: number; updated: number; skipped: number; errors: string[] };

function mapStaffRow(r: any) {
  let first = clean(r['first name']) ?? '';
  const last = clean(r['last name']) ?? '';
  const lastIsReg = /^\d+$/.test(last);
  const inName = /\b(\d{3,4})\b/.exec(first)?.[1] ?? null; // "Ayisha.E 1426": the old no. typed into the name
  if (inName) first = first.replace(inName, ' ');
  const name = title(`${first} ${lastIsReg ? '' : last}`.replace(/[.]+/g, ' '));
  if (!name) return null;
  // the old 4-digit register no. sits in the last-name column; the salary ledger's TH… number is a second key
  const reg = lastIsReg && !/^0+$/.test(last) ? String(Number(last)) : inName ? String(Number(inName)) : null;
  const th = clean(r['legacy nurse reg no']);
  const svc = svcOf(r['service type']);
  const gender = (clean(r.gender) ?? '').toLowerCase();
  const exp = Number(r['experience years'] ?? r.experience);
  const emp = (clean(r.category) ?? '').toLowerCase();
  const refPhone = phone10(r['reference phone']);
  return {
    reg, th, v1: clean(r['nurse id']),
    data: {
      name, phone: phone10(r['phone number']), gender: ['female', 'male'].includes(gender) ? gender : null, dob: dateOnly(r['date of birth']),
      service_type: svc, designation: svc === 'home_maid' ? 'Home Maid' : svc === 'baby_care' ? 'Baby Care Attendant' : svc ? 'Home Nurse' : null,
      employment: ['permanent', 'temporary', 'trainee'].includes(emp) ? emp : null,
      languages: clean(r.languages), experience_years: Number.isFinite(exp) && clean(r['experience years']) ? Math.min(60, Math.round(exp)) : null,
      address: clean([clean(r.address), clean(r['pin code']) ? `PIN ${clean(r['pin code'])}` : null].filter(Boolean).join(' - ')),
      home_area: title(r.city), district: title(r.taluk) ?? title(r.city), state: title(String(r.state ?? '').replace(/tamil ?nadu/i, 'Tamil Nadu')),
      ref_name: title(r['reference name']), ref_phone: refPhone,
    } as Record<string, any>,
    created: dateOnly(r['created date']),
  };
}

function mapClientRow(r: any, v1: boolean) {
  const payer = title(v1 ? r['payer name'] : r['requestor name']);
  if (!payer) return null;
  const patient = title(r['patient name']);
  const age = Number(r['patient age']);
  const g = (clean(r['patient gender']) ?? '').toLowerCase();
  const district = title(r['requestor district']), city = title(r['requestor city']);
  const mob = (clean(r.mobility) ?? '').toLowerCase();
  const mobility = /bedridden/.test(mob) ? 'bedridden' : /wheel/.test(mob) ? 'wheelchair' : /assist|help|support/.test(mob) ? 'walks_help' : /independ|walk/.test(mob) ? 'walks' : null;
  return {
    code: v1 ? clean(r['client code']) : null,
    data: {
      name: payer, phone: phone10(v1 ? r['payer phone'] : r['requestor phone']), email: v1 ? null : (clean(r['requestor email'])?.toLowerCase() ?? null),
      patient_name: patient && norm(patient) !== norm(payer) ? patient : null,
      patient_age: Number.isFinite(age) && age > 0 && age < 120 ? Math.round(age) : null, patient_gender: ['female', 'male'].includes(g) ? g : null,
      address: v1 ? clean(r['service location']) : clean([clean(r['requestor address']), clean(r['requestor pincode']) ? `PIN ${clean(r['requestor pincode'])}` : null].filter(Boolean).join(' - ')),
      location: v1 ? title(r['service location']) : city ?? district,
      service_type: svcOf(v1 ? r['service type'] : r['service required']),
      condition: v1 ? (/^(not (assessed|recorded)|other)/i.test(clean(r['primary condition']) ?? '') ? null : clean(r['primary condition'])) : null,
    } as Record<string, any>,
    care: mobility ? { mobility } : null,
    relation: clean(r['payer relationship'] ?? r.relation),
    note: [v1 ? `V1 client ${clean(r['client code'])}` : null, clean(r['care duration']) ? `Care duration: ${clean(r['care duration'])}` : null, clean(r.notes)].filter(Boolean).join(' · ') || null,
  };
}

/** Fill only what is empty on the existing record; report differences. */
function fillEmpty(ex: any, data: Record<string, any>) {
  const upd: Record<string, any> = {}, diff: string[] = [];
  for (const [k, v] of Object.entries(data)) {
    if (v === null || v === undefined || v === '') continue;
    const cur = ex[k];
    if (cur === null || cur === undefined || String(cur).trim() === '') upd[k] = v;
    else if (['phone', 'dob', 'gender'].includes(k) && String(cur) !== String(v)) diff.push(`${k} ${cur} → ${v} in file`);
  }
  return { upd, diff };
}

export async function importTataMaster(app: App, rows: Record<string, any>[], branch: { id: number; entity_id: number }, dry: boolean): Promise<Stats> {
  const stats: Stats = { created: 0, updated: 0, skipped: 0, errors: [] };
  if (rows[0]?.__review) stats.errors.push(`Review sheets (not imported, evidence only): ${rows[0].__review}`);
  const E = branch.entity_id;
  const duties = rows.filter((r) => r.__part === 'duty' || r.__part === 'tx');
  if (duties.length) {
    const s = await importMigrationBook(app, duties, branch, dry);
    stats.created += s.created; stats.updated += s.updated; stats.skipped += s.skipped;
    stats.errors.push(...s.errors.map((e: string) => `Dec Office Duties: ${e}`));
  }
  const staffRows = rows.filter((r) => r.__part === 'staff'), clientRows = rows.filter((r) => r.__part === 'client' || r.__part === 'v1client');
  const stmts: any[] = [];
  const tally: Record<string, { n: number; matched: number; filled: number; created: number; review?: number }> = {};
  const tl = (s: string) => (tally[s] ??= { n: 0, matched: 0, filled: 0, created: 0 });
  if (staffRows.length) {
    const all = await app.db.all<any>('SELECT * FROM staff_members WHERE entity_id = ?', E);
    const byReg = new Map<string, any>(), byPhone = new Map<string, any>(), byName = new Map<string, any[]>();
    for (const s of all) { if (s.legacy_id) byReg.set(String(s.legacy_id), s); if (s.phone) byPhone.set(s.phone, s); const k = norm(s.name); if (k) byName.set(k, [...(byName.get(k) ?? []), s]); }
    const news: Record<string, any>[] = [];
    for (const r of staffRows) {
      const m = mapStaffRow(r);
      tl('Staff Nurses').n++;
      if (!m) { stats.skipped++; continue; }
      const at = `Staff Nurses row ${r.__row}`;
      let ex = (m.reg && byReg.get(m.reg)) || (m.th && byReg.get(m.th)) || (m.data.phone && byPhone.get(m.data.phone)) || null;
      if (!ex && m.v1) { const c = byReg.get(m.v1); if (c && norm(c.name).slice(0, 4) === norm(m.data.name).slice(0, 4)) ex = c; } // older V1 import used the nurse ID
      const nk = norm(m.data.name);
      if (!ex) {
        // same full name, one person on each side, no different mobile on file: the same person
        const same = (byName.get(nk) ?? []).filter((x) => x !== true);
        if (same.length === 1 && (!same[0].phone || !m.data.phone || same[0].phone === m.data.phone) && !(m.reg && same[0].legacy_id && same[0].legacy_id !== m.reg)) ex = same[0];
      }
      if (!ex && nk.length >= 5) {
        // only part of the name matches someone already in PSGlobalHub ("Sukanya" ~ "Sukanya Sathyan"): not added, listed for the office
        const maybe = all.filter((x) => { const k = norm(x.name); return k.length >= 5 && (nk.startsWith(k) || k.startsWith(nk)) && !(m.reg && x.legacy_id === m.reg); });
        if (maybe.length) {
          stats.errors.push(`${at}: ${m.data.name}${m.reg ? ` (old no. ${m.reg})` : ''} may be ${maybe.slice(0, 3).map((x) => `${x.name} (${x.staff_code}${x.legacy_id ? `, old no. ${x.legacy_id}` : ''})`).join(' or ')} — not added; check and add or merge by hand`);
          tl('Staff Nurses').review = (tl('Staff Nurses').review ?? 0) + 1;
          stats.skipped++; continue;
        }
      }
      if (ex === true) { stats.skipped++; continue; } // a row earlier in this file
      if (ex && norm(ex.name).slice(0, 3) !== norm(m.data.name).slice(0, 3) && !(m.reg && ex.legacy_id === m.reg)) {
        stats.errors.push(`${at}: ${m.data.name} has mobile ${m.data.phone} already used by ${ex.name} — not merged, please check`);
        stats.skipped++; continue;
      }
      if (ex) {
        const { upd, diff } = fillEmpty(ex, { ...m.data, legacy_id: m.reg });
        if (diff.length) stats.errors.push(`${at}: ${ex.name} (${ex.staff_code}) — ${diff.join('; ')} (kept what is in PSGlobalHub)`);
        tl('Staff Nurses').matched++;
        if (Object.keys(upd).length) { stmts.push(app.db.updateStmt('staff_members', ex.id, upd)); stats.updated++; tl('Staff Nurses').filled++; } else stats.skipped++;
        continue;
      }
      news.push({ ...m.data, legacy_id: m.reg, status: 'available', approval: 'approved', staff_type: 'nurse', verification: 'pending', joined_on: m.created,
        notes: `Imported from the Tata staff master (V1 nurse ID ${m.v1 ?? '—'}${m.reg ? `, old register no. ${m.reg}` : ''}${m.th ? `, salary ledger ${m.th}` : ''}).` });
      if (m.reg) byReg.set(m.reg, true as any); if (m.data.phone) byPhone.set(m.data.phone, true as any);
      byName.set(nk, [...(byName.get(nk) ?? []), true as any]);
      stats.created++; tl('Staff Nurses').created++;
    }
    if (!dry && news.length) {
      const codes = await app.reserveCodes(E, 'ST', news.length);
      news.forEach((d, i) => stmts.push(app.db.insertStmt('staff_members', { ...d, staff_code: codes[i], entity_id: E, branch_id: branch.id })));
    }
  }
  if (clientRows.length) {
    const all = await app.db.all<any>('SELECT * FROM clients WHERE entity_id = ?', E);
    const byPhone = new Map<string, any>(), byName = new Map<string, any[]>();
    for (const c of all) { if (c.phone) byPhone.set(c.phone, c); const n = norm(c.name); if (n) byName.set(n, [...(byName.get(n) ?? []), c]); }
    const news: Record<string, any>[] = [];
    for (const r of clientRows) {
      const m = mapClientRow(r, r.__part === 'v1client');
      tl(r.__sheet).n++;
      if (!m) { stats.skipped++; continue; }
      const at = `${r.__sheet} row ${r.__row}`;
      const seen = byName.get(norm(m.data.name)) ?? [];
      const sameName = seen.filter((x) => x !== true); // records already in PSGlobalHub
      let ex = (m.data.phone && byPhone.get(m.data.phone)) || (sameName.length === 1 && (!sameName[0].phone || !m.data.phone) ? sameName[0] : null) || null;
      if (ex && ex.__new) { // same person earlier in this file (e.g. Customers + V1 Customers): add what that row lacked
        const rec = ex.__new;
        for (const [k, val] of Object.entries(m.data)) if (val !== null && val !== undefined && (rec[k] === null || rec[k] === undefined)) rec[k] = val;
        if (!rec.care_json && m.care) rec.care_json = JSON.stringify(m.care);
        if (m.note && !String(rec.notes ?? '').includes(m.note)) rec.notes = [rec.notes, m.note].filter(Boolean).join(' · ');
        stats.skipped++; continue;
      }
      if (ex === true || (!ex && !m.data.phone && seen.includes(true))) { stats.skipped++; continue; } // repeated in this file
      if (!ex && sameName.length > 1) stats.errors.push(`${at}: ${sameName.length} clients named ${m.data.name} — added as new only if the mobile is new; please check duplicates`);
      const care = m.care ? JSON.stringify(m.care) : null;
      if (ex) {
        const { upd, diff } = fillEmpty(ex, { ...m.data, care_json: ex.care_json ? null : care });
        if (diff.length) stats.errors.push(`${at}: ${ex.name} (${ex.client_code}) — ${diff.join('; ')} (kept what is in PSGlobalHub)`);
        if (m.note && !String(ex.notes ?? '').includes(m.note)) upd.notes = [ex.notes, m.note].filter(Boolean).join(' · ');
        tl(r.__sheet).matched++;
        if (Object.keys(upd).length) { stmts.push(app.db.updateStmt('clients', ex.id, upd)); stats.updated++; tl(r.__sheet).filled++; } else stats.skipped++;
        continue;
      }
      const rec = { ...m.data, care_json: care, status: 'prospect', kind: 'individual', source: r.__part === 'v1client' ? 'V1 import' : 'Tata customer master',
        notes: [m.relation ? `Relation to patient: ${m.relation}` : null, m.note, 'Imported from the Tata customer master — confirm before starting a duty.'].filter(Boolean).join(' · ') };
      news.push(rec);
      if (m.data.phone) byPhone.set(m.data.phone, { __new: rec });
      byName.set(norm(m.data.name), [...seen, true as any]);
      stats.created++; tl(r.__sheet).created++;
    }
    if (!dry && news.length) {
      const codes = await app.reserveCodes(E, 'CL', news.length);
      news.forEach((d, i) => stmts.push(app.db.insertStmt('clients', { ...d, client_code: codes[i], entity_id: E, branch_id: branch.id })));
    }
  }
  if (!dry) for (let i = 0; i < stmts.length; i += 100) await app.db.batch(stmts.slice(i, i + 100));
  for (const [s, v] of Object.entries(tally)) stats.errors.unshift(`— ${s}: ${v.n} rows · ${v.created} new · ${v.matched} already in PSGlobalHub (${v.filled} got missing details)${v.review ? ` · ${v.review} possible match(es) to check — not added` : ''} · ${v.n - v.created - v.matched - (v.review ?? 0)} skipped (repeated in the file / no name) —`);
  return stats;
}
