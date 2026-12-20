// Duty break ("family will look after the patient for 30 days"): the running duty stops the day before the break
// (its short last cycle is billed and paid by the morning job as for any stopped plan), and a continuation duty is
// created ON HOLD with the same client, staff, rates and plan. On the resume date the daily job activates it, so a
// fresh billing and salary cycle starts from that day. Nothing is billed or paid for the break.
import type { App } from '../lib/app';
import { UserError } from '../lib/app';
import { addDays, diffDays, dmy, today } from '../lib/util';
import { cycleStart } from './plans';
import { autoPresent, clearAutoAfter } from './autopresent';
import { dutyConflicts } from './dutyrules';

export async function pauseDuty(app: App, d: any, from: string, days: number, reason: string | null, staffLeave: boolean) {
  const t = today();
  if (d.status !== 'active') throw new UserError('Only a running duty can be paused.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from)) throw new UserError('Choose the first day the family looks after the patient.');
  if (!(days >= 1 && days <= 180)) throw new UserError('The break must be between 1 and 180 days.');
  if (from > addDays(t, 60)) throw new UserError('A break can be planned at most 60 days ahead.');
  if (from < d.start_date) throw new UserError('The break cannot start before the duty started.');
  const open = cycleStart(d, Number(d.renewed_cycles) + 1);
  if (from < open) throw new UserError(`Cycles up to ${dmy(addDays(open, -1))} are already billed. The break can start from ${dmy(open)}.`);
  const billed = await app.db.first<any>(`SELECT invoice_no, period_end FROM invoices WHERE assignment_id = ? AND status != 'cancelled' AND period_end >= ? ORDER BY period_end DESC LIMIT 1`, d.id, from);
  if (billed) throw new UserError(`Invoice ${billed.invoice_no} already covers up to ${dmy(billed.period_end)}. Cancel it first, or start the break after that date.`);
  const paid = await app.db.first<any>(`SELECT id, period_end FROM salaries WHERE assignment_id = ? AND status != 'cancelled' AND period_end >= ? LIMIT 1`, d.id, from);
  if (paid) throw new UserError(`A salary already covers up to ${dmy(paid.period_end)}. Cancel it first, or start the break after that date.`);
  if (d.end_date && d.end_date < from) throw new UserError(`This duty already ends on ${dmy(d.end_date)}, before the break.`);
  if (await app.db.value(`SELECT id FROM assignments WHERE paused_from_id = ? AND status = 'hold'`, d.id)) throw new UserError('A break is already planned for this duty.');

  const resume = addDays(from, days), last = addDays(from, -1);
  const why = reason || 'Family taking care';
  const span = `${dmy(from)} – ${dmy(addDays(resume, -1))}`;
  // 1. the running duty stops before the break (the morning job bills its short last cycle and closes it)
  await app.patch('assignments', d.id, {
    auto_renew: 0, end_date: last, stop_reason: `Break: ${why} (${span}); resumes ${dmy(resume)}`, stopped_by: app.user!.id, stopped_at: app.now(),
    notes: [d.notes, `Break planned on ${dmy(t)}: ${why}, ${span}.`].filter(Boolean).join(' '),
  }, d);
  if (last < t) await clearAutoAfter(app, d.id, last);
  // 2. the continuation waits on hold and starts with a fresh cycle on the resume date
  const code = await app.nextCode(d.entity_id, 'DT');
  const id = await app.insert('assignments', {
    entity_id: d.entity_id, branch_id: d.branch_id, duty_code: code, client_id: d.client_id, staff_member_id: d.staff_member_id,
    service_type: d.service_type, shift: d.shift, start_date: resume, end_date: d.end_date ? addDays(d.end_date, days) : null,
    cycle_days: d.cycle_days, client_rate: d.client_rate, staff_rate: d.staff_rate, billing_mode: d.billing_mode, plan_amount: d.plan_amount,
    plan_name: d.plan_name, care_json: d.care_json ?? null, incentive_pct: d.incentive_pct ?? null, client_cycle_basis: d.client_cycle_basis ?? 'service', auto_renew: d.auto_renew, position: d.position, scope: d.scope, status: 'hold', paused_from_id: d.id, resume_date: resume,
    pause_staff_leave: staffLeave ? 1 : 0, hold_reason: `Break: ${why} (${span}). Starts again on ${dmy(resume)}.`, created_by: app.user!.id,
    notes: `Continues ${d.duty_code} after the break.`,
  });
  if (staffLeave && from <= t) await setStaffLeave(app, d.staff_member_id);
  await app.alert('duty_break', `Duty break: ${d.client_name ?? d.duty_code} — family care ${span}`, {
    entity_id: d.entity_id, branch_id: d.branch_id, url: `/m/duties/${id}`, dedupe_key: `break-${d.id}`,
    body: `${d.duty_code} stops after ${dmy(last)}. ${code} starts on ${dmy(resume)} with a new cycle.`,
  });
  return { id, code, resume, last };
}

async function setStaffLeave(app: App, staffId: number) {
  // only when the staff member has no other running duty
  if (!(await app.db.value(`SELECT id FROM assignments WHERE staff_member_id = ? AND status = 'active' AND (end_date IS NULL OR end_date >= ?)`, staffId, today())))
    await app.db.run(`UPDATE staff_members SET status = 'leave', updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status IN ('available','on_duty')`, staffId);
}

/** Activate a duty on hold (office "Verified — activate", or the resume date of a break). */
export async function activateDuty(app: App, d: any, by: string) {
  const st = await app.db.find('staff_members', d.staff_member_id);
  if (st.approval && st.approval !== 'approved') throw new UserError(`${st.name} is not an approved staff member yet.`);
  if (st.status === 'inactive') throw new UserError(`${st.name} is inactive. Choose another staff member (Edit details) or make them active first.`);
  const problems = await dutyConflicts(app, { id: d.id, entity_id: d.entity_id, client_id: d.client_id, staff_member_id: d.staff_member_id, shift: d.shift, start_date: d.start_date, end_date: d.end_date, position: d.position }, d.paused_from_id ? [Number(d.paused_from_id)] : []);
  if (problems.length) throw new UserError(problems);
  await app.patch('assignments', d.id, { status: 'active', hold_reason: null, notes: [d.notes, `${by} on ${dmy(today())}.`].filter(Boolean).join(' ') }, d);
  if (st.status !== 'on_duty') await app.patch('staff_members', st.id, { status: 'on_duty' }, st);
  await autoPresent(app, { assignmentId: d.id });
}

/** Change when a paused duty starts again (earlier or later). On or before today it starts at once. */
export async function setResumeDate(app: App, d: any, date: string) {
  if (d.status !== 'hold' || !d.paused_from_id) throw new UserError('This duty is not on a break.');
  const old = await app.db.find('assignments', d.paused_from_id);
  const first = addDays(old.end_date ?? old.start_date, 1);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < first) throw new UserError(`Choose a date from ${dmy(first)} (the day after the duty stopped).`);
  if (date > addDays(today(), 180)) throw new UserError('Choose a date within the next 180 days.');
  const shift = diffDays(d.start_date, date);
  await app.patch('assignments', d.id, {
    start_date: date, resume_date: date, end_date: d.end_date ? addDays(d.end_date, shift) : null,
    hold_reason: String(d.hold_reason ?? '').replace(/Starts again on .*$/, `Starts again on ${dmy(date)}.`),
  }, d);
  if (date <= today()) {
    await activateDuty(app, { ...d, start_date: date, end_date: d.end_date ? addDays(d.end_date, shift) : null }, `Resumed after the break by ${app.user!.name}`);
    return `Duty started again from ${dmy(date)} with a new cycle.`;
  }
  return `The duty now starts again on ${dmy(date)}.`;
}

/** Cancel a planned break before it starts: the running duty carries on as before. */
export async function cancelPause(app: App, d: any) {
  if (d.status !== 'hold' || !d.paused_from_id) throw new UserError('This duty is not on a break.');
  const old = await app.db.find('assignments', d.paused_from_id);
  if (!old || old.status !== 'active') throw new UserError('The earlier duty is already closed and billed. Change the restart date instead.');
  await app.patch('assignments', old.id, { auto_renew: d.auto_renew, end_date: d.end_date ? addDays(d.end_date, -diffDays(addDays(old.end_date, 1), d.start_date)) : null, stop_reason: null, stopped_by: null, stopped_at: null }, old);
  await app.patch('assignments', d.id, { status: 'cancelled', hold_reason: 'Break cancelled', resume_date: null }, d);
  await autoPresent(app, { assignmentId: old.id });
  const st = await app.db.find('staff_members', old.staff_member_id);
  if (st && st.status === 'leave') await app.patch('staff_members', st.id, { status: 'on_duty' }, st);
  return old.id;
}

/** Daily job: start duties whose break is over; keep staff on leave during a break when asked. */
export async function resumeDue(app: App, t = today()) {
  const due = await app.db.all<any>(`SELECT a.*, c.name AS client_name, s.name AS staff_name FROM assignments a JOIN clients c ON c.id = a.client_id JOIN staff_members s ON s.id = a.staff_member_id
    WHERE a.status = 'hold' AND a.paused_from_id IS NOT NULL ORDER BY a.start_date LIMIT 200`);
  let started = 0;
  for (const d of due) {
    if (d.start_date > t) {
      const old = await app.db.find('assignments', d.paused_from_id);
      if (d.pause_staff_leave && old && (old.status !== 'active' || (old.end_date && old.end_date < t))) await setStaffLeave(app, d.staff_member_id);
      continue;
    }
    try {
      await activateDuty(app, d, 'Started again after the break (automatic)');
      started++;
      await app.alert('duty_resumed', `Duty started again: ${d.client_name} · ${d.staff_name}`, { entity_id: d.entity_id, branch_id: d.branch_id, url: `/m/duties/${d.id}`, dedupe_key: `resume-${d.id}` });
    } catch (e: any) {
      await app.alert('duty_resume_blocked', `Duty could not start after the break: ${d.client_name}`, {
        level: 'warning', entity_id: d.entity_id, branch_id: d.branch_id, url: `/m/duties/${d.id}`, dedupe_key: `resume-blocked-${d.id}-${t}`,
        body: `${d.duty_code}: ${Array.isArray(e?.messages) ? e.messages.join(' ') : e?.message ?? 'check the staff member'} Choose another staff member (Edit details) or change the restart date.`,
      });
    }
  }
  return `${started} duty(ies) restarted after a break`;
}
