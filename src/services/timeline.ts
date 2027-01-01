// The history of one record (and the entries linked to it): who entered it, who edited what and when,
// who checked and approved. Built from the audit log every write already goes through.
import type { App } from '../lib/app';
import { inr, label } from '../lib/util';
import { ROLES } from '../lib/config';

export type Subject = [table: string, id: number];
export type Change = { field: string; from: string | null; to: string | null };
export type Event = { at: string; who: string; role: string; what: string; subject: string; changes: Change[] };

const NAMES: Record<string, string> = {
  assignments: 'Duty', transactions: 'Receipt / payment', invoices: 'Invoice', salaries: 'Salary', attendances: 'Attendance',
  clients: 'Client', staff_members: 'Staff member', advances: 'Advance', staff_bills: 'Staff bill',
};
const CODE: Record<string, string> = { assignments: 'duty_code', transactions: 'voucher_no', invoices: 'invoice_no' };
const HIDE = /(^id$|_at$|_json$|_key$|token|password|^lat$|^lng$|_lat$|_lng$|_distance$|accuracy|^entity_id$|^created_by$|^split_group$|_hash$)/;
const MONEY = /(amount|rate|salary|paid|net|gross|price|balance|discount|incentive|allowance|deduction|recovered)/;
const USER_COLS = /^(approved_by|office_checked_by|reviewed_by|user_id|stopped_by)$/;
const REFS: [RegExp, string][] = [[/^client_id$/, 'clients'], [/^staff_member_id$/, 'staff_members'], [/^account_id$/, 'accounts'], [/^branch_id$/, 'branches']];

const parse = (s: string | null) => { try { return s ? (JSON.parse(s) as Record<string, any>) : null; } catch { return null; } };

function actionName(table: string, action: string, after: any): string {
  if (action === 'created') return table === 'attendances' ? 'Marked' : 'Entered';
  if (action === 'deleted') return 'Deleted';
  if (action === 'office_check') return 'Office checked';
  if (action === 'bulk_present') return 'Marked present in bulk';
  if (action === 'range_mark') return 'Marked a range of days';
  const status = after?.status;
  if (status && ['transactions', 'salaries'].includes(table))
    return ({ approved: 'Approved', rejected: 'Rejected', void: 'Cancelled (void)', paid: 'Paid', cancelled: 'Cancelled' } as Record<string, string>)[status] ?? 'Edited';
  if (after && 'office_checked_at' in after) return after.office_checked_at ? 'Office checked' : 'Office check removed';
  return 'Edited';
}

/** Events for these records, newest first. `records` supplies entry details for rows that predate the log (imports). */
export async function timeline(app: App, subjects: Subject[]): Promise<Event[]> {
  if (!subjects.length) return [];
  const key = JSON.stringify(subjects.map(([t, id]) => ({ t, id })));
  const tables = [...new Set(subjects.map(([t]) => t))];
  // the log and each table's own entry details in one round trip
  const [logs, ...perTable] = await Promise.all([
    app.db.all<any>(
      `SELECT l.*, u.name AS who, u.role AS who_role FROM json_each(?) s
       JOIN audit_logs l ON l.subject_type = json_extract(s.value, '$.t') AND l.subject_id = json_extract(s.value, '$.id')
       LEFT JOIN users u ON u.id = l.user_id ORDER BY l.id DESC LIMIT 300`, key),
    ...tables.map((table) => {
      const ids = subjects.filter(([t]) => t === table).map(([, id]) => id);
      const by = ['transactions', 'assignments'].includes(table) ? 'x.created_by' : 'NULL';
      return app.db.all<any>(
        `SELECT x.id, ${CODE[table] ? `x.${CODE[table]}` : table === 'attendances' ? 'x.date' : 'NULL'} AS code, x.created_at, u.name AS who, u.role AS who_role
         FROM ${table} x LEFT JOIN users u ON u.id = ${by} WHERE x.id IN (SELECT value FROM json_each(?))`, JSON.stringify(ids));
    }),
  ]);

  // records with no "created" line in the log: take the entry details from the record itself
  const logged = new Set(logs.filter((l) => l.action === 'created').map((l) => `${l.subject_type}:${l.subject_id}`));
  const codes = new Map<string, string>();
  const own: any[] = [];
  tables.forEach((table, i) => {
    for (const r of perTable[i]) {
      codes.set(`${table}:${r.id}`, r.code ?? '');
      if (!logged.has(`${table}:${r.id}`) && r.created_at && table !== 'attendances') own.push({ ...r, subject_type: table, subject_id: r.id, action: 'created' });
    }
  });

  const seeMoney = app.access.sees('money_rates');
  const parsed = [...logs, ...own].map((l) => ({ ...l, before: parse(l.before_json), after: parse(l.after_json) }));

  // turn ids into names, one query per table
  const want = new Map<string, Set<number>>();
  const add = (t: string, v: any) => { if (Number(v)) (want.get(t) ?? want.set(t, new Set()).get(t)!).add(Number(v)); };
  const refOf = (k: string) => (USER_COLS.test(k) ? 'users' : REFS.find(([re]) => re.test(k))?.[1]);
  for (const l of parsed) for (const o of [l.before, l.after]) for (const [k, v] of Object.entries(o ?? {})) { const t = refOf(k); if (t) add(t, v); }
  const names = new Map<string, string>();
  const lists = await Promise.all([...want].map(([t, ids]) => app.db.all<any>(`SELECT id, name FROM ${t} WHERE id IN (SELECT value FROM json_each(?))`, JSON.stringify([...ids])).then((rows) => [t, rows] as const)));
  for (const [t, rows] of lists) for (const r of rows) names.set(`${t}:${r.id}`, r.name);

  const show = (k: string, v: any): string | null => {
    if (v === null || v === undefined || v === '') return null;
    const t = refOf(k);
    if (t) return names.get(`${t}:${v}`) ?? String(v);
    if (MONEY.test(k) && typeof v === 'number') return inr(v);
    return String(v).slice(0, 120);
  };

  return parsed.map((l) => {
    const changes: Change[] = [];
    if (l.action !== 'deleted') for (const k of Object.keys(l.after ?? {})) {
      if (HIDE.test(k) || k === 'ids' || (!seeMoney && MONEY.test(k) && !['transactions', 'invoices'].includes(l.subject_type))) continue;
      const to = show(k, l.after[k]), from = l.action === 'created' ? null : show(k, l.before?.[k]);
      if (to === from) continue;
      // a new entry lists only its main details, not every column
      if (l.action === 'created' && !/^(amount|status|date|party_name|client_id|staff_member_id|start_date|end_date|client_rate|staff_rate|mode|reference)$/.test(k)) continue;
      changes.push({ field: label(k.replace(/_id$/, '')), from, to });
    }
    const code = codes.get(`${l.subject_type}:${l.subject_id}`);
    return {
      at: String(l.created_at), who: l.who ?? 'System', role: l.who_role ? ROLES[l.who_role] ?? l.who_role : '',
      what: actionName(l.subject_type, l.action, l.after), subject: `${NAMES[l.subject_type] ?? label(l.subject_type)}${code ? ` ${code}` : ''}`, changes,
    };
  }).sort((a, b) => b.at.localeCompare(a.at));
}

/** Everything that belongs to a duty: the duty, its attendance, invoices, the money received and the salaries */
export async function dutySubjects(app: App, dutyId: number): Promise<Subject[]> {
  const fin = app.can('finance') || app.can('care') || app.can('finance.check');
  const books = app.can('finance') || app.can('finance.check'); // receipt history carries amounts
  const pay = app.can('payroll') || app.can('finance');
  const [att, inv, tx, sal] = await Promise.all([
    app.db.all<any>('SELECT id FROM attendances WHERE assignment_id = ? ORDER BY id DESC LIMIT 120', dutyId),
    fin && app.access.sees('invoices') ? app.db.all<any>('SELECT id FROM invoices WHERE assignment_id = ?', dutyId) : [],
    books && app.access.sees('daybook') ? app.db.all<any>(`SELECT t.id FROM transactions t JOIN invoices i ON i.id = t.link_id WHERE t.link_type = 'invoice' AND i.assignment_id = ?`, dutyId) : [],
    pay && app.access.sees('salaries') ? app.db.all<any>('SELECT id FROM salaries WHERE assignment_id = ?', dutyId) : [],
  ]);
  const of = (t: string, rows: any[]): Subject[] => rows.map((r) => [t, r.id]);
  return [['assignments', dutyId], ...of('attendances', att), ...of('invoices', inv), ...of('transactions', tx), ...of('salaries', sal)];
}
