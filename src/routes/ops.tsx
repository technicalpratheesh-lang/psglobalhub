// Care-operations actions: enquiry conversion, duty close/attendance, cycles, receipts, reception actions, logins, prints.
import { AUTO_NOTE, autoPresent, clearAutoAfter } from '../services/autopresent';
import { t } from '../i18n';
import { router, need, auth, form, num, str, forbid, notFound } from './_shared';
import { page } from '../lib/render';
import { UserError } from '../lib/app';
import { REGISTRY } from '../crud/registry';
import { findScoped } from '../crud/engine';
import { hashPassword } from '../lib/auth';
import { ALL_CATEGORIES, SERVICE_TYPES } from '../lib/config';
import { addDays, dmy, inr, label, maxDate, minDate, phone10, timeIst, today } from '../lib/util';
import { PrintLayout } from '../views/layout';
import { Badge } from '../views/ui';
import { cycleFor } from '../services/payroll';
import * as Payroll from '../services/payroll';
import * as Ledger from '../services/ledger';
import { setPlan } from '../services/plans';

const r = router();
const get = async (c: any, slug: string, id: string) => {
  const row = await findScoped(c.get('app'), REGISTRY[slug], id);
  if (!row) throw notFound();
  return row;
};

/* ---------- Enquiries ---------- */
r.post('/enquiries/:id/convert/:to', need('care'), async (c) => {
  const app = c.get('app');
  const e = await get(c, 'enquiries', c.req.param('id'));
  const to = c.req.param('to');
  const common = { entity_id: e.entity_id, branch_id: e.branch_id };
  let target: [string, number];
  if (to === 'client') {
    const id = await app.insert('clients', { ...common, client_code: await app.nextCode(e.entity_id, 'CL'), name: e.name, phone: e.phone, location: e.location, service_type: e.service_type, source: e.source, notes: e.notes });
    await app.patch('enquiries', e.id, { status: 'converted', client_id: id }, e);
    target = ['clients', id];
  } else if (to === 'staff') {
    const id = await app.insert('staff_members', { ...common, staff_code: await app.nextCode(e.entity_id, 'ST'), name: e.name, phone: e.phone, home_area: e.location, notes: e.notes });
    await app.patch('enquiries', e.id, { status: 'converted' }, e);
    target = ['staff', id];
  } else if (to === 'student') {
    const academy = app.access.allEntities.find((x) => x.kind === 'academy');
    if (!academy || !app.can('academy')) throw forbid('No access to the academy.');
    const branch = app.access.allBranches.find((b) => b.entity_id === academy.id);
    const id = await app.insert('students', { entity_id: academy.id, branch_id: branch?.id ?? null, student_code: await app.nextCode(academy.id, 'SD'), name: e.name, phone: e.phone, district: e.location, enquiry_id: e.id, notes: e.notes });
    await app.patch('enquiries', e.id, { status: 'converted' }, e);
    target = ['students', id];
  } else throw notFound();
  const path = `/m/${target[0]}/${target[1]}`;
  // a student belongs to DearCare Academy's books: open it in that workspace
  const academy = app.access.allEntities.find((x) => x.kind === 'academy');
  const go = target[0] === 'students' && academy && academy.id !== app.access.workspace?.id ? `/workspace/${academy.id}?to=${encodeURIComponent(path)}` : path;
  return app.back({ ok: 'Enquiry converted. Complete the remaining details.' }, go);
});

/* ---------- Duties ---------- */
r.post('/duties/:id/close', need('care'), async (c) => {
  const app = c.get('app');
  const d = await get(c, 'duties', c.req.param('id'));
  await app.patch('assignments', d.id, { status: 'completed', end_date: today() }, d);
  if (!(await app.db.value(`SELECT id FROM assignments WHERE staff_member_id = ? AND status = 'active'`, d.staff_member_id))) await app.db.run(`UPDATE staff_members SET status = 'available' WHERE id = ?`, d.staff_member_id);
  await app.alert('exit_review', `Final review due: ${d.client_name}`, { entity_id: d.entity_id, branch_id: d.branch_id, dedupe_key: `exit-${d.id}`, url: `/m/reviews/new?client_id=${d.client_id}&staff_member_id=${d.staff_member_id}&assignment_id=${d.id}&review_type=exit` });
  return app.back({ ok: 'Duty closed. Generate the last cycle salary and invoice below.' });
});

/** End a running duty: "stop" (planned end) or "emergency_exit" (staff left suddenly). Days after the last day lose
 *  their automatic present mark; the office can go straight on to a replacement. */
r.post('/duties/:id/end', need('care'), async (c) => {
  const app = c.get('app');
  const d = await get(c, 'duties', c.req.param('id'));
  if (d.status !== 'active') throw new UserError('This duty is no longer active.');
  const f = await form(c);
  const kind = String(f.get('kind') ?? '');
  if (!['stop', 'emergency_exit'].includes(kind)) throw new UserError('Choose Stop or Emergency exit.');
  const last = String(f.get('last_day') ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(last) || last > today()) throw new UserError('Choose the last day worked (today or earlier).');
  if (last < addDays(d.start_date, -1)) throw new UserError('The last day cannot be before the duty started.');
  const reason = str(f.get('reason'));
  if (kind === 'emergency_exit' && !reason) throw new UserError('Write what happened (reason for the emergency exit).');
  const label = kind === 'emergency_exit' ? 'Emergency exit' : 'Stopped';
  await app.patch('assignments', d.id, {
    status: 'completed', end_date: last, auto_renew: 0, stop_reason: `${label}${reason ? ': ' + reason : ''}`, stopped_by: app.user!.id, stopped_at: app.now(),
    notes: `${d.notes ? d.notes + ' ' : ''}${label} on ${dmy(today())}, last day ${dmy(last)}${reason ? ' — ' + reason : ''}.`,
  }, d);
  await clearAutoAfter(app, d.id, last);
  if (!(await app.db.value(`SELECT id FROM assignments WHERE staff_member_id = ? AND status = 'active'`, d.staff_member_id))) await app.db.run(`UPDATE staff_members SET status = 'available' WHERE id = ?`, d.staff_member_id);
  await app.alert('exit_review', `${label}: ${d.client_name} · ${d.staff_name}`, { level: kind === 'emergency_exit' ? 'critical' : 'info', entity_id: d.entity_id, branch_id: d.branch_id, dedupe_key: `exit-${d.id}`, url: `/m/duties/${d.id}` });
  if (kind === 'emergency_exit' && f.get('replace')) {
    const carry = new URLSearchParams({ client_id: String(d.client_id), client_rate: String(d.client_rate), staff_rate: String(d.staff_rate), shift: d.shift, cycle_days: String(d.cycle_days), billing_mode: d.billing_mode, auto_renew: String(d.auto_renew), start_date: addDays(last, 1), ...(d.plan_amount ? { plan_amount: String(d.plan_amount) } : {}), ...(d.service_type ? { service_type: d.service_type } : {}) });
    return app.back({ warn: `Emergency exit saved (last day ${dmy(last)}). Now choose the replacement staff.` }, `/m/duties/new?${carry}`);
  }
  return app.back({ ok: `${label}. Duty ended on ${dmy(last)}; no attendance is marked after that. Generate the last salary and invoice below.` });
});

r.post('/duties/:id/plan', need('care'), async (c) => {
  const app = c.get('app');
  const d = await get(c, 'duties', c.req.param('id'));
  if (d.status !== 'active') throw new UserError('This duty is no longer active.');
  const f = await form(c);
  const action = String(f.get('action') ?? '');
  if (!['stop_cycle_end', 'stop_now', 'resume'].includes(action)) throw new UserError('Choose what to do with the plan.');
  const reason = str(f.get('reason'));
  if (action !== 'resume' && !reason) throw new UserError('Give a reason for stopping the plan.');
  return app.back({ ok: await setPlan(app, d, action, reason) });
});

r.post('/duties/:id/attendance', need('care'), async (c) => {
  const app = c.get('app');
  const d = await get(c, 'duties', c.req.param('id'));
  const f = await form(c);
  const date = String(f.get('date') ?? '');
  const status = String(f.get('status') ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today()) throw new UserError('Choose a valid date (not in the future).');
  if (date < d.start_date) throw new UserError('Date is before the duty started.');
  if (!['present', 'half_day', 'absent', 'leave', 'replacement'].includes(status)) throw new UserError('Choose a valid status.');
  const row = { staff_member_id: d.staff_member_id, status, leave_reason: str(f.get('leave_reason')), notes: str(f.get('notes')), office_verified: 1 };
  const ex = await app.db.first('SELECT * FROM attendances WHERE assignment_id = ? AND date = ?', d.id, date);
  if (ex) await app.patch('attendances', ex.id, row, ex);
  else await app.insert('attendances', { assignment_id: d.id, date, ...row });
  return app.back({ ok: `Attendance saved for ${dmy(date)}.` });
});

/** Mark a range of days (e.g. leave from the 20th to the 25th) for one duty, or for every running duty of a staff member.
 *  Office marks win over the automatic "present", also for planned leave in the future (up to 60 days ahead). */
async function markRange(app: any, duties: any[], from: string, to: string, status: string, reason: string | null) {
  const stmts: D1PreparedStatement[] = [];
  let days = 0;
  for (const d of duties) {
    const s = maxDate(from, d.start_date), e = minDate(to, d.end_date ?? to);
    for (let day = s; day <= e; day = addDays(day, 1)) {
      days++;
      stmts.push(app.db.d1.prepare(`INSERT INTO attendances (assignment_id, staff_member_id, date, status, leave_reason, notes, office_verified, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'Marked for a date range by office', 1, datetime('now'), datetime('now'))
        ON CONFLICT(assignment_id, date) DO UPDATE SET status = excluded.status, leave_reason = excluded.leave_reason, notes = excluded.notes, office_verified = 1, updated_at = datetime('now')`)
        .bind(d.id, d.staff_member_id, day, status, reason));
    }
  }
  for (let i = 0; i < stmts.length; i += 100) await app.db.batch(stmts.slice(i, i + 100));
  return days;
}

async function rangeForm(c: any) {
  const f = await form(c);
  const from = String(f.get('from') ?? ''), to = String(f.get('to') ?? '') || String(f.get('from') ?? '');
  const status = String(f.get('status') ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) throw new UserError('Choose the from and to dates.');
  if (to < from) throw new UserError('The "to" date is before the "from" date.');
  if (to > addDays(today(), 60)) throw new UserError('Leave can be planned at most 60 days ahead.');
  if (Math.round((Date.parse(to) - Date.parse(from)) / 86400000) > 92) throw new UserError('Mark at most about 3 months at a time.');
  if (!['absent', 'leave', 'half_day', 'present'].includes(status)) throw new UserError('Choose absent, leave, half day or present.');
  const reason = str(f.get('reason'));
  if (status !== 'present' && !reason) throw new UserError('Write a reason (e.g. sick, family function).');
  return { from, to, status, reason };
}

r.post('/duties/:id/leave-range', need('care'), async (c) => {
  const app = c.get('app');
  const d = await get(c, 'duties', c.req.param('id'));
  const { from, to, status, reason } = await rangeForm(c);
  if (to < d.start_date || (d.end_date && from > d.end_date)) throw new UserError('These dates are outside this duty.');
  const n = await markRange(app, [d], from, to, status, reason);
  await app.audit('range_mark', 'assignments', d.id, null, { from, to, status, reason, days: n }, d.entity_id);
  return app.back({ ok: `${n} day(s) marked ${label(status).toLowerCase()} (${dmy(from)} – ${dmy(to)}).` });
});

r.post('/staff/:id/leave-range', need('care'), async (c) => {
  const app = c.get('app');
  const st = await get(c, 'staff', c.req.param('id'));
  const { from, to, status, reason } = await rangeForm(c);
  const duties = await app.db.all(`SELECT * FROM assignments WHERE staff_member_id = ? AND status = 'active' AND start_date <= ? AND (end_date IS NULL OR end_date >= ?)`, st.id, to, from);
  if (!duties.length) throw new UserError('This staff member has no running duty in those dates.');
  const n = await markRange(app, duties, from, to, status, reason);
  await app.audit('range_mark', 'staff_members', st.id, null, { from, to, status, reason, days: n }, st.entity_id);
  return app.back({ ok: `${st.name}: ${n} day(s) marked ${label(status).toLowerCase()} across ${duties.length} duty(ies).` });
});

r.post('/staff/:id/:state{active|inactive}', need('care'), async (c) => {
  const app = c.get('app');
  const st = await get(c, 'staff', c.req.param('id'));
  const state = c.req.param('state');
  if (state === 'inactive') {
    const running = await app.db.value<number>(`SELECT COUNT(*) FROM assignments WHERE staff_member_id = ? AND status = 'active'`, st.id);
    if (running) throw new UserError(`${st.name} has ${running} running duty(ies). End or replace them first.`);
    await app.patch('staff_members', st.id, { status: 'inactive' }, st);
    return app.back({ ok: `${st.name} is now inactive and cannot be given duties.` });
  }
  if (st.approval === 'pending') throw new UserError(`${st.name} signed up and is waiting for approval. Approve the sign-up in Staff approvals first.`);
  if (st.approval === 'rejected') throw new UserError(`${st.name}'s sign-up was rejected.`);
  const busy = await app.db.value(`SELECT id FROM assignments WHERE staff_member_id = ? AND status = 'active'`, st.id);
  await app.patch('staff_members', st.id, { status: busy ? 'on_duty' : 'available' }, st);
  return app.back({ ok: `${st.name} is active again.` });
});

r.post('/duties/:id/fill-present', need('care'), async (c) => {
  const app = c.get('app');
  const d = await get(c, 'duties', c.req.param('id'));
  const f = await form(c);
  const [s, e] = cycleFor(d, String(f.get('date') ?? today()));
  const end = minDate(minDate(e, today()), d.end_date ?? today());
  const have = new Set((await app.db.all('SELECT date FROM attendances WHERE assignment_id = ? AND date BETWEEN ? AND ?', d.id, s, end)).map((x) => x.date));
  const stmts: D1PreparedStatement[] = [];
  for (let day = maxDate(s, d.start_date); day <= end; day = addDays(day, 1)) {
    if (!have.has(day)) stmts.push(app.db.insertStmt('attendances', { assignment_id: d.id, staff_member_id: d.staff_member_id, date: day, status: 'present', notes: 'Bulk marked by office' }));
  }
  await app.db.batch(stmts);
  if (stmts.length) await app.audit('bulk_present', 'assignments', d.id, null, { days: stmts.length, from: s, to: end }, d.entity_id);
  return app.back({ ok: `${stmts.length} day(s) marked present.` });
});

r.post('/duties/:id/generate/:what', need('payroll', 'finance'), async (c) => {
  const app = c.get('app');
  const d = await get(c, 'duties', c.req.param('id'));
  const start = String((await form(c)).get('start') ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) throw new UserError('Missing cycle start.');
  if (c.req.param('what') === 'salary') {
    const id = await Payroll.staffCycle(app, d.id, start);
    return app.back({ ok: 'Salary prepared. Check deductions, then approve.' }, `/m/salaries/${id}`);
  }
  const id = await Payroll.clientCycle(app, d.id, start);
  return app.back({ ok: 'Invoice created.' }, `/m/invoices/${id}`);
});

r.get('/attendance-board', need('care'), async (c) => {
  const app = c.get('app');
  const date = c.req.query('date') ?? today();
  for (const e of app.access.entities) await autoPresent(app, { entityId: e.id });
  const s = app.access.scope('a');
  const rows = await app.db.all(
    `SELECT a.*, c.name AS client_name, st.name AS staff_name, st.phone AS staff_phone, b.name AS branch_name, x.id AS att_id, x.status AS att_status, x.notes AS att_notes, x.check_in_at, x.check_out_at, x.check_in_distance, x.geo_flag, x.office_verified
     FROM assignments a JOIN clients c ON c.id = a.client_id JOIN staff_members st ON st.id = a.staff_member_id LEFT JOIN branches b ON b.id = a.branch_id
     LEFT JOIN attendances x ON x.assignment_id = a.id AND x.date = ?
     WHERE a.status = 'active' AND a.start_date <= ? AND ${s.sql} ORDER BY a.branch_id, st.name`, date, date, ...s.params,
  );
  const marked = rows.filter((x) => x.att_id).length;
  return page(app, 'Attendance board', (
    <>
      <div class="mb-5 flex flex-wrap items-end gap-3">
        <div><h1 class="text-xl font-semibold">Attendance board</h1><p class="text-sm text-slate-500">{rows.length} active duties · {marked} with attendance on {dmy(date)}</p>
          <p class="mt-1 text-xs text-slate-500">{t('Everyone on a running duty is present by default. Tap A, ½ or L only for exceptions; use End… for a stop or an emergency exit.')}</p></div>
        <form class="ml-auto"><input type="date" name="date" value={date} max={today()} class="inp" onchange="this.form.submit()" /></form>
      </div>
      <div class="card overflow-x-auto">
        <table class="tbl w-full">
          <thead><tr><th>Branch</th><th>Staff</th><th>Client</th><th>Shift</th><th>Check-in</th><th>Distance</th><th>Status</th><th>Mark</th><th></th></tr></thead>
          <tbody>
            {rows.map((d) => (
              <tr class={!d.att_id ? 'bg-amber-50/40' : ''}>
                <td>{d.branch_name}</td><td>{d.staff_name}<div class="text-xs text-slate-500">{d.staff_phone}</div></td>
                <td><a class="text-teal-700" href={`/m/duties/${d.id}`}>{d.client_name}</a></td><td>{label(d.shift)}</td>
                <td>{d.check_in_at ? timeIst(d.check_in_at) : '—'}{d.check_out_at ? ` → ${timeIst(d.check_out_at)}` : ''}</td>
                <td class={d.geo_flag ? 'font-medium text-rose-600' : ''}>{d.check_in_distance != null ? `${d.check_in_distance} m` : '—'}</td>
                <td>{d.att_id ? <Badge v={d.att_status} /> : <Badge v="not marked" tone="amber" />} {d.office_verified ? <span class="text-xs text-slate-500">{t('office')}</span> : d.att_notes === AUTO_NOTE ? <span class="text-xs text-slate-400">{t('auto')}</span> : null}</td>
                <td><form method="post" action={`/duties/${d.id}/attendance`} class="flex gap-1"><input type="hidden" name="date" value={date} />
                  {([['present', 'P'], ['half_day', '½'], ['absent', 'A'], ['leave', 'L']] as const).map(([s2, l]) => <button name="status" value={s2} title={label(s2)} class={`h-7 w-7 rounded border text-xs ${d.att_status === s2 ? 'bg-teal-700 text-white' : 'bg-white hover:bg-slate-100'}`}>{l}</button>)}
                </form></td>
                <td class="whitespace-nowrap text-xs"><a href={`/m/duties/${d.id}#leave`} class="mr-2 font-medium text-amber-700 hover:underline">{t('Leave…')}</a><a href={`/m/duties/${d.id}#end`} class="font-medium text-rose-700 hover:underline">{t('End…')}</a></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  ));
});

/* ---------- Money in against an invoice ---------- */
r.post('/invoices/:id/receive', need('finance'), async (c) => {
  const app = c.get('app');
  const inv = await get(c, 'invoices', c.req.param('id'));
  const f = await form(c);
  const parts = Ledger.parseParts(f);
  const amount = Ledger.partsTotal(parts);
  const bal = inv.amount - inv.paid_amount;
  if (amount <= 0 || amount > bal + 0.009) throw new UserError(`Amount must be between ₹1 and the balance ${inr(bal)}.`);
  const date = String(f.get('date') ?? today());
  if (date > today()) throw new UserError('Date cannot be in the future.');
  const ids = await Ledger.recordSplit(app, {
    entity_id: inv.entity_id, branch_id: inv.branch_id, date, direction: 'in',
    category: inv.client_kind === 'institution' ? 'institution_billing' : 'client_receipt',
    party_name: inv.client_name, party_type: 'client', party_id: inv.client_id, link_type: 'invoice', link_id: inv.id, description: `Against ${inv.invoice_no}`, allow_duplicate: !!f.get('allow_duplicate'),
  }, parts);
  const v = (await app.db.all<any>(`SELECT voucher_no FROM transactions WHERE id IN (${ids.join(',')})`)).map((x) => x.voucher_no).join(' + ');
  return app.back({ ok: `Receipt ${v} recorded as draft${ids.length > 1 ? ` (split in ${ids.length})` : ''} — it updates the invoice once approved.` });
});

/* ---------- Reception ---------- */
r.post('/visitors/:id/out', need('reception'), async (c) => {
  const app = c.get('app');
  const v = await get(c, 'visitors', c.req.param('id'));
  await app.patch('visitors', v.id, { out_at: app.now() }, v);
  return app.back({ ok: 'Visitor marked out.' });
});

r.post('/handovers/:id/ack', need('reception'), async (c) => {
  const app = c.get('app');
  const h = await get(c, 'handovers', c.req.param('id'));
  if (h.to_user_id !== app.user!.id && !app.access.isOwner) throw forbid();
  await app.patch('shift_handovers', h.id, { acknowledged_at: app.now(), ack_note: str((await form(c)).get('note')) }, h);
  return app.back({ ok: 'Handover acknowledged. Pending tasks are now yours.' });
});

/* ---------- Field claims ---------- */
r.post('/field-visits/:id/:decision', need('finance.approve'), async (c) => {
  const app = c.get('app');
  const v = await get(c, 'field-visits', c.req.param('id'));
  const decision = c.req.param('decision');
  if (!['approved', 'rejected'].includes(decision) || v.status !== 'submitted') throw new UserError('This claim cannot be changed now.');
  if (v.user_id === app.user!.id && !app.access.isOwner) throw new UserError('You cannot approve your own claim.');
  await app.patch('field_visits', v.id, { status: decision, approved_by: app.user!.id, approved_at: app.now() }, v);
  return app.back({ ok: `Claim ${decision}. Approved claims are paid from Payroll → field allowances.` });
});

/* ---------- Logins for staff / students / faculty ---------- */
r.post('/people/:type/:id/login', auth, async (c) => {
  const app = c.get('app');
  const type = c.req.param('type');
  const map: Record<string, [string, string, string]> = { staff: ['staff', 'staff_members', 'nurse'], student: ['students', 'students', 'student'], faculty: ['faculty', 'faculties', 'faculty'] };
  const m = map[type];
  if (!m) throw notFound();
  if (!(app.can('users') || (type === 'staff' ? app.can('care') : app.can('academy')))) throw forbid();
  const p = await get(c, m[0], c.req.param('id'));
  let role = m[2];
  if (type === 'staff' && /coordinator/i.test(p.designation ?? '')) role = 'field_coordinator';
  else if (type === 'staff' && p.staff_type === 'internal') role = 'staff';
  const phone = phone10(p.phone);
  if (!phone || phone.length !== 10) throw new UserError('A valid 10-digit mobile number is needed to create a login.');
  if (await app.db.value('SELECT id FROM users WHERE phone = ?', phone)) throw new UserError('A login with this mobile number already exists.');
  const pass = `Care@${1000 + (crypto.getRandomValues(new Uint16Array(1))[0] % 9000)}`;
  const uid = await app.insert('users', { name: p.name, phone, email: p.email ?? null, password_hash: await hashPassword(pass), role, entity_id: p.entity_id, branch_id: p.branch_id, is_active: 1 });
  await app.patch(m[1], p.id, { user_id: uid }, p);
  return app.back({ ok: `Login created. Mobile: ${phone} · Temporary password: ${pass} — share it privately; they should change it after first sign-in.` });
});

/* ---------- Prints ---------- */
function Head({ e, doc, no, date }: { e: any; doc: string; no: string; date: string }) {
  return (
    <div class="mb-6 flex items-start justify-between border-b-4 pb-4" style={`border-color:${e.color}`}>
      <div>
        <div class="text-2xl font-bold" style={`color:${e.color}`}>{e.name}</div>
        {e.legal_name && e.legal_name !== e.name ? <div class="text-sm">{e.legal_name}</div> : null}
        <div class="max-w-sm text-xs text-slate-600">{e.address}</div>
        <div class="text-xs text-slate-600">{e.phone} · {e.email}{e.gstin ? ` · GSTIN ${e.gstin}` : ''}</div>
      </div>
      <div class="text-right"><div class="text-xl font-semibold uppercase tracking-wide">{doc}</div><div class="font-mono text-sm">{no}</div><div class="text-sm">{date}</div></div>
    </div>
  );
}

r.get('/invoices/:id/print', need('finance'), async (c) => {
  const app = c.get('app');
  const inv = await get(c, 'invoices', c.req.param('id'));
  const e = await app.db.find('entities', inv.entity_id);
  const cl = await app.db.find('clients', inv.client_id);
  const duty = inv.assignment_id ? await app.db.first('SELECT a.*, s.name AS staff_name FROM assignments a JOIN staff_members s ON s.id = a.staff_member_id WHERE a.id = ?', inv.assignment_id) : null;
  return c.html(
    <PrintLayout title={inv.invoice_no}>
      <Head e={e} doc="Invoice" no={inv.invoice_no} date={dmy(inv.created_at)} />
      <div class="mb-6 grid grid-cols-2 gap-6 text-sm">
        <div><div class="text-xs uppercase text-slate-500">Bill to</div><b>{cl.name}</b><div>{cl.address}</div><div>{cl.phone}</div></div>
        <div class="text-right"><div class="text-xs uppercase text-slate-500">Due on</div><b>{dmy(inv.due_on)}</b>{duty ? <div class="mt-2 text-xs">Duty {duty.duty_code} · Staff: {duty.staff_name}</div> : null}</div>
      </div>
      <table class="w-full">
        <tr><th>Description</th><th>Days</th><th>Rate</th><th class="text-right">Amount</th></tr>
        <tr><td>{SERVICE_TYPES[duty?.service_type ?? cl.service_type] ?? 'Care service'}{inv.period_start ? <div class="text-xs text-slate-500">{dmy(inv.period_start)} to {dmy(inv.period_end)}</div> : null}</td><td>{inv.days}</td><td>{inr(inv.rate)}</td><td class="text-right">{inr(inv.amount)}</td></tr>
        <tr><td colspan={3} class="text-right font-semibold">Total</td><td class="text-right font-semibold">{inr(inv.amount)}</td></tr>
        <tr><td colspan={3} class="text-right">Received</td><td class="text-right">{inr(inv.paid_amount)}</td></tr>
        <tr><td colspan={3} class="text-right font-bold">Balance due</td><td class="text-right font-bold">{inr(inv.amount - inv.paid_amount)}</td></tr>
      </table>
      {inv.notes ? <p class="mt-4 text-sm">{inv.notes}</p> : null}
      <p class="mt-10 text-xs text-slate-500">This is a computer-generated invoice. Please quote {inv.invoice_no} with your payment.</p>
    </PrintLayout>,
  );
});

r.get('/transactions/:id/print', need('finance'), async (c) => {
  const app = c.get('app');
  const t = await get(c, 'transactions', c.req.param('id'));
  const e = await app.db.find('entities', t.entity_id);
  const approver = t.approved_by ? await app.db.find('users', t.approved_by) : null;
  return c.html(
    <PrintLayout title={t.voucher_no}>
      <Head e={e} doc={t.direction === 'in' ? 'Receipt' : 'Payment voucher'} no={t.voucher_no} date={dmy(t.date)} />
      <table class="w-full">
        <tr><th class="w-48">{t.direction === 'in' ? 'Received from' : 'Paid to'}</th><td>{t.party_name ?? '—'}</td></tr>
        <tr><th>Amount</th><td class="text-lg font-semibold">{inr(t.amount)}</td></tr>
        <tr><th>Towards</th><td>{ALL_CATEGORIES[t.category] ?? label(t.category)}{t.description ? ` — ${t.description}` : ''}</td></tr>
        <tr><th>Mode / account</th><td>{label(t.mode)} · {t.account_name}{t.reference ? ` · Ref ${t.reference}` : ''}</td></tr>
        <tr><th>Status</th><td>{label(t.status)}{approver ? ` by ${approver.name} on ${dmy(t.approved_at, true)}` : ''}</td></tr>
      </table>
      <div class="mt-16 grid grid-cols-2 gap-10 text-center text-sm"><div class="border-t pt-2">Prepared by {t.creator_name}</div><div class="border-t pt-2">{t.direction === 'in' ? 'Authorised signatory' : 'Receiver signature'}</div></div>
    </PrintLayout>,
  );
});

export default r;
