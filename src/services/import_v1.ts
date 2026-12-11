// History imports from the old systems:
//  • V1 duty review (duty-review-*.json)            → duties (assignments), creating missing clients by name
//  • V1 payment history (payment-history-*.json)    → client receipts (approved day-book entries) + salary history (read-only)
//  • DearCare Daybook backup (Services/Academy.json) → day-book payments, enquiries, professionals, organisation details
// Every row carries legacy_ref, so running the same file again skips what is already there.
import type { App } from '../lib/app';
import { addDays, phone10, today } from '../lib/util';

export type HistoryKind = 'duties' | 'v1_payments' | 'daybook';

/* ---------- detection & flattening (done once at upload) ---------- */

export function detectHistory(j: any): HistoryKind | null {
  if (j && typeof j === 'object' && !Array.isArray(j)) {
    if (j.format === 'dearcare-wing-v1') return 'daybook';
    if (typeof j.payload === 'string' && j.payload.includes('salaryGroups')) return 'v1_payments';
    if (j.salaryGroups && j.receipts) return 'v1_payments';
  }
  if (Array.isArray(j) && j[0] && 'sourceAssignmentId' in j[0]) return 'duties';
  return null;
}

/** Turn a file into a flat list of small rows ({ k: row kind, ... }). */
export function flattenHistory(kind: HistoryKind, j: any): any[] {
  if (kind === 'duties') {
    return (j as any[]).map((d) => ({
      k: 'duty', ref: String(d.sourceAssignmentId ?? d.id), nurse: String(d.nurseId ?? ''), client: d.clientName ?? '', group: d.payment?.['Group Name'] ?? '',
      phone: d.phone ?? '', start: d.startDate, end: d.endDate, s1: d.shiftStart, s2: d.shiftEnd, amount: d.payment?.Amount ?? '', issues: (d.issues ?? []).join('; '),
    }));
  }
  if (kind === 'v1_payments') {
    const p = typeof j.payload === 'string' ? JSON.parse(j.payload) : j;
    const cols: string[] = p.salaryColumns ?? [];
    const out: any[] = [];
    // receipts first (dated, small), then salaries
    const seen = new Map<string, number>();
    for (const r of p.receipts ?? []) {
      const base = [r.Date, r['Group Name'], r['Client Name'], r.Amount, r['Mode Of Payment']].join('|');
      const n = (seen.get(base) ?? 0) + 1;
      seen.set(base, n);
      out.push({ k: 'receipt', ref: `${base}|${n}`, date: r.Date, client: r['Client Name'] ?? '', group: r['Group Name'] ?? '', amount: r.Amount, mode: r['Mode Of Payment'] ?? '' });
    }
    const ids = new Set<string>();
    for (const g of Object.values<any[]>(p.salaryGroups ?? {})) {
      for (const raw of g) {
        const r = Array.isArray(raw) ? Object.fromEntries(cols.map((c, i) => [c, raw[i]])) : raw;
        if (!r.salary_payment_id || ids.has(String(r.salary_payment_id))) continue;
        ids.add(String(r.salary_payment_id));
        out.push({
          k: 'salary', ref: String(r.salary_payment_id), nurse: String(r.nurse_id), name: r.full_name, ps: r.pay_period_start, pe: r.pay_period_end,
          net: r.net_salary, gross: r.gross_salary, bonus: r.bonus, ded: r.deductions, st: r.payment_status, paid: r.paid_at, info: r.info,
        });
      }
    }
    return out;
  }
  // daybook
  const wing = j.wing === 'academy' ? 'academy' : 'services';
  return (j.records ?? []).map((r: any) => ({ k: `db_${r.kind}`, wing, ref: String(r.id), d: r.data, at: r.created_at }));
}

/* ---------- helpers ---------- */

const norm = (s: any) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const num = (v: any) => { const n = Number(String(v ?? '').replace(/[,₹\s]/g, '')); return Number.isFinite(n) ? n : 0; };
const isDate = (v: any) => /^\d{4}-\d{2}-\d{2}/.test(String(v ?? ''));
const title = (v: any) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s ? s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : null; };

function shiftOf(a: string, b: string) {
  const h1 = Number(String(a ?? '').slice(0, 2)), h2 = Number(String(b ?? '').slice(0, 2));
  if (!Number.isFinite(h1) || !Number.isFinite(h2)) return '24h';
  const len = ((h2 - h1 + 24) % 24) || 24;
  if (len >= 20) return '24h';
  return h1 >= 17 || h1 < 5 ? 'night_12h' : 'day_12h';
}

/** Bank/cash account from a free-text payment mode; created on first use */
function accountName(mode: string): { name: string; type: string; mode: string } {
  const m = mode.toLowerCase().replace(/[^a-z/ ]/g, ' ').replace(/\s+/g, ' ').trim();
  const upi = /upi|gpay|g ?pay|google|phonepe|paytm/.test(m) ? 'upi' : m.includes('cheque') ? 'cheque' : 'bank';
  const bank = (re: RegExp) => re.test(m);
  // typo-tolerant: "south imdian", "southj indian", "fedral", "fedaral"…
  if (bank(/s[a-z]{0,2}uth[a-z]? ?i[a-z]{1,2}d[a-z]*/) || /\bsib\b/.test(m)) return { name: 'South Indian Bank', type: 'bank', mode: m.includes('cash') ? 'cash' : upi };
  if (bank(/\biob\b|overseas/)) return { name: 'Indian Overseas Bank', type: 'bank', mode: upi };
  if (bank(/fed[a-z]{0,3}ral|federal/)) return { name: 'Federal Bank', type: 'bank', mode: upi };
  if (/^indian bank/.test(m)) return { name: 'Indian Bank', type: 'bank', mode: upi };
  if (m.includes('cash')) return { name: 'Cash in hand', type: 'cash', mode: 'cash' };
  return { name: 'Bank account', type: 'bank', mode: upi };
}

async function accounts(app: App, entityId: number) {
  const map = new Map<string, number>();
  for (const a of await app.db.all<any>('SELECT id, name FROM accounts WHERE entity_id = ?', entityId)) map.set(norm(a.name), a.id);
  return {
    async get(name: string, type: string, dry: boolean): Promise<number> {
      const k = norm(name);
      if (!map.has(k)) map.set(k, dry ? -1 : await app.db.insert('accounts', { entity_id: entityId, name, type, opening_balance: 0 }));
      return map.get(k)!;
    },
  };
}

type Stats = { created: number; updated: number; skipped: number; errors: string[] };

/* ---------- chunk import ---------- */

export async function importHistory(app: App, rows: any[], branch: { id: number; entity_id: number }, dry: boolean, offset: number): Promise<Stats> {
  const st: Stats = { created: 0, updated: 0, skipped: 0, errors: [] };
  const kinds = new Set(rows.map((r) => r.k));
  // legacy refs already imported (one query per table in this chunk)
  const refs = async (table: string, prefix: string) => {
    const list = rows.map((r) => prefix + r.ref);
    if (!list.length) return new Set<string>();
    const found = await app.db.all<any>(`SELECT legacy_ref FROM ${table} WHERE legacy_ref IN (SELECT value FROM json_each(?))`, JSON.stringify(list));
    return new Set(found.map((x) => x.legacy_ref));
  };
  const stmts: D1PreparedStatement[] = [];
  const now = app.now();

  /* ----- duties ----- */
  if (kinds.has('duty')) {
    const done = await refs('assignments', 'V1D:');
    const staff = new Map<string, any>();
    for (const s of await app.db.all<any>('SELECT id, legacy_id, daily_rate, branch_id FROM staff_members WHERE entity_id = ? AND legacy_id IS NOT NULL', branch.entity_id)) staff.set(s.legacy_id, s);
    const clients = new Map<string, number>();
    for (const c of await app.db.all<any>('SELECT id, name, patient_name FROM clients WHERE entity_id = ?', branch.entity_id)) {
      if (c.name) clients.set(norm(c.name), c.id);
      if (c.patient_name && !clients.has(norm(c.patient_name))) clients.set(norm(c.patient_name), c.id);
    }
    const todo = rows.filter((r) => r.k === 'duty');
    const fresh = todo.filter((r) => !done.has('V1D:' + r.ref));
    st.skipped += todo.length - fresh.length;
    const newClients: { key: string; name: string; phone: string }[] = [];
    for (const r of fresh) {
      const key = norm(r.client) || norm(r.group);
      if (key && !clients.has(key) && !clients.has(norm(r.group)) && !newClients.some((n) => n.key === key)) newClients.push({ key, name: title(r.group || r.client) ?? "Client", phone: phone10(r.phone) || "" });
    }
    if (!dry && newClients.length) {
      const codes = await app.reserveCodes(branch.entity_id, 'CL', newClients.length);
      const ins = newClients.map((n, i) => app.db.insertStmt('clients', { entity_id: branch.entity_id, branch_id: branch.id, client_code: codes[i], name: n.name, patient_name: null, status: 'active', source: 'V1 duty import', notes: 'Created from the V1 duty review — check details.' }));
      await app.db.batch(ins);
      for (const c of await app.db.all<any>(`SELECT id, name FROM clients WHERE client_code IN (SELECT value FROM json_each(?))`, JSON.stringify(codes))) clients.set(norm(c.name), c.id);
      for (const n of newClients) if (!clients.has(n.key)) clients.set(n.key, clients.get(norm(n.name))!);
    }
    const valid = fresh.filter((r, i) => {
      if (!norm(r.client) && !norm(r.group)) { st.errors.push(`Row ${offset + i + 1}: duty ${r.ref} has no client name`); st.skipped++; return false; }
      if (!staff.has(r.nurse)) { st.errors.push(`Row ${offset + rows.indexOf(r) + 1}: nurse ${r.nurse} not found — import staff first`); st.skipped++; return false; }
      if (!isDate(r.start)) { st.errors.push(`Row ${offset + i + 1}: no start date`); st.skipped++; return false; }
      return true;
    });
    const codes = !dry && valid.length ? await app.reserveCodes(branch.entity_id, 'DT', valid.length) : [];
    const t = today();
    valid.forEach((r, i) => {
      st.created++;
      if (dry) return;
      const s = staff.get(r.nurse);
      const clientId = clients.get(norm(r.client)) ?? clients.get(norm(r.group)) ?? clients.get(norm(r.group || r.client));
      const end = isDate(r.end) ? r.end.slice(0, 10) : null;
      const active = !end || end >= t;
      const days = end ? Math.max(1, Math.round((Date.parse(end) - Date.parse(r.start)) / 86400000) + 1) : 28;
      stmts.push(app.db.insertStmt('assignments', {
        entity_id: branch.entity_id, branch_id: s.branch_id ?? branch.id, duty_code: codes[i], client_id: clientId, staff_member_id: s.id,
        shift: shiftOf(r.s1, r.s2), start_date: r.start.slice(0, 10), end_date: end, cycle_days: days >= 20 && days <= 31 ? days : 28,
        client_rate: num(r.amount) ? Math.round(num(r.amount) / 28) : 0, staff_rate: s.daily_rate ?? 0,
        status: active ? 'active' : 'completed', legacy_ref: 'V1D:' + r.ref, created_by: app.user!.id,
        notes: ['Imported from V1 duty review.', r.issues ? `V1 review notes: ${r.issues}` : ''].filter(Boolean).join(' '),
      }));
      if (active) stmts.push(app.db.stmt(`UPDATE staff_members SET status = 'on_duty', updated_at = ? WHERE id = ?`, now, s.id));
    });
  }

  /* ----- V1 receipts → approved day-book entries ----- */
  if (kinds.has('receipt')) {
    const done = await refs('transactions', 'V1R:');
    const acc = await accounts(app, branch.entity_id);
    const clients = new Map<string, number>();
    for (const c of await app.db.all<any>('SELECT id, name, patient_name FROM clients WHERE entity_id = ?', branch.entity_id)) {
      clients.set(norm(c.name), c.id);
      if (c.patient_name) clients.set(norm(c.patient_name), c.id);
    }
    const todo = rows.filter((r) => r.k === 'receipt');
    const fresh = todo.filter((r) => !done.has('V1R:' + r.ref) && num(r.amount) > 0 && isDate(r.date));
    st.skipped += todo.length - fresh.length;
    const codes = !dry && fresh.length ? await app.reserveCodes(branch.entity_id, 'V1RV', fresh.length) : [];
    for (const [i, r] of fresh.entries()) {
      st.created++;
      const a = accountName(String(r.mode));
      const accountId = await acc.get(a.name, a.type, dry);
      if (dry) continue;
      const party = title(r.group || r.client);
      stmts.push(app.db.insertStmt('transactions', {
        entity_id: branch.entity_id, branch_id: branch.id, account_id: accountId, voucher_no: codes[i], date: r.date.slice(0, 10), direction: 'in', category: 'client_receipt',
        amount: num(r.amount), mode: a.mode, party_name: party, party_type: 'client', party_id: clients.get(norm(r.client)) ?? clients.get(norm(r.group)) ?? null,
        description: `V1 receipt (${r.mode})`, status: 'approved', created_by: app.user!.id, approved_by: app.user!.id, approved_at: now, legacy_ref: 'V1R:' + r.ref,
      }));
    }
  }

  /* ----- V1 salary history → read-only salary records ----- */
  if (kinds.has('salary')) {
    const done = await refs('salaries', 'V1S:');
    const staff = new Map<string, any>();
    for (const s of await app.db.all<any>('SELECT id, legacy_id, name, branch_id, daily_rate FROM staff_members WHERE entity_id = ? AND legacy_id IS NOT NULL', branch.entity_id)) staff.set(s.legacy_id, s);
    const todo = rows.filter((r) => r.k === 'salary');
    const fresh = todo.filter((r) => !done.has('V1S:' + r.ref));
    st.skipped += todo.length - fresh.length;
    const latestRate = new Map<number, [string, number]>();
    for (const r of fresh) {
      const s = staff.get(r.nurse);
      if (!s) { st.skipped++; if (st.errors.length < 20) st.errors.push(`Salary ${r.ref}: nurse ${r.nurse} not found — import staff first`); continue; }
      if (!isDate(r.ps) || !isDate(r.pe)) { st.skipped++; continue; }
      st.created++;
      const m = String(r.info ?? '').match(/(\d+(?:\.\d+)?)\s*(?:working\s*)?days?\s*at\s*salary\s*(\d+(?:\.\d+)?)/i);
      const units = m ? Number(m[1]) : 0, rate = m ? Number(m[2]) : 0;
      if (rate && (!latestRate.has(s.id) || latestRate.get(s.id)![0] < r.pe)) latestRate.set(s.id, [r.pe, rate]);
      if (dry) continue;
      const net = num(r.net), bonus = num(r.bonus), ded = num(r.ded);
      stmts.push(app.db.insertStmt('salaries', {
        entity_id: branch.entity_id, branch_id: s.branch_id ?? branch.id, payee_type: 'staff', payee_id: s.id, payee_name: s.name,
        period_start: r.ps.slice(0, 10), period_end: r.pe.slice(0, 10), due_on: r.pe.slice(0, 10), units, unit_label: 'days', rate,
        gross: num(r.gross) || net - bonus + ded, allowances: bonus, other_deduction: ded, net,
        status: 'history', breakdown: `V1 status: ${r.st}${r.paid ? `, paid ${String(r.paid).slice(0, 10)}` : ''}. ${r.info ?? ''}`.slice(0, 1000), legacy_ref: 'V1S:' + r.ref,
      }));
    }
    if (!dry) for (const [sid, [, rate]] of latestRate) {
      stmts.push(app.db.stmt('UPDATE staff_members SET daily_rate = COALESCE(daily_rate, ?), updated_at = ? WHERE id = ?', rate, now, sid));
      stmts.push(app.db.stmt(`UPDATE assignments SET staff_rate = ? WHERE staff_member_id = ? AND staff_rate = 0 AND legacy_ref LIKE 'V1D:%'`, rate, sid));
    }
  }

  /* ----- DearCare Daybook ----- */
  const dbRows = rows.filter((r) => String(r.k).startsWith('db_'));
  if (dbRows.length) {
    const wingEntity = async (wing: string) => {
      const e = await app.db.first<any>(`SELECT e.id, (SELECT id FROM branches b WHERE b.entity_id = e.id ORDER BY id LIMIT 1) AS branch_id FROM entities e WHERE e.kind = ? ORDER BY e.id LIMIT 1`, wing === 'academy' ? 'academy' : 'services');
      return e ?? { id: branch.entity_id, branch_id: branch.id };
    };
    const ent = await wingEntity(dbRows[0].wing);
    const doneTx = await refs('transactions', 'DB:');
    const doneEnq = await refs('enquiries', 'DB:');
    const acc = await accounts(app, ent.id);
    for (const r of dbRows) {
      const d = r.d ?? {};
      if (r.k === 'db_payments') {
        if (doneTx.has('DB:' + r.ref)) { st.skipped++; continue; }
        const amount = num(d.totals?.paid ?? d.amount);
        if (!amount || !isDate(d.date)) { st.skipped++; continue; }
        const dir = /paid|out|expense|debit/i.test(d.direction ?? '') ? 'out' : 'in';
        const cat = dir === 'out'
          ? (/salary/i.test(d.category) ? 'staff_salary' : /daily/i.test(d.category) ? 'field_allowance' : /office/i.test(d.category) ? 'office_expense' : /travel/i.test(d.category) ? 'travel' : /rent/i.test(d.category) ? 'rent' : /market|ads?\b/i.test(d.category) ? 'marketing' : 'other_expense')
          : (/fee|course/i.test(d.category) ? 'course_fee' : /client|service|receipt/i.test(d.category) ? 'client_receipt' : 'other_income');
        const a = d.paymentAccount ? { ...accountName(d.paymentAccount), name: String(d.paymentAccount).slice(0, 60) } : accountName(d.method ?? '');
        const accountId = await acc.get(a.name, a.type, dry);
        st.created++;
        if (dry) continue;
        const v = await app.nextCode(ent.id, dir === 'in' ? 'RV' : 'PV', true);
        stmts.push(app.db.insertStmt('transactions', {
          entity_id: ent.id, branch_id: ent.branch_id, account_id: accountId, voucher_no: v, date: d.date.slice(0, 10), direction: dir, category: cat, amount,
          mode: /google|g\.? ?pay|upi|phonepe/i.test(d.method ?? '') ? 'upi' : /cash/i.test(d.method ?? '') ? 'cash' : 'bank', reference: d.reference || null, party_name: title(d.name),
          description: [d.category, d.description, d.notes, d.servicePeriod].filter(Boolean).join(' · ').slice(0, 500) || 'Daybook entry',
          status: 'approved', created_by: app.user!.id, approved_by: app.user!.id, approved_at: now, legacy_ref: 'DB:' + r.ref,
        }));
      } else if (r.k === 'db_enquiries') {
        if (d.isTest || /test/i.test(d.status ?? '')) { st.skipped++; continue; }
        if (doneEnq.has('DB:' + r.ref)) { st.skipped++; continue; }
        const phone = phone10(d.phone);
        if (!d.name || !phone) { st.skipped++; continue; }
        st.created++;
        if (dry) continue;
        const status = /convert|joined|admit/i.test(d.status) ? 'converted' : /lost|closed|not/i.test(d.status) ? 'lost' : /follow/i.test(d.status) ? 'follow_up' : /contact|called/i.test(d.status) ? 'contacted' : 'new';
        stmts.push(app.db.insertStmt('enquiries', {
          entity_id: ent.id, branch_id: ent.branch_id, enquiry_code: await app.nextCode(ent.id, 'EQ'), name: title(d.name), phone, location: title(d.location),
          interest: /academy|training|course/i.test(d.interest ?? '') ? 'academy_course' : /job|work/i.test(d.interest ?? '') ? 'staff_job' : 'care_service',
          source: String(d.source ?? '').toLowerCase().replace(/\s+/g, '_').slice(0, 30) || 'other', campaign: d.campaign || null, status,
          follow_up_on: isDate(d.callback) ? d.callback.slice(0, 10) : null, notes: [d.notes, d.content].filter(Boolean).join('\n') || null, legacy_ref: 'DB:' + r.ref, created_by: app.user!.id,
        }));
      } else if (r.k === 'db_professionals') {
        const phone = phone10(d.phone);
        const exists = await app.db.value('SELECT id FROM staff_members WHERE entity_id = ? AND (legacy_id = ? OR (phone = ? AND phone != \'\'))', ent.id, 'DB:' + r.ref, phone);
        if (exists || !d.name) { st.skipped++; continue; }
        st.created++;
        if (dry) continue;
        stmts.push(app.db.insertStmt('staff_members', {
          entity_id: ent.id, branch_id: ent.branch_id, staff_code: await app.nextCode(ent.id, 'ST'), legacy_id: 'DB:' + r.ref, name: title(d.name), phone: phone || null,
          designation: d.designation || 'Care professional', languages: d.languages || null, experience_years: Number.parseInt(d.experience) || null, skills: d.skills || null,
          address: d.address || null, home_area: d.localArea || d.dutyLocalArea || null, district: d.dutyDistrict || null, daily_rate: num(d.rate) || null,
          verification: /verified/i.test(d.verification ?? '') && !/pending/i.test(d.verification ?? '') ? 'verified' : 'pending', status: 'available',
          joined_on: isDate(d.joiningDate) ? d.joiningDate.slice(0, 10) : null, notes: ['Imported from DearCare Daybook.', d.notes, d.qualification ? `Qualification: ${d.qualification}` : ''].filter(Boolean).join(' '),
        }));
      } else if (r.k === 'db_organisation') {
        st.updated++;
        if (dry) continue;
        stmts.push(app.db.stmt(`UPDATE entities SET legal_name = COALESCE(NULLIF(legal_name,''), ?), address = COALESCE(NULLIF(address,''), ?), phone = COALESCE(NULLIF(phone,''), ?), gstin = COALESCE(NULLIF(gstin,''), ?), updated_at = ? WHERE id = ?`,
          d.legalName || null, d.address || null, d.phone || null, d.gstConfirmed ? d.gstin || null : null, now, ent.id));
      } else st.skipped++;
    }
  }

  for (let i = 0; i < stmts.length; i += 90) await app.db.batch(stmts.slice(i, i + 90));
  return st;
}

export const HISTORY_LABEL: Record<HistoryKind, string> = {
  duties: 'V1 duties', v1_payments: 'V1 receipts + salary history', daybook: 'DearCare Daybook backup',
};

/** Read the JSON files inside a .tar.gz backup (DearCare Daybook) */
export async function jsonFromTarGz(bytes: ArrayBuffer): Promise<any[]> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const tar = new Uint8Array(await new Response(stream).arrayBuffer());
  const out: any[] = [];
  const dec = new TextDecoder();
  for (let p = 0; p + 512 <= tar.length;) {
    const name = dec.decode(tar.subarray(p, p + 100)).replace(/\0.*$/s, '');
    if (!name) break;
    const size = parseInt(dec.decode(tar.subarray(p + 124, p + 136)).replace(/\0.*$/s, '').trim() || '0', 8);
    const type = String.fromCharCode(tar[p + 156] || 48);
    const body = tar.subarray(p + 512, p + 512 + size);
    if ((type === '0' || type === '\0') && name.toLowerCase().endsWith('.json')) {
      try { out.push(JSON.parse(dec.decode(body))); } catch { /* not JSON */ }
    }
    p += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}
void addDays;
