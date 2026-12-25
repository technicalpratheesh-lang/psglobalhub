// Staff self-service (checklist part 2 §2): my duties & attendance, my pay (slips, totals, advances, next salary date),
// my reviews & rating, availability, duty offers, staff agreement / joining confirmation. Only the signed-in staff
// member's own records are ever read here (every query is keyed on their staff id).
import { attendanceCard } from '../views/attcard';
import { router, auth, form, notFound } from './_shared';
import { mobile } from '../lib/render';
import { UserError } from '../lib/app';
import { addDays, diffDays, dmy, inr, label, monthEnd, monthsDays, monthStart, today } from '../lib/util';
import { Badge } from '../views/ui';
import { myStaff } from '../services/staffapp';
import { slipDoc } from './finance';
import { t } from '../i18n';

const r = router();

async function me(app: any) {
  const st = await myStaff(app);
  if (!st) throw new UserError('No staff record is linked to your login. Contact the office.');
  return st;
}
const Stars = ({ n }: { n: number | null }) => n == null ? <span class="text-slate-400">—</span> : <span class="text-amber-500">{'★'.repeat(Math.round(n))}<span class="text-slate-300">{'★'.repeat(5 - Math.round(n))}</span> <span class="text-sm text-slate-700">{Number(n).toFixed(1)}</span></span>;

/* ============================ my duties & attendance ============================ */
r.get('/me/work', auth, async (c) => {
  const app = c.get('app');
  const st = await me(app);
  const m0 = monthStart(), p0 = monthStart(addDays(m0, -1));
  const [duties, att, leaves, offers] = await Promise.all([
    app.db.all<any>(`SELECT a.*, c.name AS client_name, c.location FROM assignments a JOIN clients c ON c.id = a.client_id WHERE a.staff_member_id = ? ORDER BY a.status = 'active' DESC, a.start_date DESC LIMIT 30`, st.id),
    app.db.all<any>(`SELECT substr(date, 1, 7) AS ym, status, COUNT(*) AS n FROM attendances WHERE staff_member_id = ? AND date >= ? GROUP BY ym, status
      UNION ALL SELECT substr(date, 1, 7), 'present', COUNT(*) FROM work_logs WHERE staff_member_id = ? AND date >= ? AND status = 'approved' GROUP BY substr(date, 1, 7)`, st.id, p0, st.id, p0),
    app.db.all<any>(`SELECT date, status, leave_reason FROM attendances WHERE staff_member_id = ? AND status IN ('leave','absent') ORDER BY date DESC LIMIT 20`, st.id),
    app.db.all<any>(`SELECT x.id, o.ref_no, o.start_date, o.shift, o.staff_rate, o.service_type, c.location FROM duty_applications x JOIN open_duties o ON o.id = x.open_duty_id JOIN clients c ON c.id = o.client_id
      WHERE x.staff_member_id = ? AND x.status = 'offered' AND o.status = 'open'`, st.id),
  ]);
  const sum = (ym: string, ...k: string[]) => att.filter((a) => a.ym === ym && k.includes(a.status)).reduce((s, a) => s + Number(a.n), 0);
  const Month = ({ ym, title }: { ym: string; title: string }) => (
    <div class="rounded-xl bg-slate-50 p-3"><div class="text-xs text-slate-500">{title}</div>
      <div class="mt-1 grid grid-cols-4 gap-1 text-center text-sm">
        {[['Present', sum(ym, 'present', 'replacement'), 'text-emerald-700'], ['Half day', sum(ym, 'half_day'), ''], ['Leave', sum(ym, 'leave'), 'text-amber-700'], ['Absent', sum(ym, 'absent'), 'text-rose-600']].map(([l, n, cls]) =>
          <div><div class={`text-lg font-bold ${cls}`}>{n}</div><div class="text-[11px] text-slate-500">{t(l as string)}</div></div>)}
      </div></div>
  );
  const checkins = await attendanceCard(app, { userId: app.user!.id, staffId: st.id, office: st.staff_type === 'internal' });
  return mobile(app, t('My duties'), (
    <>
      {offers.map((o) => (
        <div class="card border-2 border-teal-500 p-4">
          <div class="font-semibold">{t('Duty offered to you')} · {o.ref_no}</div>
          <div class="text-sm text-slate-600">{label(o.service_type ?? '')} · {label(o.shift)} · {o.location ?? ''} · {t('from')} {dmy(o.start_date)} · <b>{inr(o.staff_rate)}/{t('day')}</b></div>
          <div class="mt-3 grid grid-cols-2 gap-2">
            <form method="post" action={`/me/offers/${o.id}/accept`}><button class="btn btn-p w-full">{t('Accept')} · സ്വീകരിക്കുക</button></form>
            <form method="post" action={`/me/offers/${o.id}/decline`}><button class="btn btn-g w-full">{t('Decline')}</button></form>
          </div>
        </div>
      ))}
      <div class="card space-y-2 p-4">
        <div class="font-semibold">{t('Attendance')} · ഹാജർ</div>
        <Month ym={m0.slice(0, 7)} title={t('This month')} /><Month ym={p0.slice(0, 7)} title={t('Last month')} />
      </div>
      {checkins}
      <div class="card p-4">
        <div class="font-semibold">{t('My duties')} · എന്റെ ഡ്യൂട്ടികൾ</div>
        {duties.length ? duties.map((d) => <div class="flex items-start justify-between border-b border-slate-100 py-2 text-sm last:border-0">
          <div><div class="font-medium">{d.duty_code} · {d.client_name}</div><div class="text-xs text-slate-500">{d.location ?? ''} · {label(d.shift)} · {dmy(d.start_date)} → {d.end_date ? dmy(d.end_date) : t('now')} · {monthsDays(diffDays(d.start_date, d.end_date && d.end_date < today() ? d.end_date : today()) + 1, t)}</div></div>
          <Badge v={d.status === 'active' ? 'current' : d.status} tone={d.status === 'active' ? 'green' : 'slate'} /></div>) : <p class="py-3 text-sm text-slate-500">{t('No duties yet.')}</p>}
      </div>
      <div class="card p-4">
        <div class="font-semibold">{t('Leave & absence')} · അവധി</div>
        {leaves.length ? leaves.map((l) => <div class="flex justify-between py-1 text-sm"><span>{dmy(l.date)} {l.leave_reason ? `· ${l.leave_reason}` : ''}</span><Badge v={l.status} /></div>) : <p class="py-2 text-sm text-slate-500">{t('No leave recorded.')}</p>}
      </div>
    </>
  ));
});

r.post('/me/offers/:id{[0-9]+}/:act{accept|decline}', auth, async (c) => {
  const app = c.get('app');
  const st = await me(app);
  const x = await app.db.first<any>(`SELECT x.*, o.ref_no, o.entity_id, o.branch_id, o.status AS duty_status FROM duty_applications x JOIN open_duties o ON o.id = x.open_duty_id WHERE x.id = ? AND x.staff_member_id = ?`, Number(c.req.param('id')), st.id);
  if (!x || x.status !== 'offered') throw notFound();
  if (x.duty_status !== 'open') throw new UserError('This duty is no longer open.');
  const accept = c.req.param('act') === 'accept';
  await app.db.run(`UPDATE duty_applications SET status = ?, note = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, accept ? 'applied' : 'withdrawn', accept ? 'Accepted the office\'s offer' : 'Declined the offer', x.id);
  await app.alert('duty_offer', `${st.name} ${accept ? 'ACCEPTED' : 'declined'} duty offer ${x.ref_no}`, { level: accept ? 'warning' : 'info', entity_id: x.entity_id, branch_id: x.branch_id, url: `/open-duties/${x.open_duty_id}`, dedupe_key: `offerans-${x.id}-${accept}` });
  return app.back({ ok: accept ? 'Accepted. The office will confirm the duty.' : 'Declined.' }, '/me/work');
});

/* ============================ my pay ============================ */
r.get('/me/pay', auth, async (c) => {
  const app = c.get('app');
  const st = await me(app);
  const [sal, adv, inc, active] = await Promise.all([
    app.db.all<any>(`SELECT * FROM salaries WHERE payee_type = 'staff' AND payee_id = ? AND status != 'cancelled' ORDER BY period_end DESC LIMIT 60`, st.id),
    app.db.all<any>(`SELECT * FROM advances WHERE payee_type = 'staff' AND payee_id = ? ORDER BY date DESC LIMIT 30`, st.id),
    app.db.all<any>(`SELECT * FROM incentives WHERE staff_member_id = ? AND status != 'rejected' ORDER BY id DESC LIMIT 20`, st.id),
    app.db.first<any>(`SELECT start_date, cycle_days FROM assignments WHERE staff_member_id = ? AND status = 'active' ORDER BY start_date LIMIT 1`, st.id),
  ]);
  const tot = (f: (s: any) => number, rows = sal) => rows.reduce((a, s) => a + f(s), 0);
  const earned = tot((s) => Number(s.gross) + Number(s.allowances));
  const deductions = tot((s) => Number(s.advance_deduction) + Number(s.other_deduction));
  const received = tot((s) => (s.status === 'paid' ? Number(s.net) : 0));
  const pending = tot((s) => (s.status !== 'paid' ? Number(s.net) : 0));
  const advTaken = adv.reduce((a, x) => a + Number(x.amount), 0), advLeft = adv.reduce((a, x) => a + Number(x.amount) - Number(x.recovered), 0);
  // next salary date: earliest unpaid due date, otherwise the end of the running cycle (nurses) or month end (internal staff)
  const unpaidDue = sal.filter((s) => s.status !== 'paid' && s.due_on).map((s) => s.due_on).sort()[0];
  let next = unpaidDue ?? null;
  if (!next && active) { let end = addDays(active.start_date, Number(active.cycle_days || 28) - 1); while (end < today()) end = addDays(end, Number(active.cycle_days || 28)); next = addDays(end, 1); }
  if (!next && st.staff_type !== 'nurse') next = addDays(monthEnd(), 1);
  return mobile(app, t('My pay'), (
    <>
      <div class="card p-4">
        <div class="text-xs text-slate-500">{t('Next salary')} · അടുത്ത ശമ്പളം</div>
        <div class="text-xl font-bold">{next ? dmy(next) : '—'}</div>
        <div class="mt-3 grid grid-cols-2 gap-2 text-sm">
          {[['Total salary earned', earned, ''], ['Received', received, 'text-emerald-700'], ['Pending', pending, 'text-amber-700'], ['Deductions', deductions, 'text-rose-600'], ['Advance taken', advTaken, ''], ['Advance to recover', advLeft, 'text-rose-600']].map(([l, v, cls]) =>
            <div class="rounded-xl bg-slate-50 p-2"><div class="text-[11px] text-slate-500">{t(l as string)}</div><div class={`font-bold ${cls}`}>{inr(v as number)}</div></div>)}
        </div>
      </div>
      <div class="card p-4">
        <div class="font-semibold">{t('Salary slips')} · ശമ്പള സ്ലിപ്പുകൾ</div>
        {sal.length ? sal.map((s) => <a href={`/me/pay/${s.id}`} class="flex items-center justify-between border-b border-slate-100 py-2 text-sm last:border-0">
          <div><div class="font-medium">{dmy(s.period_start)} – {dmy(s.period_end)}</div><div class="text-xs text-slate-500">{Number(s.units)} {s.unit_label} × {inr(s.rate)}</div></div>
          <div class="text-right"><div class="font-bold">{inr(s.net)}</div><Badge v={s.status === 'paid' ? 'paid' : 'pending'} tone={s.status === 'paid' ? 'green' : 'amber'} /></div></a>) : <p class="py-2 text-sm text-slate-500">{t('No salary records yet.')}</p>}
      </div>
      <div class="card p-4">
        <div class="font-semibold">{t('Advances')} · അഡ്വാൻസ്</div>
        {adv.length ? adv.map((a) => <div class="flex justify-between py-1 text-sm"><span>{dmy(a.date)} · {label(a.kind)}</span><span>{inr(a.amount)} <span class="text-xs text-slate-500">({t('recovered')} {inr(a.recovered)})</span></span></div>) : <p class="py-2 text-sm text-slate-500">{t('No advances.')}</p>}
      </div>
      {inc.length ? <div class="card p-4"><div class="font-semibold">{t('Incentives & bonuses')}</div>
        {inc.map((x) => <div class="flex justify-between py-1 text-sm"><span>{x.kind === 'referral' ? t('Referral incentive') : `${t('Performance bonus')} ${x.period}`}</span><span>{inr(x.amount)} <Badge v={x.status} /></span></div>)}</div> : null}
    </>
  ));
});

r.get('/me/pay/:id{[0-9]+}', auth, async (c) => {
  const app = c.get('app');
  const st = await me(app);
  const s = await app.db.first(`SELECT * FROM salaries WHERE id = ? AND payee_type = 'staff' AND payee_id = ? AND status != 'cancelled'`, Number(c.req.param('id')), st.id);
  if (!s) throw notFound();
  return c.html(await slipDoc(app, s));
});

/* ============================ my reviews ============================ */
r.get('/me/reviews', auth, async (c) => {
  const app = c.get('app');
  const st = await me(app);
  const [agg, last, asm] = await Promise.all([
    app.db.first<any>(`SELECT COUNT(*) AS n, ROUND(AVG(client_score) / 16.0, 1) AS avg FROM client_reviews WHERE staff_member_id = ? AND client_score IS NOT NULL`, st.id),
    app.db.all<any>(`SELECT * FROM client_reviews WHERE staff_member_id = ? ORDER BY reviewed_on DESC, id DESC LIMIT 3`, st.id),
    app.db.first<any>(`SELECT * FROM staff_assessments WHERE staff_member_id = ? ORDER BY assessed_on DESC LIMIT 1`, st.id),
  ]);
  return mobile(app, t('My reviews'), (
    <>
      <div class="card p-4 text-center"><div class="text-xs text-slate-500">{t('Overall rating')} · മൊത്തം റേറ്റിങ്</div><div class="mt-1 text-2xl"><Stars n={agg?.avg ?? null} /></div><div class="text-xs text-slate-500">{agg?.n ?? 0} {t('reviews')}</div></div>
      <div class="card p-4">
        <div class="font-semibold">{t('Last 3 reviews')}</div>
        {last.length ? last.map((v) => <div class="border-b border-slate-100 py-2 text-sm last:border-0">
          <div class="flex justify-between"><span>{dmy(v.reviewed_on)} · {t(label(v.review_type))}</span><Stars n={v.client_score == null ? null : Number(v.client_score) / 16} /></div>
          {v.care_score ? <div class="mt-1 grid grid-cols-5 gap-1 text-center text-[11px] text-slate-500">{[['care_score', 'Care'], ['punctuality_score', 'Time'], ['behaviour_score', 'Behaviour'], ['hygiene_score', 'Hygiene'], ['communication_score', 'Talk']].map(([k, l]) => <div><b class="text-slate-700">{v[k]}</b>/5<div>{t(l)}</div></div>)}</div> : null}
          {v.suggestions ? <div class="mt-1 text-slate-600">“{v.suggestions}”</div> : null}
          {v.review_type === 'complaint' ? <div class="mt-1 text-xs text-amber-700">{t('There was a complaint — your supervisor will talk to you about it.')}</div> : null}
        </div>) : <p class="py-2 text-sm text-slate-500">{t('No reviews yet.')}</p>}
      </div>
      {asm ? <div class="card p-4 text-sm"><div class="font-semibold">{t('Last skills assessment')}</div><div>{dmy(asm.assessed_on)} · <Stars n={asm.overall} /></div>{asm.remarks ? <div class="text-slate-600">{asm.remarks}</div> : null}{asm.next_due ? <div class="text-xs text-slate-500">{t('Next')}: {dmy(asm.next_due)}</div> : null}</div> : null}
    </>
  ));
});

/* ============================ availability ============================ */
r.post('/me/availability', auth, async (c) => {
  const app = c.get('app');
  const st = await me(app);
  const v = String((await form(c)).get('status') ?? '');
  if (st.approval !== 'approved') throw new UserError('Your registration is not approved yet.');
  if (st.status === 'on_duty') throw new UserError('You are on a duty now. Ask the office to end it first.');
  if (!['available', 'leave'].includes(v)) throw new UserError('Choose available or on leave.');
  await app.patch('staff_members', st.id, { status: v }, st);
  return app.back({ ok: v === 'available' ? 'You are shown as available for duties.' : 'You are shown as on leave — no new duties will be offered.' }, '/me');
});

/* ============================ staff agreement & joining ============================ */
const AGREEMENT = (ent: any) => [
  `I will work as a home-care staff member placed by ${ent.legal_name ?? ent.name}, and follow the care plan and the office's instructions.`,
  'I will treat the patient and family with respect, keep their information private, and not take any money or gift directly from the family without informing the office.',
  'I will mark my attendance and visit reports truthfully in the app, and inform the office at least 24 hours before taking leave, except in an emergency.',
  'My pay is the rate agreed for each duty, paid after the duty cycle; advances are recovered from salary.',
  'I will not accept duties from the same client privately, directly or through another agency, during the placement and for six months after it.',
  'The office may end my placement for misconduct, negligence or repeated complaints. My documents and police clearance are genuine.',
];

r.get('/me/agreement', auth, async (c) => {
  const app = c.get('app');
  const st = await me(app);
  const ent = await app.db.find('entities', st.entity_id);
  return mobile(app, t('Staff agreement'), (
    <div class="card space-y-3 p-4">
      <div class="font-semibold">{ent.name} — {t('Staff agreement')} · ജോലി കരാർ</div>
      <ol class="list-decimal space-y-2 pl-5 text-sm">{AGREEMENT(ent).map((x) => <li>{x}</li>)}</ol>
      {st.agreement_accepted_at ? <div class="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">✓ {t('Accepted on')} {dmy(st.agreement_accepted_at, true)}. {t('Joining confirmed.')}</div>
        : st.approval !== 'approved' ? <div class="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">{t('You can accept this after the office approves your registration.')}</div> : (
        <form method="post" class="space-y-2">
          <label class="flex items-start gap-2 text-sm"><input type="checkbox" name="agree" value="1" required class="mt-1 h-4 w-4" />{t('I have read and accept this agreement and confirm I am joining.')}</label>
          <input name="name" required class="inp" placeholder={t('Type your full name as signature')} maxlength={100} />
          <button class="btn btn-p w-full">{t('Accept & confirm joining')}</button>
        </form>)}
    </div>
  ));
});

r.post('/me/agreement', auth, async (c) => {
  const app = c.get('app');
  const st = await me(app);
  if (st.approval !== 'approved') throw new UserError('Your registration is not approved yet.');
  if (st.agreement_accepted_at) return app.back({ ok: 'Already accepted.' }, '/me/agreement');
  const f = await form(c);
  const name = String(f.get('name') ?? '').trim();
  if (!f.get('agree') || name.toLowerCase().replace(/\s+/g, ' ') !== String(st.name).toLowerCase().replace(/\s+/g, ' ')) throw new UserError('Tick the box and type your full name exactly as registered.');
  await app.patch('staff_members', st.id, { agreement_accepted_at: app.now(), agreement_ip: c.req.header('cf-connecting-ip') ?? null, joined_confirmed_at: app.now(), recruit_stage: 'approved' }, st);
  await app.alert('joining', `${st.name} accepted the staff agreement and confirmed joining`, { entity_id: st.entity_id, branch_id: st.branch_id, url: `/recruitment/${st.id}`, dedupe_key: `join-ok-${st.id}` });
  return app.back({ ok: 'Thank you — joining confirmed.' }, '/field');
});

export default r;
