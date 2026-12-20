// Care plans: every active duty repeats cycle after cycle until an admin stops it.
// The daily job (07:30 IST) bills each finished cycle (client invoice + draft salary), pushes a fixed end date
// forward when the plan auto-renews, and closes plans that were stopped.
import type { App } from '../lib/app';
import { addDays, diffDays, dmy, inr, today } from '../lib/util';
import * as Payroll from './payroll';
import * as Svc from './svccycle';

/** Number of whole cycles that ended on or before `upto` */
export function cyclesDone(d: { start_date: string; cycle_days: number }, upto: string): number {
  if (upto < d.start_date) return 0;
  return Math.floor((diffDays(d.start_date, upto) + 1) / d.cycle_days);
}

export const cycleStart = (d: { start_date: string; cycle_days: number }, n: number) => addDays(d.start_date, (n - 1) * d.cycle_days);

/** Bill one finished cycle. Both calls are idempotent: an invoice or salary made by hand is reused.
 *  A cycle with no attendance gets no salary (a ₹0 salary would only clutter Approvals). */
async function bill(app: App, d: any, start: string) {
  // separate billing date: the client is billed on its own cycle (billClientCycles), only the salary here
  // service-day billing (default) and a separate billing date bill the client on their own cycle; only the salary here
  const inv = Svc.serviceBasis(d) || Payroll.separateBilling(d) ? null : await Payroll.clientCycle(app, d.id, start);
  const worked = await Payroll.daysWorked(app, d.id, start, addDays(start, d.cycle_days - 1));
  const sal = worked > 0 || (await app.db.value(`SELECT id FROM salaries WHERE assignment_id = ? AND period_start = ? AND status != 'cancelled'`, d.id, start)) ? await Payroll.staffCycle(app, d.id, start) : null;
  const i = inv ? await app.db.find('invoices', inv) : null;
  const s = sal ? await app.db.find('salaries', sal) : null;
  return { invoice: i, salary: s };
}

/** Client invoices on the client's own billing cycle (duties with a separate billing date). Idempotent; the newest 3. */
async function billClientCycles(app: App, d: any, upto: string) {
  const a = Payroll.billAnchor(d);
  if (upto < a) return 0;
  const done = Math.floor((diffDays(a, upto) + 1) / d.cycle_days);
  let n = 0;
  for (let k = Math.max(1, done - 2); k <= done; k++) {
    const start = addDays(a, (k - 1) * d.cycle_days);
    if (addDays(start, d.cycle_days - 1) < d.start_date) continue; // cycle ended before this duty began
    if (await app.db.value(`SELECT id FROM invoices WHERE assignment_id = ? AND period_start = ? AND status != 'cancelled'`, d.id, start)) continue;
    if (await attendanceMissing(app, d, start < d.start_date ? d.start_date : start)) break;
    const inv = await app.db.find('invoices', await Payroll.clientCycle(app, d.id, start));
    n++;
    await app.alert('plan_cycle', `Client billed: ${d.client_name} — invoice ${inr(inv?.amount)}`, { entity_id: d.entity_id, branch_id: d.branch_id, url: `/m/duties/${d.id}`, dedupe_key: `planbill-${d.id}-${start}` });
  }
  return n;
}

/** Per-day plans are billed only once attendance for the cycle is marked; until then the office is reminded daily */
async function attendanceMissing(app: App, d: any, start: string) {
  if (d.billing_mode === 'fixed' && Number(d.plan_amount) > 0) return false;
  const end = addDays(start, d.cycle_days - 1);
  return !(await app.db.value('SELECT 1 FROM attendances WHERE assignment_id = ? AND date BETWEEN ? AND ? LIMIT 1', d.id, start, d.end_date && d.end_date < end ? d.end_date : end));
}

async function freeStaff(app: App, staffId: number) {
  if (!(await app.db.value(`SELECT id FROM assignments WHERE staff_member_id = ? AND status = 'active'`, staffId))) {
    await app.db.run(`UPDATE staff_members SET status = 'available' WHERE id = ? AND status = 'on_duty'`, staffId);
  }
}

export async function runPlans(app: App, t = today()) {
  const duties = await app.db.all(
    `SELECT a.*, c.name AS client_name, s.name AS staff_name FROM assignments a JOIN clients c ON c.id = a.client_id JOIN staff_members s ON s.id = a.staff_member_id
     WHERE a.status = 'active' AND a.start_date < ? AND COALESCE(a.legacy_ref, '') NOT LIKE 'TEST-%'`, t, // test duties never bill
  );
  const out = { billed: 0, renewed: 0, ended: 0 };
  for (const d of duties) {
    const yesterday = addDays(t, -1);
    const ended = d.end_date && d.end_date < t;
    const ends = ended && !d.auto_renew;

    // 1. Bill whole cycles that have finished (at most the 3 newest, so a long gap never floods the books)
    const done = cyclesDone(d, ends ? d.end_date : yesterday);
    let handled = d.renewed_cycles;
    for (let n = Math.max(d.renewed_cycles + 1, done - 2); n <= done; n++) {
      if (await attendanceMissing(app, d, cycleStart(d, n))) {
        await app.alert('plan_unmarked', `Cycle ${n} not billed: no attendance marked — ${d.client_name}`, {
          level: 'warning', entity_id: d.entity_id, branch_id: d.branch_id, url: `/m/duties/${d.id}`, dedupe_key: `unmarked-${d.id}-${n}`,
          body: `${d.duty_code} · ${d.staff_name}. Mark the attendance for this cycle; the invoice and salary are made the next morning.`,
        });
        break; // later cycles wait too, so cycles are always billed in order
      }
      const { invoice, salary } = await bill(app, d, cycleStart(d, n));
      handled = n;
      out.billed++;
      await app.alert('plan_cycle', `Cycle ${n} billed: ${d.client_name} — ${invoice ? `invoice ${inr(invoice.amount)}` : 'staff cycle'}${salary ? `, salary ${inr(salary.net)}` : ''}`, {
        entity_id: d.entity_id, branch_id: d.branch_id, url: `/m/duties/${d.id}`, dedupe_key: `plan-${d.id}-${n}`,
        body: `${d.duty_code}${d.plan_name ? ' · ' + d.plan_name : ''} · ${d.staff_name}. ${invoice ? `Invoice ${invoice.invoice_no} is issued` : 'The client is billed on its own billing date'}${salary ? '; the salary is a draft waiting for approval' : ''}.${d.auto_renew ? ' The next cycle has started automatically.' : ''}`,
      });
    }
    if (handled > d.renewed_cycles) await app.db.run('UPDATE assignments SET renewed_cycles = ? WHERE id = ?', handled, d.id);
    if (Svc.serviceBasis(d)) out.billed += await Svc.billServiceCycles(app, d, !!ends, t);
    else if (Payroll.separateBilling(d)) out.billed += await billClientCycles(app, d, ends ? d.end_date : yesterday);

    if (!ended) continue;
    if (d.auto_renew) {
      // 2. Fixed-term plan that auto-renews: push the end date forward one cycle at a time until it is in the future
      let end = d.end_date;
      while (end < t) end = addDays(end, d.cycle_days);
      await app.db.run('UPDATE assignments SET end_date = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', end, d.id);
      await app.audit('plan_renewed', 'assignments', d.id, { end_date: d.end_date }, { end_date: end }, d.entity_id);
      out.renewed++;
      await app.alert('plan_renewed', `Plan renewed: ${d.client_name} until ${dmy(end)}`, { entity_id: d.entity_id, branch_id: d.branch_id, url: `/m/duties/${d.id}`, dedupe_key: `renew-${d.id}-${end}` });
    } else {
      // 3. Stopped plan: bill the last (short) cycle, close the duty and free the nurse
      if (handled < done) continue; // an earlier cycle still waits for attendance
      const last = cycleStart(d, Math.floor(diffDays(d.start_date, d.end_date) / d.cycle_days) + 1);
      // calendar billing: the last invoice + salary; service-day billing: the client was billed above, only the salary here
      const done1 = Svc.serviceBasis(d)
        ? await app.db.value(`SELECT id FROM salaries WHERE assignment_id = ? AND period_start = ? AND status != 'cancelled'`, d.id, last)
        : await app.db.value(`SELECT id FROM invoices WHERE assignment_id = ? AND period_start = ? AND status != 'cancelled'`, d.id, last);
      if (last <= d.end_date && !done1) {
        if (await attendanceMissing(app, d, last)) {
          await app.alert('plan_unmarked', `Last cycle not billed: no attendance marked — ${d.client_name}`, { level: 'warning', entity_id: d.entity_id, branch_id: d.branch_id, url: `/m/duties/${d.id}`, dedupe_key: `unmarked-${d.id}-last` });
          continue;
        }
        await bill(app, d, last);
        out.billed++;
      }
      if (!Svc.serviceBasis(d) && Payroll.separateBilling(d)) {
        const [bs] = Payroll.billCycleFor(d, d.end_date);
        await Payroll.clientCycle(app, d.id, bs); // the client's last (short) billing cycle
      }
      await app.patch('assignments', d.id, { status: 'completed' }, d);
      await freeStaff(app, d.staff_member_id);
      out.ended++;
      await app.alert('exit_review', `Plan ended: ${d.client_name} — final review due`, {
        entity_id: d.entity_id, branch_id: d.branch_id, dedupe_key: `exit-${d.id}`,
        url: `/m/reviews/new?client_id=${d.client_id}&staff_member_id=${d.staff_member_id}&assignment_id=${d.id}&review_type=exit`,
      });
    }
  }
  return `plans: ${out.billed} cycle(s) billed, ${out.renewed} renewed, ${out.ended} ended`;
}

/** Stop or resume a plan from the duty page */
export async function setPlan(app: App, d: any, action: string, reason: string | null) {
  const t = today();
  if (action === 'resume') {
    if (d.status !== 'active') throw new Error('not active');
    await app.patch('assignments', d.id, { auto_renew: 1, end_date: null, stop_reason: null, stopped_by: null, stopped_at: null }, d);
    return 'Plan resumed — it repeats every cycle again.';
  }
  const stopFields = { auto_renew: 0, stop_reason: reason, stopped_by: app.user!.id, stopped_at: app.now() };
  if (action === 'stop_cycle_end') {
    const [, end] = Payroll.cycleFor(d, t < d.start_date ? d.start_date : t);
    await app.patch('assignments', d.id, { ...stopFields, end_date: end }, d);
    return `Plan will stop after the current cycle, on ${dmy(end)}. The last invoice and salary are made automatically.`;
  }
  // stop today
  await app.patch('assignments', d.id, { ...stopFields, end_date: t }, d);
  return 'Plan stopped today. The final invoice and salary are made automatically tomorrow morning.';
}
