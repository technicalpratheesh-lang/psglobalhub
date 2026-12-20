// Payment-collection reminders: 5 days and again 2 days before a client's invoice is made, the staff member on duty
// is reminded (staff app notice + a WhatsApp message in "Messages to send") to tell the family to keep the payment
// ready. One query for all duties; each reminder only once per cycle (dedupe key).
import type { App } from '../lib/app';
import { addDays, dmy, inr, today } from '../lib/util';
import { queueMessage } from './people';

const DAYS_BEFORE = [5, 2];

export async function collectReminders(app: App, on = today()) {
  const UPTO = `MIN(?1, COALESCE(t.end_date, ?1))`;
  const OPEN = `COALESCE(date((SELECT MAX(i.period_end) FROM invoices i WHERE i.assignment_id = t.id AND i.status != 'cancelled'), '+1 day'), COALESCE(t.bill_start_date, t.start_date))`;
  const CYC = `date(t.start_date, '+' || (MAX(0, CAST((julianday(${UPTO}) - julianday(t.start_date)) / t.cycle_days AS INTEGER)) * t.cycle_days) || ' days')`;
  const rows = await app.db.all<any>(`SELECT t.id, t.entity_id, t.branch_id, t.duty_code, t.client_id, t.cycle_days, t.client_rate, t.billing_mode, t.plan_amount, t.client_cycle_basis, t.end_date, t.auto_renew,
      c.name AS client_name, s.name AS staff_name, s.phone AS staff_phone, s.user_id AS staff_user, ${OPEN} AS open_start, ${CYC} AS cyc_start,
      (SELECT COALESCE(SUM(CASE a.status WHEN 'present' THEN 1 WHEN 'half_day' THEN 0.5 ELSE 0 END), 0) FROM attendances a WHERE a.assignment_id = t.id AND a.date >= ${OPEN} AND a.date <= ${UPTO}) AS served,
      (SELECT COALESCE(SUM(i.amount - i.paid_amount), 0) FROM invoices i WHERE i.client_id = t.client_id AND i.status IN ('issued','partly_paid','overdue')) AS due
    FROM assignments t JOIN clients c ON c.id = t.client_id JOIN staff_members s ON s.id = t.staff_member_id
    WHERE t.status = 'active' AND t.start_date <= ?1 AND COALESCE(t.legacy_ref, '') NOT LIKE 'TEST-%'`, on);
  let n = 0;
  for (const d of rows) {
    const svc = (d.client_cycle_basis ?? 'service') !== 'calendar';
    const billOn = svc ? addDays(on, Math.max(0, Number(d.cycle_days) - Number(d.served)) + 1) : addDays(d.cyc_start, Number(d.cycle_days));
    if (d.end_date && !d.auto_renew && d.end_date < addDays(billOn, -1)) continue; // duty ends before then: its own final bill
    const daysTo = Math.round((Date.parse(billOn) - Date.parse(on)) / 86400000);
    if (!DAYS_BEFORE.includes(daysTo)) continue;
    const fixed = d.billing_mode === 'fixed' && Number(d.plan_amount) > 0;
    const amount = fixed ? Number(d.plan_amount) : Number(d.cycle_days) * Number(d.client_rate);
    const due = Math.max(0, Number(d.due));
    const key = `collect-${d.id}-${svc ? d.open_start : d.cyc_start}-${daysTo}`;
    const text = `Reminder: the bill for ${d.client_name} will be made on ${dmy(billOn)} (about ${inr(amount)} for ${d.cycle_days} days${svc ? ' of service' : ''}).${due > 0 ? ` ${inr(due)} is still pending from earlier bills.` : ''} Please remind the family to keep the payment ready.`;
    await app.alert('collect_reminder', `Payment due soon: ${d.client_name} — bill on ${dmy(billOn)}`, {
      entity_id: d.entity_id, branch_id: d.branch_id, user_id: d.staff_user ?? null, url: d.staff_user ? '/field' : `/m/duties/${d.id}`, dedupe_key: key, body: text,
    });
    if (await queueMessage(app, { entity_id: d.entity_id, branch_id: d.branch_id, kind: 'collect_reminder', to_name: d.staff_name, to_phone: d.staff_phone, body: `Dear ${d.staff_name}, ${text}`, ref_type: 'duties', ref_id: d.id, dedupe_key: key })) n++;
  }
  return `${n} payment-collection reminder(s) for staff`;
}
