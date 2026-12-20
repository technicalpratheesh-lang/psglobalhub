// Client billing on SERVICE days: a client cycle is `cycle_days` (28) days of actual service. Days the staff member
// is on leave / absent (the family looked after the patient) do not count, so the cycle runs on until 28 service days
// are reached and the invoice is made the next morning. The next cycle starts the day after the last invoice.
// The staff salary keeps its calendar cycle (pay for the days worked). `assignments.client_cycle_basis`:
// 'service' (default) | 'calendar' (old behaviour: invoice every 28 calendar days).
import type { App } from '../lib/app';
import { addDays, diffDays, dmy, inr, round2, today } from '../lib/util';
import { billAnchor } from './payroll';
import { autoPresent } from './autopresent';

export const serviceBasis = (d: any) => (d?.client_cycle_basis ?? 'service') !== 'calendar';
const W: Record<string, number> = { present: 1, half_day: 0.5 };

/** First day of the client's open (not yet invoiced) cycle on this duty. */
export async function openStart(app: App, d: any): Promise<string> {
  const last = await app.db.value<string>(`SELECT MAX(period_end) FROM invoices WHERE assignment_id = ? AND status != 'cancelled'`, d.id);
  return last ? addDays(last, 1) : billAnchor(d);
}

export type SvcCycle = {
  start: string; end: string | null; need: number; served: number; servedSoFar: number; leaveDays: number;
  projected: boolean; complete: boolean; endedEarly: boolean; credit: number;
};

/** Walk the attendance from `start` until `need` service days are reached. Future days count as service (projection). */
export async function cycleFrom(app: App, d: any, start: string, on = today()): Promise<SvcCycle> {
  let need = Number(d.cycle_days) || 28, credit = 0;
  // client's cycle began on an earlier duty (billing date before this duty's start): days served there count
  if (start < d.start_date) {
    credit = Number((await app.db.value(`SELECT COALESCE(SUM(CASE a.status WHEN 'present' THEN 1 WHEN 'half_day' THEN 0.5 ELSE 0 END), 0) FROM attendances a JOIN assignments x ON x.id = a.assignment_id
      WHERE x.client_id = ? AND x.id != ? AND a.date BETWEEN ? AND ?`, d.client_id, d.id, start, addDays(d.start_date, -1))) ?? 0);
    need = Math.max(1, need - credit);
  }
  const from = start < d.start_date ? d.start_date : start;
  const horizon = addDays(from, need * 4 + 60);
  const rows = await app.db.all<any>('SELECT date, status FROM attendances WHERE assignment_id = ? AND date BETWEEN ? AND ?', d.id, from, horizon);
  const att = new Map(rows.map((r) => [r.date, r.status]));
  const running = d.status === 'active';
  let served = 0, soFar = 0, leave = 0, end: string | null = null, projected = false, endedEarly = false;
  for (let day = from; day <= horizon; day = addDays(day, 1)) {
    if (d.end_date && day > d.end_date) { endedEarly = true; end = d.end_date; break; }
    const st = att.get(day);
    let w = st ? (W[st] ?? 0) : 0;
    if (!st && day >= on && running) { w = 1; projected = true; } // not marked yet: counted as a service day
    if (st && w === 0) leave++;
    if (day < on || st) soFar += st ? (W[st] ?? 0) : 0;
    served += w;
    if (served >= need) { end = day; break; }
  }
  if (!end && endedEarly === false && d.end_date && d.end_date <= horizon) { end = d.end_date; endedEarly = true; }
  const complete = !!end && !projected && end < on;
  return { start, end, need, served: Math.min(served, need), servedSoFar: soFar, leaveDays: leave, projected, complete, endedEarly, credit };
}

/** Make the invoice for a service cycle (idempotent by period start). Fixed plans: the plan amount, pro-rated by
 *  service days when the duty ended early. */
export async function invoiceFor(app: App, d: any, c: SvcCycle, upTo?: string): Promise<number> {
  const existing = await app.db.value<number>(`SELECT id FROM invoices WHERE assignment_id = ? AND period_start = ? AND status != 'cancelled'`, d.id, c.start);
  if (existing) return existing;
  const end = upTo ?? c.end!;
  const from = c.start < d.start_date ? d.start_date : c.start;
  const days = Number((await app.db.value(`SELECT COALESCE(SUM(CASE status WHEN 'present' THEN 1 WHEN 'half_day' THEN 0.5 ELSE 0 END), 0) FROM attendances WHERE assignment_id = ? AND date BETWEEN ? AND ?`, d.id, from, end)) ?? 0);
  const leave = Number((await app.db.value(`SELECT COUNT(*) FROM attendances WHERE assignment_id = ? AND date BETWEEN ? AND ? AND status IN ('leave','absent')`, d.id, from, end)) ?? 0);
  const fixed = d.billing_mode === 'fixed' && Number(d.plan_amount) > 0;
  const full = Number(d.cycle_days) || 28;
  const counted = days + c.credit;
  const amount = fixed ? round2(Number(d.plan_amount) * Math.min(1, counted / full)) : round2(days * Number(d.client_rate));
  const note = [
    `${counted} of ${full} service days, ${dmy(c.start)} – ${dmy(end)}.`,
    leave ? `${leave} leave day(s) not counted — the cycle was extended.` : '',
    c.credit ? `${c.credit} day(s) were served on the earlier duty in this cycle.` : '',
    fixed ? `${d.plan_name ? d.plan_name + ' — ' : ''}fixed plan amount per ${full} service days${counted < full ? ` (pro-rated for ${counted} days)` : ''}.` : '',
  ].filter(Boolean).join(' ');
  return app.insert('invoices', {
    entity_id: d.entity_id, branch_id: d.branch_id, client_id: d.client_id, assignment_id: d.id,
    invoice_no: await app.nextCode(d.entity_id, 'INV'), period_start: c.start, period_end: end, days, rate: fixed ? Number(d.plan_amount) : d.client_rate,
    amount, due_on: addDays(end, 1), status: 'issued', notes: note,
  });
}

/** Daily job: invoice every finished service cycle (at most 3 per run). `final` = the duty has ended: bill the rest. */
export async function billServiceCycles(app: App, d: any, final: boolean, on = today()): Promise<number> {
  await autoPresent(app, { assignmentId: d.id });
  let n = 0;
  for (let i = 0; i < 3; i++) {
    const start = await openStart(app, d);
    if (start >= on || (d.end_date && start > d.end_date)) break;
    const c = await cycleFrom(app, d, start, on);
    if (c.complete && c.end) {
      if (!c.endedEarly || final) await bill(app, d, c, c.end);
      else break;
    } else if (final && d.end_date && d.end_date < on) {
      if (c.servedSoFar + c.credit > 0 || (d.billing_mode === 'fixed' && Number(d.plan_amount) > 0)) await bill(app, d, c, d.end_date);
      else break;
    } else break;
    n++;
  }
  return n;
}

async function bill(app: App, d: any, c: SvcCycle, end: string) {
  const inv = await app.db.find('invoices', await invoiceFor(app, d, c, end));
  await app.alert('client_billed', `Client billed: ${d.client_name ?? d.duty_code} — ${inr(inv?.amount)} for ${Number(inv?.days ?? 0)} service days`, {
    entity_id: d.entity_id, branch_id: d.branch_id, url: `/m/duties/${d.id}`, dedupe_key: `svcbill-${d.id}-${c.start}`,
    body: `${d.duty_code}: invoice ${inv?.invoice_no} for ${dmy(c.start)} – ${dmy(end)}${c.leaveDays ? ` (${c.leaveDays} leave day(s) not counted)` : ''}.`,
  });
}

/** For screens: the open client cycle and how many service days are left. */
export async function status(app: App, d: any, on = today()) {
  const start = await openStart(app, d);
  const c = await cycleFrom(app, d, start, on);
  const left = Math.max(0, c.need - c.servedSoFar);
  const dutyLeft = d.end_date && d.status === 'active' ? Math.max(0, diffDays(on, d.end_date) + 1) : null;
  return { ...c, left, billOn: c.end ? addDays(c.end, 1) : null, dutyLeft };
}
