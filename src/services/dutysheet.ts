// Tata "Duty Intake" workbook: sheet "Duty Entry", one row per running duty with the client and the assigned staff
// on the same line. Creates (or updates) clients and staff by their OLD registration numbers, then one duty per row,
// plus the staff advance for that duty. Re-importing the same file updates instead of duplicating.
import { datesOverlap, shiftsClash } from './dutyrules';
import type { App } from '../lib/app';
import { addDays, phone10 } from '../lib/util';
import { idLast4 } from './importer';
import { autoPresent } from './autopresent';

type Book = Record<string, { row: number; cells: string[] }[]>;

const clean = (v: any) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s || null; };
const title = (v: any) => { const s = clean(v); return s ? s.toLowerCase().replace(/(^|[\s.(/-])(\p{L})/gu, (_m, a, b) => a + b.toUpperCase()) : null; };
const key = (h: string) => h.toLowerCase().replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const money = (v: any) => { const s = clean(v); if (s === null) return null; const n = Number(s.replace(/[₹,\s]/g, '')); return Number.isFinite(n) ? n : null; };
const iso = (d: Date) => d.toISOString().slice(0, 10);

const SERVICE: Record<string, string> = {
  'home nursing': 'home_nursing', 'home maid / housekeeping': 'home_maid', 'home maid': 'home_maid', housekeeping: 'home_maid',
  'baby / delivery care': 'baby_care', 'baby care': 'baby_care', 'delivery care': 'delivery_care', 'elderly care': 'elderly_care',
  'hospital bystander': 'hospital_bystander', physiotherapy: 'physiotherapy',
};
const SHIFT: Record<string, string> = { '24h live-in': '24h', '24h': '24h', 'day 12h': 'day_12h', 'night 12h': 'night_12h', hourly: 'hourly' };

/** A phone as the office typed it: 10-digit Indian numbers normalised, foreign numbers kept with +, anything odd kept and flagged. */
export function sheetPhone(v: any): { phone: string | null; warn?: string } {
  const raw = clean(v);
  if (!raw) return { phone: null };
  const d = raw.replace(/\D/g, '');
  if (d.length === 10) return { phone: d };
  if (d.length === 11 && d.startsWith('0')) return { phone: d.slice(1) };
  if (d.length === 12 && d.startsWith('91')) return { phone: d.slice(2) };
  if (raw.startsWith('+') && d.length >= 8) return { phone: '+' + d };
  return { phone: d || null, warn: `phone "${raw}" is not 10 digits — kept as typed, please correct` };
}

/** Day/month/year text, or an Excel date cell. A date cell that Excel read month-first (8/12 → 12 Aug) is turned back when
 *  the swapped date is near the sheet's view date and the stored one is not. */
export function sheetDate(v: any, near: string): { date: string | null; fixed?: boolean } {
  const s = clean(v);
  if (!s) return { date: null };
  const dmy = /^(\d{1,3})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  if (dmy) {
    const d = new Date(Date.UTC(+dmy[3], +dmy[2] - 1, Math.min(31, +dmy[1])));
    return { date: isNaN(d.getTime()) ? null : iso(d) };
  }
  if (/^\d{5}(\.\d+)?$/.test(s)) {
    const d = new Date(Math.round((Number(s) - 25569) * 86400000));
    const far = (x: Date) => Math.abs(x.getTime() - Date.parse(near)) > 75 * 86400000;
    if (d.getUTCDate() <= 12 && far(d)) {
      const sw = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCDate() - 1, d.getUTCMonth() + 1));
      if (!far(sw)) return { date: iso(sw), fixed: true };
    }
    return { date: iso(d) };
  }
  return { date: /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null };
}

/** Rows of the "Duty Entry" sheet (found by its headings), or null when the workbook is not a duty sheet. */
export function dutySheetRows(book: Book): { rows: Record<string, any>[]; viewDate: string } | null {
  for (const [sheet, rows] of Object.entries(book)) {
    const hi = rows.findIndex((r) => r.cells.some((c) => key(c ?? '') === 'client payer') && r.cells.some((c) => key(c ?? '') === 'assigned staff'));
    if (hi < 0) continue;
    const head = rows[hi].cells.map((c) => key(c ?? ''));
    let viewDate = new Date().toISOString().slice(0, 10);
    for (const r of rows.slice(0, hi)) {
      const i = r.cells.findIndex((c) => key(c ?? '') === 'view date');
      if (i >= 0) viewDate = sheetDate(r.cells[i + 1], viewDate).date ?? viewDate;
    }
    const out: Record<string, any>[] = [];
    for (const r of rows.slice(hi + 1)) {
      const o: Record<string, any> = { __row: r.row, __sheet: sheet, __duty: 1 };
      head.forEach((h, i) => { if (h) o[h] = r.cells[i] ?? ''; });
      if (!clean(o['client payer']) && !clean(o['assigned staff'])) continue;
      out.push(o);
    }
    return { rows: out, viewDate };
  }
  return null;
}

type Plan = {
  clients: Map<string, any>; staff: Map<string, any>; duties: any[]; advances: any[];
  errors: string[]; warnings: string[]; skipped: number;
};

/** Turn the sheet rows into clients, staff, duties and advances (no database writes). */
export function planDutySheet(rows: Record<string, any>[], viewDate: string, branches: { id: number; name: string }[], defaultBranch: number): Plan {
  const p: Plan = { clients: new Map(), staff: new Map(), duties: [], advances: [], errors: [], warnings: [], skipped: 0 };
  const staffByPhone = new Map<string, string>();
  const findBranch = (name: string | null) => {
    if (!name) return defaultBranch;
    const n = name.toLowerCase().replace(/[^a-z]/g, '');
    const b = branches.find((x) => x.name.toLowerCase().replace(/[^a-z]/g, '').startsWith(n.slice(0, 5)));
    return b?.id ?? null;
  };
  for (const r of rows) {
    const at = `Row ${r.__row}`;
    const cName = title(r['client payer']), sName = title(r['assigned staff']);
    const cReg = clean(r['old client registration no']), sReg = clean(r['old staff registration no']);
    const miss = [!cName && 'client name', !sName && 'staff name', !sReg && 'old staff registration no'].filter(Boolean);
    if (miss.length) { p.errors.push(`${at}: missing ${miss.join(', ')} — row not imported`); p.skipped++; continue; }
    const cp = sheetPhone(r['client phone']), sp = sheetPhone(r['staff phone']);
    if (cp.warn) p.warnings.push(`${at} (${cName}): client ${cp.warn}`);
    if (sp.warn) p.warnings.push(`${at} (${sName}): staff ${sp.warn}`);
    if (!sp.phone) p.warnings.push(`${at} (${sName}): no staff phone`);
    if (!cp.phone) p.warnings.push(`${at} (${cName}): no client phone`);
    const sStart = sheetDate(r['staff duty start'], viewDate), cStart = sheetDate(r['client duty start'], viewDate);
    if (!sStart.date) { p.errors.push(`${at}: staff duty start "${clean(r['staff duty start']) ?? ''}" is not a date — row not imported`); p.skipped++; continue; }
    if (sStart.fixed) p.warnings.push(`${at}: staff duty start read as ${sStart.date} (Excel had swapped day and month) — please check`);
    if (cStart.fixed) p.warnings.push(`${at}: client duty start read as ${cStart.date} (Excel had swapped day and month) — please check`);
    const branchName = clean(r['branch district']);
    let branch = findBranch(branchName);
    if (!branch) { p.warnings.push(`${at}: branch "${branchName}" not found — put in the branch chosen for this import`); branch = defaultBranch; }

    // client: by old client number, else by phone
    const cKey = cReg ? 'R:' + cReg : 'P:' + (cp.phone ?? cName);
    if (!p.clients.has(cKey)) {
      p.clients.set(cKey, {
        legacy_id: cReg, name: cName, phone: cp.phone, location: title(r['client locality']), branch_id: branch,
        id_proof_type: idLast4(r['client aadhaar']) ? 'aadhaar' : null, id_proof_last4: idLast4(r['client aadhaar']),
        service_type: SERVICE[(clean(r.service) ?? '').toLowerCase()] ?? null,
      });
    }
    // staff: by old staff number; the same phone and name under another number is the same person
    let sKey = 'R:' + sReg;
    const norm = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');
    if (!p.staff.has(sKey) && sp.phone && staffByPhone.has(sp.phone)) {
      const other = p.staff.get(staffByPhone.get(sp.phone)!);
      if (norm(other.name).slice(0, 6) === norm(sName!).slice(0, 6)) {
        p.warnings.push(`${at}: ${sName} has old staff no. ${sReg} here but ${other.legacy_id} on an earlier row (same phone) — kept as one person, please check`);
        other.notes = `${other.notes ? other.notes + ' ' : ''}Also listed as old staff no. ${sReg}.`;
        sKey = staffByPhone.get(sp.phone)!;
      }
    }
    const svc = SERVICE[(clean(r.service) ?? '').toLowerCase()] ?? null;
    if (!p.staff.has(sKey)) {
      p.staff.set(sKey, {
        legacy_id: sReg, name: sName, phone: sp.phone, branch_id: branch, service_type: svc,
        designation: svc === 'home_maid' ? 'Home Maid' : svc === 'baby_care' ? 'Baby Care Attendant' : 'Home Nurse',
        id_proof_type: idLast4(r['staff aadhaar']) ? 'aadhaar' : null, id_proof_last4: idLast4(r['staff aadhaar']), notes: null as string | null,
      });
      if (sp.phone) staffByPhone.set(sp.phone, sKey);
    } else {
      const s = p.staff.get(sKey);
      if (norm(s.name) !== norm(sName!)) p.warnings.push(`${at}: old staff no. ${sReg} is "${sName}" here but "${s.name}" on an earlier row — kept "${s.name}"`);
      if (!s.phone && sp.phone) s.phone = sp.phone;
    }

    const cycle = Math.max(1, Math.round(money(r['staff cycle days']) ?? 28));
    const cCycle = Math.max(1, Math.round(money(r['client cycle days']) ?? 28));
    const charge = money(r['client charge']) ?? 0, pay = money(r['staff pay']) ?? 0;
    const repeat = /^y/i.test(clean(r['repeat both cycles']) ?? '');
    const per = /day/i.test(clean(r.basis) ?? '');
    const notes = [
      cStart.date ? `Client cycle ${cStart.date.split('-').reverse().join('/')} – ${addDays(cStart.date, cCycle - 1).split('-').reverse().join('/')}.` : null,
      clean(r['client locality']) ? `Locality: ${clean(r['client locality'])}.` : null,
      clean(r['staff last worked date']) ? `Staff last worked (sheet): ${clean(r['staff last worked date'])}.` : null,
      clean(r['office attention']) ? `Office check: ${clean(r['office attention'])}.` : null,
      money(r['client received for this duty']) ? `Client received for this duty (sheet): ₹${money(r['client received for this duty'])}.` : null,
      clean(r['psglobalhub duty code']) ? `Earlier code ${clean(r['psglobalhub duty code'])}.` : null,
      clean(r['notes payment reference']),
      `Loaded from duty sheet row ${r.__row}.`,
    ].filter(Boolean).join(' ');
    const status = (clean(r['pool status']) ?? 'active').toLowerCase();
    // client billed on its own 28-day cycle when its start differs from the staff start (allowed up to 2 cycles earlier)
    let bill: string | null = null;
    if (cStart.date && cStart.date !== sStart.date) {
      const gap = (Date.parse(sStart.date) - Date.parse(cStart.date)) / 86400000;
      if (gap > 0 && gap < 2 * cCycle) bill = cStart.date;
      else p.warnings.push(`${at} (${cName}): client start ${cStart.date.split('-').reverse().join('/')} is ${gap < 0 ? 'after' : 'long before'} the staff start ${sStart.date.split('-').reverse().join('/')} — billing kept on the staff start; set "Client billing cycle starts" on the duty if needed`);
    }
    p.duties.push({ bill_start_date: bill, code: clean(r['psglobalhub duty code']), hold_reason: status === 'hold' ? (clean(r['hold reason']) ?? 'Imported — verify client, staff and dates') : null,
      clientKey: cKey, staffKey: sKey, branch_id: branch, legacy_ref: `XL:${cReg ?? cKey}:${sReg}:${sStart.date}`,
      service_type: svc, shift: SHIFT[(clean(r.shift) ?? '').toLowerCase()] ?? '24h',
      start_date: sStart.date, end_date: repeat ? null : addDays(sStart.date, cycle - 1), cycle_days: cycle,
      client_rate: per ? charge : Math.round((charge / cCycle) * 100) / 100, staff_rate: per ? pay : Math.round((pay / cycle) * 100) / 100,
      billing_mode: per ? 'per_day' : 'fixed', plan_amount: per ? null : charge, auto_renew: repeat ? 1 : 0,
      status: ['active', 'hold', 'completed', 'cancelled', 'replaced'].includes(status) ? status : 'active', notes, row: r.__row,
    });
    const adv = money(r['staff advance for this duty']);
    if (adv && adv > 0) p.advances.push({ staffKey: sKey, name: p.staff.get(sKey).name, branch_id: branch, date: sStart.date, amount: adv, legacy_ref: `XL:${cReg ?? cKey}:${sReg}:${sStart.date}` });
  }
  return p;
}

/** Write a planned duty sheet. Everything goes in a few batches (one request, well under the free-plan query limit). */
/** `conservative` (migration workbook): existing duties are never changed (differences are reported instead) and existing
 *  client / staff records only get fields that are still empty. */
export async function importDutySheet(app: App, rows: Record<string, any>[], viewDate: string, where: { id: number; entity_id: number }, dry: boolean, opts: { conservative?: boolean } = {}) {
  const E = where.entity_id;
  const branches = await app.db.all<{ id: number; name: string }>(`SELECT id, name FROM branches WHERE entity_id = ? AND active = 1`, E);
  const p = planDutySheet(rows, viewDate, branches, where.id);
  const stats = { created: 0, updated: 0, skipped: p.skipped, errors: [...p.errors, ...p.warnings.map((w) => '⚠ ' + w)],
    clients: p.clients.size, staff: p.staff.size, duties: p.duties.length, advances: p.advances.length };

  const exC = new Map((await app.db.all<any>(`SELECT id, legacy_id FROM clients WHERE entity_id = ? AND legacy_id IS NOT NULL`, E)).map((x) => [x.legacy_id, x.id]));
  const exS = new Map((await app.db.all<any>(`SELECT id, legacy_id FROM staff_members WHERE entity_id = ? AND legacy_id IS NOT NULL`, E)).map((x) => [x.legacy_id, x.id]));
  const exD = new Map((await app.db.all<any>(`SELECT id, legacy_ref FROM assignments WHERE entity_id = ? AND legacy_ref LIKE 'XL:%'`, E)).map((x) => [x.legacy_ref, x.id]));
  if (opts.conservative) {
    // a row naming an existing duty code, or the same client + staff + start, is that duty: report differences, change nothing
    const codes = p.duties.map((d) => d.code).filter(Boolean);
    const byCode = new Map((codes.length ? await app.db.all<any>(`SELECT a.*, c.legacy_id AS c_leg, s.legacy_id AS s_leg FROM assignments a JOIN clients c ON c.id = a.client_id JOIN staff_members s ON s.id = a.staff_member_id WHERE a.entity_id = ? AND a.duty_code IN (${codes.map(() => '?').join(',')})`, E, ...codes) : []).map((x) => [x.duty_code, x]));
    for (const d of p.duties) {
      const ex = d.code ? byCode.get(d.code) : null;
      if (!ex) { if (d.code) stats.errors.push(`⚠ Row ${d.row}: duty code ${d.code} not found in the system — a new duty is created (on hold)`); continue; }
      exD.set(d.legacy_ref, ex.id);
      const diff = [ex.start_date !== d.start_date && `staff start ${ex.start_date} here vs ${d.start_date} in the file`, Math.abs(Number(ex.staff_rate) - d.staff_rate) > 1 && `staff rate ₹${ex.staff_rate}/day vs ₹${d.staff_rate}/day`,
        Math.abs(Number(ex.client_rate) - d.client_rate) > 1 && `client rate ₹${ex.client_rate}/day vs ₹${d.client_rate}/day`, (ex.bill_start_date ?? null) !== d.bill_start_date && d.bill_start_date && `client billing start not set (file: ${d.bill_start_date})`].filter(Boolean);
      stats.errors.push(`⚠ Row ${d.row}: ${d.code} already exists (${ex.status}) — not changed${diff.length ? '; check: ' + diff.join('; ') : ''}`);
    }
  }
  const newC = [...p.clients.values()].filter((c) => !c.legacy_id || !exC.has(c.legacy_id));
  const newS = [...p.staff.values()].filter((s) => !exS.has(s.legacy_id));
  let newD = p.duties.filter((d) => !exD.has(d.legacy_ref));
  // no duplicate duties: a sheet row that clashes with a running duty (or an earlier row) is not loaded
  newD = await dropDuplicates(app, E, p, newD, stats.errors);
  stats.created = newC.length + newS.length + newD.length;
  stats.updated = (p.clients.size - newC.length) + (p.staff.size - newS.length) + p.duties.filter((d) => exD.has(d.legacy_ref)).length;
  if (dry) return stats;

  // conservative: only fields that are still empty on an existing record
  const fill = { c: new Map<number, any>(), s: new Map<number, any>() };
  if (opts.conservative) {
    const cIdsEx = [...p.clients.values()].map((c) => c.legacy_id && exC.get(c.legacy_id)).filter(Boolean);
    const sIdsEx = [...p.staff.values()].map((s) => exS.get(s.legacy_id)).filter(Boolean);
    if (cIdsEx.length) for (const x of await app.db.all<any>(`SELECT * FROM clients WHERE id IN (${cIdsEx.map(() => '?').join(',')})`, ...cIdsEx)) fill.c.set(x.id, x);
    if (sIdsEx.length) for (const x of await app.db.all<any>(`SELECT * FROM staff_members WHERE id IN (${sIdsEx.map(() => '?').join(',')})`, ...sIdsEx)) fill.s.set(x.id, x);
  }
  const keep = (ex: any, v: any) => { const o = Object.fromEntries(Object.entries(v).filter(([k, x]) => x !== null && (!ex || ex[k] === null || ex[k] === undefined || ex[k] === ''))); return o; };
  const upd = (t: string, id: number, v: Record<string, any>) => Object.keys(v).length ? app.db.updateStmt(t, id, v) : null;
  const [cc, sc, dc] = await Promise.all([
    newC.length ? app.reserveCodes(E, 'CL', newC.length) : [], newS.length ? app.reserveCodes(E, 'ST', newS.length) : [], newD.length ? app.reserveCodes(E, 'DT', newD.length) : [],
  ]);
  const s1 = [
    ...newC.map((c, i) => app.db.insertStmt('clients', { ...c, entity_id: E, client_code: cc[i], status: 'active', kind: 'family', source: 'Duty sheet import' })),
    ...[...p.clients.values()].filter((c) => c.legacy_id && exC.has(c.legacy_id)).map((c) => upd('clients', exC.get(c.legacy_id)!, keep(fill.c.get(exC.get(c.legacy_id)!), c))),
    ...newS.map((s, i) => app.db.insertStmt('staff_members', { ...s, entity_id: E, staff_code: sc[i], status: 'on_duty', verification: 'pending', employment: 'temporary' })),
    ...[...p.staff.values()].filter((s) => exS.has(s.legacy_id)).map((s) => upd('staff_members', exS.get(s.legacy_id)!, keep(fill.s.get(exS.get(s.legacy_id)!), s))),
  ].filter((x): x is NonNullable<typeof x> => !!x);
  for (let i = 0; i < s1.length; i += 100) await app.db.batch(s1.slice(i, i + 100));

  // ids of everyone in this sheet
  const cIds = new Map((await app.db.all<any>(`SELECT id, legacy_id, phone, name FROM clients WHERE entity_id = ?`, E)).flatMap((x) => [['R:' + x.legacy_id, x.id], ['P:' + (x.phone ?? x.name), x.id]] as [string, number][]));
  const sIds = new Map((await app.db.all<any>(`SELECT id, legacy_id FROM staff_members WHERE entity_id = ?`, E)).map((x) => ['R:' + x.legacy_id, x.id] as [string, number]));
  const duty = (d: any) => ({
    branch_id: d.branch_id, client_id: cIds.get(d.clientKey), staff_member_id: sIds.get(d.staffKey), service_type: d.service_type, shift: d.shift,
    start_date: d.start_date, end_date: d.end_date, cycle_days: d.cycle_days, client_rate: d.client_rate, staff_rate: d.staff_rate,
    billing_mode: d.billing_mode, plan_amount: d.plan_amount, auto_renew: d.auto_renew, status: d.status, notes: d.notes,
    bill_start_date: d.bill_start_date ?? null, hold_reason: d.hold_reason ?? null,
  });
  const s2 = [
    ...newD.map((d, i) => app.db.insertStmt('assignments', { ...duty(d), entity_id: E, duty_code: dc[i], legacy_ref: d.legacy_ref, created_by: app.user?.id ?? null })),
    ...(opts.conservative ? [] : p.duties.filter((d) => exD.has(d.legacy_ref)).map((d) => app.db.updateStmt('assignments', exD.get(d.legacy_ref)!, duty(d)))),
  ];
  for (let i = 0; i < s2.length; i += 100) await app.db.batch(s2.slice(i, i + 100));

  // staff advances given for these duties (no Daybook entry: the sheet is not payment evidence)
  const exA = new Set((await app.db.all<any>(`SELECT notes FROM advances WHERE entity_id = ? AND notes LIKE 'XL:%'`, E)).map((x) => String(x.notes).split(' ')[0]));
  const s3 = p.advances.filter((a) => !exA.has(a.legacy_ref)).map((a) => app.db.insertStmt('advances', {
    entity_id: E, branch_id: a.branch_id, payee_type: 'staff', payee_id: sIds.get(a.staffKey), payee_name: a.name, date: a.date,
    amount: a.amount, recovered: 0, kind: 'advance', notes: `${a.legacy_ref} Staff advance for this duty (from duty sheet).`,
  }));
  for (let i = 0; i < s3.length; i += 100) await app.db.batch(s3.slice(i, i + 100));
  await autoPresent(app, { entityId: E, force: true }); // present by default from each duty's start
  return stats;
}

/** Same rule as the Duties form (services/dutyrules.ts), checked before anything is written so the preview shows it */
async function dropDuplicates(app: App, E: number, p: any, list: any[], errors: string[]) {
  const existing = await app.db.all<any>(
    `SELECT a.id, a.duty_code, a.legacy_ref, a.shift, a.start_date, a.end_date, a.position, s.legacy_id AS s_leg, s.phone AS s_phone, s.name AS staff_name,
       c.legacy_id AS c_leg, c.phone AS c_phone, c.name AS client_name
     FROM assignments a JOIN staff_members s ON s.id = a.staff_member_id JOIN clients c ON c.id = a.client_id WHERE a.entity_id = ? AND a.status = 'active'`, E);
  type R = { code: string; legacy_ref?: string; shift: string; start_date: string; end_date: string | null; position?: string | null; sLeg: string | null; sPh: string | null; cLeg: string | null; cPh: string | null; staff: string; client: string };
  const seen: R[] = existing.map((x) => ({ code: x.duty_code, legacy_ref: x.legacy_ref, shift: x.shift, start_date: x.start_date, end_date: x.end_date, position: x.position,
    sLeg: x.s_leg, sPh: phone10(x.s_phone), cLeg: x.c_leg, cPh: phone10(x.c_phone), staff: x.staff_name, client: x.client_name }));
  const kept: any[] = [];
  for (const d of list) {
    const st = p.staff.get(d.staffKey) ?? {}, cl = p.clients.get(d.clientKey) ?? {};
    const me: R = { code: `sheet row ${d.row}`, shift: d.shift, start_date: d.start_date, end_date: d.end_date, sLeg: st.legacy_id ?? null, sPh: phone10(st.phone), cLeg: cl.legacy_id ?? null, cPh: phone10(cl.phone), staff: st.name, client: cl.name };
    if (d.status !== 'active') { kept.push(d); continue; }
    const clash = seen.find((o) => {
      if (o.legacy_ref === d.legacy_ref || !datesOverlap(me, o)) return false;
      const person = (me.sLeg && me.sLeg === o.sLeg) || (me.sPh && me.sPh === o.sPh), client = (me.cLeg && me.cLeg === o.cLeg) || (me.cPh && me.cPh === o.cPh);
      if (person && client) return true;
      return shiftsClash(me.shift, o.shift) && (person || (client && !o.position));
    });
    if (clash) {
      const samePerson = (me.sLeg && me.sLeg === clash.sLeg) || (me.sPh && me.sPh === clash.sPh);
      errors.push(`⚠ Row ${d.row}: not loaded — ${samePerson ? `${me.staff} already has ${clash.code} at ${clash.client}` : `${me.client} already has ${clash.code} with ${clash.staff}`} on an overlapping shift (${clash.start_date} → ${clash.end_date ?? 'ongoing'}). Duplicate duties are not allowed; end or replace the other duty first, then import again.`);
      continue;
    }
    seen.push(me);
    kept.push(d);
  }
  return kept;
}
