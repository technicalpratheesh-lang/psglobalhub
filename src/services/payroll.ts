import { autoPresent } from './autopresent';
// Duty cycles, nurse salaries, client invoices and faculty payroll.
import type { App } from '../lib/app';
import { addDays, diffDays, inr, label, minDate, monthEnd, monthStart, round2 } from '../lib/util';

/** [start, end, number] of the duty cycle containing `date` (cycles of cycle_days from start_date) */
export function cycleFor(duty: { start_date: string; cycle_days: number }, date: string): [string, string, number] {
  const n = Math.max(0, Math.floor(diffDays(duty.start_date, date) / duty.cycle_days));
  const s = addDays(duty.start_date, n * duty.cycle_days);
  return [s, addDays(s, duty.cycle_days - 1), n + 1];
}

/** Present = 1, half day = 0.5 */
export async function daysWorked(app: App, dutyId: number, from: string, to: string): Promise<number> {
  const v = await app.db.value<number>(
    `SELECT COALESCE(SUM(CASE status WHEN 'present' THEN 1 WHEN 'half_day' THEN 0.5 ELSE 0 END), 0) FROM attendances WHERE assignment_id = ? AND date BETWEEN ? AND ?`,
    dutyId, from, to,
  );
  return Number(v ?? 0);
}

export async function advanceBalance(app: App, type: string, id: number): Promise<number> {
  return Number((await app.db.value(`SELECT COALESCE(SUM(amount - recovered), 0) FROM advances WHERE payee_type = ? AND payee_id = ?`, type, id)) ?? 0);
}

function cycleEnd(duty: any, start: string) {
  const end = addDays(start, duty.cycle_days - 1);
  return duty.end_date ? minDate(end, duty.end_date) : end; // partial last cycle when the duty ended early
}

/** Salary for one cycle (payable the day after it ends). Returns the salary id (existing one if already made). */
export async function staffCycle(app: App, dutyId: number, start: string): Promise<number> {
  await autoPresent(app, { assignmentId: dutyId });
  const duty = await app.db.first('SELECT a.*, c.name AS client_name, s.name AS staff_name FROM assignments a JOIN clients c ON c.id = a.client_id JOIN staff_members s ON s.id = a.staff_member_id WHERE a.id = ?', dutyId);
  const existing = await app.db.value<number>(`SELECT id FROM salaries WHERE assignment_id = ? AND period_start = ? AND status != 'cancelled'`, dutyId, start);
  if (existing) return existing;
  const end = cycleEnd(duty, start);
  const days = await daysWorked(app, dutyId, start, end);
  const gross = round2(days * Number(duty.staff_rate));
  const adv = Math.min(await advanceBalance(app, 'staff', duty.staff_member_id), gross);
  return app.insert('salaries', {
    entity_id: duty.entity_id, branch_id: duty.branch_id, payee_type: 'staff', payee_id: duty.staff_member_id, payee_name: duty.staff_name,
    assignment_id: duty.id, period_start: start, period_end: end, due_on: addDays(end, 1), units: days, unit_label: 'days',
    rate: duty.staff_rate, gross, advance_deduction: adv, net: round2(gross - adv),
    breakdown: `${duty.duty_code} at ${duty.client_name}: ${days} day(s) × ${inr(duty.staff_rate)}${adv > 0 ? `; advance recovery ${inr(adv)}` : ''}`,
  });
}

/** Client invoice for the same cycle */
export async function clientCycle(app: App, dutyId: number, start: string): Promise<number> {
  await autoPresent(app, { assignmentId: dutyId });
  const duty = await app.db.find('assignments', dutyId);
  const existing = await app.db.value<number>(`SELECT id FROM invoices WHERE assignment_id = ? AND period_start = ? AND status != 'cancelled'`, dutyId, start);
  if (existing) return existing;
  const end = cycleEnd(duty, start);
  const days = await daysWorked(app, dutyId, start, end);
  // Fixed plan: the agreed amount per cycle (pro-rated for a shorter last cycle), whatever the attendance
  const fixed = duty.billing_mode === 'fixed' && Number(duty.plan_amount) > 0;
  const covered = diffDays(start, end) + 1;
  const amount = fixed ? round2(Number(duty.plan_amount) * Math.min(1, covered / duty.cycle_days)) : round2(days * Number(duty.client_rate));
  return app.insert('invoices', {
    entity_id: duty.entity_id, branch_id: duty.branch_id, client_id: duty.client_id, assignment_id: duty.id,
    invoice_no: await app.nextCode(duty.entity_id, 'INV'), period_start: start, period_end: end, days, rate: fixed ? Number(duty.plan_amount) : duty.client_rate,
    amount, due_on: addDays(end, 1), status: 'issued',
    notes: fixed ? `${duty.plan_name ? duty.plan_name + ' — ' : ''}fixed plan amount per ${duty.cycle_days}-day cycle${covered < duty.cycle_days ? ` (pro-rated for ${covered} days)` : ''}` : null,
  });
}

/** Cost of one teaching session by the faculty's pay basis */
export async function sessionCost(app: App, s: { faculty_id: number; date: string; hours: number; pay_type?: string; rate?: number }): Promise<number> {
  const f = s.pay_type ? s : await app.db.find('faculties', s.faculty_id);
  if (!f) return 0;
  if (f.pay_type === 'per_hour') return Number(s.hours) * Number(f.rate);
  if (f.pay_type === 'per_session') return Number(f.rate);
  const n = (await app.db.value<number>('SELECT COUNT(*) FROM faculty_sessions WHERE faculty_id = ? AND date BETWEEN ? AND ?', s.faculty_id, monthStart(s.date), monthEnd(s.date))) ?? 1;
  return Number(f.rate) / Math.max(1, n); // monthly pay shared across that month's sessions
}

/** Monthly faculty payroll from the teaching log. Returns salary id or null when nothing to pay. */
export async function facultyMonth(app: App, facultyId: number, month: string): Promise<number | null> {
  const f = await app.db.find('faculties', facultyId);
  const start = monthStart(month);
  const end = monthEnd(month);
  if (await app.db.value(`SELECT id FROM salaries WHERE payee_type = 'faculty' AND payee_id = ? AND period_start = ? AND status != 'cancelled'`, f.id, start)) return null;
  const sessions = await app.db.all(
    'SELECT fs.*, b.batch_code FROM faculty_sessions fs JOIN batches b ON b.id = fs.batch_id WHERE fs.faculty_id = ? AND fs.salary_id IS NULL AND fs.date BETWEEN ? AND ?', f.id, start, end,
  );
  let units: number; let unitLabel: string; let gross: number;
  if (f.pay_type === 'monthly') { units = 1; unitLabel = 'month'; gross = Number(f.rate); }
  else if (f.pay_type === 'per_hour') { units = sessions.reduce((s, x) => s + Number(x.hours), 0); unitLabel = 'hours'; gross = round2(units * Number(f.rate)); }
  else { units = sessions.length; unitLabel = 'sessions'; gross = round2(units * Number(f.rate)); }
  if (gross <= 0) return null;
  const adv = Math.min(await advanceBalance(app, 'faculty', f.id), gross);
  const byBatch = new Map<string, { n: number; h: number }>();
  for (const s of sessions) {
    const k = byBatch.get(s.batch_code) ?? { n: 0, h: 0 };
    k.n++; k.h += Number(s.hours);
    byBatch.set(s.batch_code, k);
  }
  const id = await app.insert('salaries', {
    entity_id: f.entity_id, branch_id: f.branch_id, payee_type: 'faculty', payee_id: f.id, payee_name: f.name,
    period_start: start, period_end: end, due_on: addDays(end, 5), units, unit_label: unitLabel, rate: f.rate, gross,
    advance_deduction: adv, net: round2(gross - adv),
    breakdown: [...byBatch].map(([b, v]) => `${b}: ${v.n} session(s), ${v.h} h`).join('\n') || label(f.pay_type),
  });
  if (sessions.length) await app.db.run(`UPDATE faculty_sessions SET salary_id = ? WHERE id IN (${sessions.map(() => '?').join(',')})`, id, ...sessions.map((s) => s.id));
  return id;
}
