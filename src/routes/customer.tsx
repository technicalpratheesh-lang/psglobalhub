// Customer / family app (role 'client'), inside the same PSGlobalHub app: the family signs in with the mobile number
// the office registered and sees ONLY their own client record — current care and staff, patient care reports,
// daily activity (attendance, check-in/out, visits) and payments (invoices, receipts, balance). Read-only.
import * as Svc from '../services/svccycle';
import { router, auth, notFound, forbid } from './_shared';
import { mobile } from '../lib/render';
import { addDays, diffDays, dmy, inr, label, monthsDays, randomToken, timeIst, today } from '../lib/util';
import { Badge } from '../views/ui';
import { brandOf } from '../views/docs';
import { clientStatement } from '../services/people';
import { visitPage, assessmentPage, ASSESS_KEYS } from '../views/careforms';
import { t } from '../i18n';

const r = router();

async function me(app: any) {
  if (app.user?.role !== 'client') throw forbid();
  const cl = await app.db.first('SELECT * FROM clients WHERE user_id = ?', app.user.id);
  if (!cl) throw forbid('No customer record is linked to this login. Please contact the office.');
  return cl;
}
const Tile = ({ href, icon, text, sub }: { href: string; icon: string; text: string; sub?: string }) => (
  <a href={href} class="card flex flex-col items-center gap-1 p-3 text-center"><i data-lucide={icon} class="h-6 w-6 text-teal-700"></i><span class="text-sm font-medium">{t(text)}</span>{sub ? <span class="text-[11px] text-slate-500">{sub}</span> : null}</a>);

/* ---------- home ---------- */
r.get('/family', auth, async (c) => {
  const app = c.get('app');
  const cl = await me(app);
  const t0 = today();
  const [ent, duties, todayAtt, st, agrs, fb, lastVisit, lastAssess] = await Promise.all([
    app.db.find('entities', cl.entity_id),
    app.db.all<any>(`SELECT a.*, s.name AS staff_name, s.designation, s.staff_code, s.photo_key, s.bio_token FROM assignments a JOIN staff_members s ON s.id = a.staff_member_id WHERE a.client_id = ? AND a.status = 'active' ORDER BY a.start_date DESC`, cl.id),
    app.db.all<any>(`SELECT t.* FROM attendances t JOIN assignments a ON a.id = t.assignment_id WHERE a.client_id = ? AND t.date = ?`, cl.id, t0),
    clientStatement(app, cl.id),
    app.db.all<any>(`SELECT token, title, status FROM agreements WHERE client_id = ? AND kind = 'client' AND status != 'cancelled' ORDER BY id DESC LIMIT 3`, cl.id),
    app.db.first<any>(`SELECT token FROM feedback_requests WHERE client_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1`, cl.id),
    app.db.first<any>(`SELECT v.visit_type, v.visit_at, v.created_at, v.bp, v.next_visit FROM patient_visits v WHERE v.client_id = ? ORDER BY COALESCE(v.visit_at, v.created_at) DESC LIMIT 1`, cl.id),
    app.db.first<any>(`SELECT id, ref_no, visit_date, created_at, status FROM care_assessments WHERE client_id = ? ORDER BY id DESC LIMIT 1`, cl.id),
  ]);
  const B = brandOf(ent);
  const branch = cl.branch_id ? await app.db.find('branches', cl.branch_id) : null;
  const officePhone = String(branch?.phone || ent.phone || '').split(/[,/]/)[0].replace(/[^\d+]/g, '');
  const photos = await Promise.all(duties.map((d) => app.fileUrl(d.photo_key)));
  const cyc = await Promise.all(duties.map((d) => (Svc.serviceBasis(d) ? Svc.status(app, d) : Promise.resolve(null))));
  return mobile(app, t('My care'), (
    <>
      <div class="card overflow-hidden"><div class="flex items-center gap-3 p-4 text-white" style={`background:${B.navy}`}>
        <img src={B.logo} alt={ent.name} class={`h-10 ${B.onWhite ? 'rounded-lg bg-white px-2 py-1' : ''}`} />
        <div class="ml-auto text-right text-xs opacity-90">{t('Hello')}, {cl.name}<br />{cl.client_code}</div></div></div>
      {duties.length ? duties.map((d, i) => {
        const a = todayAtt.find((x) => x.assignment_id === d.id);
        return (
          <div class="card p-4">
            <div class="text-xs font-medium uppercase text-slate-500">{t('Your carer')} · {label(d.service_type ?? '')} · {label(d.shift)}</div>
            <div class="mt-2 flex items-center gap-3">
              {photos[i] ? <img src={photos[i]!} alt="" class="h-16 w-16 rounded-xl object-cover" /> : <span class="grid h-16 w-16 place-items-center rounded-xl bg-slate-100 text-2xl text-slate-400">👤</span>}
              <div class="flex-1"><div class="font-semibold">{d.staff_name}</div><div class="text-xs text-slate-500">{d.designation} · ID {d.staff_code} · {t('since')} {dmy(d.start_date)} ({monthsDays(diffDays(d.start_date, today()) + 1, t)})</div>
                {d.bio_token ? <a href={`/bio/${d.bio_token}`} class="text-xs text-teal-700">{t('View biodata')} →</a> : null}</div>
            </div>
            <div class={`mt-3 rounded-xl px-3 py-2 text-sm ${a?.status === 'present' ? 'bg-emerald-50 text-emerald-800' : a ? 'bg-amber-50 text-amber-800' : 'bg-slate-50 text-slate-600'}`}>
              {t('Today')}: {a ? <><b>{t(label(a.status))}</b>{a.check_in_at ? ` · ${t('checked in')} ${timeIst(a.check_in_at)}` : ''}{a.check_out_at ? ` · ${t('out')} ${timeIst(a.check_out_at)}` : ''}</> : t('not marked yet')}
            </div>
            {cyc[i] ? <div class="mt-2 rounded-xl bg-teal-50 px-3 py-2 text-sm text-teal-900">
              <b>{cyc[i]!.left}</b> {t('care days left in this cycle')} ({cyc[i]!.servedSoFar}/{cyc[i]!.need})
              {cyc[i]!.leaveDays ? <div class="text-xs">{t('{n} leave day(s) are added at the end — you get the full {m} days.', { n: cyc[i]!.leaveDays, m: cyc[i]!.need })}</div> : null}
              {cyc[i]!.billOn ? <div class="text-xs text-slate-600">{t('Next bill around')} {dmy(cyc[i]!.billOn!)}</div> : null}
            </div> : null}
          </div>);
      }) : <div class="card p-4 text-sm text-slate-500">{t('No running service at the moment.')}</div>}
      <div class="grid grid-cols-3 gap-2">
        <Tile href="/family/reports" icon="file-heart" text="Care reports" sub={lastVisit ? dmy(lastVisit.visit_at || lastVisit.created_at) : undefined} />
        <Tile href="/family/activity" icon="calendar-check" text="Activity" />
        <Tile href="/family/payments" icon="wallet" text="Payments" sub={st.outstanding > 0 ? `${inr(st.outstanding)} ${t('due')}` : t('nothing due')} />
      </div>
      {lastAssess ? <a href={`/family/reports/assessment/${lastAssess.id}`} class="card flex items-center gap-3 p-4">
        <i data-lucide="clipboard-check" class="h-6 w-6 shrink-0 text-teal-700"></i>
        <div class="min-w-0 flex-1"><div class="font-semibold">{t('Latest care assessment')}</div><div class="text-xs text-slate-500">{dmy(lastAssess.visit_date || lastAssess.created_at.slice(0, 10))} · {lastAssess.ref_no}{lastAssess.status === 'reviewed' ? ` · ✓ ${t('checked by office')}` : ''}</div></div>
        <span class="text-sm text-teal-700">{t('View')} →</span></a> : null}
      {st.outstanding > 0 ? <a href="/family/payments" class="card block border-rose-200 bg-rose-50 p-4"><div class="text-xs text-rose-700">{t('Amount due')}</div><div class="text-2xl font-bold text-rose-700">{inr(st.outstanding)}</div><div class="text-xs text-rose-700">{t('Tap to see the bills and pay')}</div></a> : null}
      {fb ? <a href={`/f/${fb.token}`} class="card block bg-amber-50 p-4 font-medium text-amber-900">★ {t("Rate this month's care — 1 minute")} →</a> : null}
      {agrs.map((g) => <a href={`/a/${g.token}`} class="card flex justify-between p-4 text-sm"><span>{g.title}</span><b class={g.status === 'accepted' ? 'text-emerald-700' : 'text-amber-700'}>{g.status === 'accepted' ? '✓' : t('Read & accept →')}</b></a>)}
      {officePhone ? <div class="grid grid-cols-2 gap-2"><a href={`tel:${officePhone}`} class="btn btn-g"><i data-lucide="phone"></i>{t('Call office')}</a><a href={`https://wa.me/${officePhone.replace(/^\+/, '').replace(/^(\d{10})$/, '91$1')}`} target="_blank" rel="noopener" class="btn !bg-[#25D366] text-white">WhatsApp</a></div> : null}
    </>
  ));
});

/* ---------- care reports (patient visits + assessments) ---------- */
r.get('/family/reports', auth, async (c) => {
  const app = c.get('app');
  const cl = await me(app);
  const [visits, assess] = await Promise.all([
    app.db.all<any>(`SELECT v.id, v.ref_no, v.visit_type, v.visit_at, v.created_at, v.bp, v.sugar, v.pulse, v.spo2, v.temperature, v.complaint, v.next_visit, v.status, p.name AS patient FROM patient_visits v JOIN patients p ON p.id = v.patient_id WHERE v.client_id = ? ORDER BY COALESCE(v.visit_at, v.created_at) DESC LIMIT 100`, cl.id),
    app.db.all<any>(`SELECT a.id, a.ref_no, a.created_at, a.visit_date, a.status, a.assessor_role FROM care_assessments a WHERE a.client_id = ? ORDER BY a.id DESC LIMIT 30`, cl.id),
  ]);
  return mobile(app, t('Care reports'), (
    <>
      <div class="card p-4"><div class="font-semibold">{t('Visit reports')} · സന്ദർശന റിപ്പോർട്ടുകൾ</div>
        {visits.length ? visits.map((v) => <a href={`/family/reports/visit/${v.id}`} class="block border-b border-slate-100 py-2 last:border-0">
          <div class="flex justify-between text-sm"><b>{t(label(v.visit_type))} {t('visit')}</b><span class="text-xs text-slate-500">{dmy((v.visit_at || v.created_at).slice(0, 10))}</span></div>
          <div class="text-xs text-slate-600">{[v.bp && `BP ${v.bp}`, v.sugar && `Sugar ${v.sugar}`, v.pulse && `Pulse ${v.pulse}`, v.spo2 && `SpO₂ ${v.spo2}`, v.temperature && `Temp ${v.temperature}`].filter(Boolean).join(' · ') || v.complaint || '—'}</div>
          <div class="text-[11px] text-slate-400">{v.patient}{v.next_visit ? ` · ${t('next visit')} ${dmy(v.next_visit)}` : ''}{v.status === 'reviewed' ? ` · ✓ ${t('checked by office')}` : ''}</div></a>) : <p class="py-2 text-sm text-slate-500">{t('No visit reports yet.')}</p>}
      </div>
      <div class="card p-4"><div class="font-semibold">{t('Care assessments')}</div>
        {assess.length ? assess.map((a) => <a href={`/family/reports/assessment/${a.id}`} class="flex justify-between border-b border-slate-100 py-2 text-sm last:border-0"><span>{a.ref_no} · {label(a.assessor_role ?? '')}</span><span class="text-xs text-slate-500">{dmy(a.visit_date || a.created_at)}</span></a>) : <p class="py-2 text-sm text-slate-500">{t('No assessments yet.')}</p>}
      </div>
    </>
  ));
});

r.get('/family/reports/visit/:id{[0-9]+}', auth, async (c) => {
  const app = c.get('app');
  const cl = await me(app);
  const v = await app.db.first<any>('SELECT v.*, u.name AS user_name FROM patient_visits v LEFT JOIN users u ON u.id = v.user_id WHERE v.id = ? AND v.client_id = ?', Number(c.req.param('id')), cl.id);
  if (!v) throw notFound();
  const [p, ent] = await Promise.all([app.db.find('patients', v.patient_id), app.db.find('entities', v.entity_id)]);
  // no GPS details for the family
  return c.html(visitPage({ entityName: ent?.name ?? '', v: { ...v, lat: null, distance_m: null, geo_flag: 0 }, patient: p, client: cl, backHref: '/family/reports' }));
});

r.get('/family/reports/assessment/:id{[0-9]+}', auth, async (c) => {
  const app = c.get('app');
  const cl = await me(app);
  const a = await app.db.first<any>('SELECT a.*, u.name AS user_name FROM care_assessments a LEFT JOIN users u ON u.id = a.user_id WHERE a.id = ? AND a.client_id = ?', Number(c.req.param('id')), cl.id);
  if (!a) throw notFound();
  const [ent, patients, st] = await Promise.all([app.db.find('entities', a.entity_id), app.db.all('SELECT id, name, patient_code AS code FROM patients WHERE client_id = ? ORDER BY id', cl.id), a.staff_member_id ? app.db.find('staff_members', a.staff_member_id) : null]);
  const v = JSON.parse(a.data_json || '{}');
  for (const [k] of ASSESS_KEYS) v[k] ??= '';
  return c.html(assessmentPage({
    action: '', readonly: true, entityName: ent?.name ?? '', clientName: cl.name, clientCode: cl.client_code, patients, patientId: a.patient_id,
    staffName: st?.name ?? '—', staffCode: st?.staff_code ?? '—', refNo: a.ref_no, status: a.status, submittedBy: `${a.user_name ?? ''} (${a.assessor_role ?? ''})`,
    submittedAt: dmy(a.created_at, true), geo: '', backHref: '/family/reports', gpsRequired: false,
  } as any, v));
});

/* ---------- activity: attendance, check-in / out, visits, duty changes ---------- */
r.get('/family/activity', auth, async (c) => {
  const app = c.get('app');
  const cl = await me(app);
  const from = addDays(today(), -44);
  const [att, visits, duties] = await Promise.all([
    app.db.all<any>(`SELECT t.date, t.status, t.check_in_at, t.check_out_at, t.leave_reason, s.name AS staff_name FROM attendances t JOIN assignments a ON a.id = t.assignment_id JOIN staff_members s ON s.id = t.staff_member_id WHERE a.client_id = ? AND t.date >= ? ORDER BY t.date DESC`, cl.id, from),
    app.db.all<any>(`SELECT v.visit_type, COALESCE(v.visit_at, v.created_at) AS at, u.name AS by_name FROM patient_visits v LEFT JOIN users u ON u.id = v.user_id WHERE v.client_id = ? AND COALESCE(v.visit_at, v.created_at) >= ?`, cl.id, from),
    app.db.all<any>(`SELECT a.start_date, a.end_date, a.status, s.name AS staff_name FROM assignments a JOIN staff_members s ON s.id = a.staff_member_id WHERE a.client_id = ? AND a.status != 'cancelled' ORDER BY a.start_date DESC LIMIT 20`, cl.id),
  ]);
  const days = new Map<string, any[]>();
  for (const a of att) days.set(a.date, [...(days.get(a.date) ?? []), { kind: 'att', ...a }]);
  for (const v of visits) { const dd = String(v.at).slice(0, 10); days.set(dd, [...(days.get(dd) ?? []), { kind: 'visit', ...v }]); }
  const sorted = [...days.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  const month = att.filter((a) => a.date >= today().slice(0, 7) + '-01');
  const n = (s: string) => month.filter((a) => a.status === s).length;
  return mobile(app, t('Activity'), (
    <>
      <div class="card p-4"><div class="text-xs text-slate-500">{t('This month')}</div>
        <div class="mt-1 grid grid-cols-4 gap-1 text-center">{[['Present', n('present') + n('replacement'), 'text-emerald-700'], ['Half day', n('half_day'), 'text-amber-700'], ['Leave', n('leave'), 'text-slate-600'], ['Absent', n('absent'), 'text-rose-600']].map(([l, v, cls]) =>
          <div class="rounded-lg bg-slate-50 py-1.5"><div class={`text-lg font-bold ${cls}`}>{v}</div><div class="text-[10px] text-slate-500">{t(l as string)}</div></div>)}</div></div>
      <div class="card p-4"><div class="mb-1 font-semibold">{t('Day by day')}</div>
        {sorted.length ? sorted.map(([dd, items]) => <div class="border-b border-slate-100 py-2 last:border-0">
          <div class="text-xs font-semibold text-slate-500">{dmy(dd)}</div>
          {items.map((x: any) => x.kind === 'att'
            ? <div class="flex justify-between text-sm"><span>{x.staff_name}{x.leave_reason ? <span class="text-xs text-slate-500"> · {x.leave_reason}</span> : null}</span><span><Badge v={x.status} tone={x.status === 'present' ? 'green' : x.status === 'absent' ? 'red' : 'amber'} />{x.check_in_at ? <span class="ml-1 text-[11px] text-slate-500">{timeIst(x.check_in_at)}{x.check_out_at ? `–${timeIst(x.check_out_at)}` : ''}</span> : null}</span></div>
            : <div class="text-sm text-sky-700">✚ {t(label(x.visit_type))} {t('visit')}{x.by_name ? ` · ${x.by_name}` : ''} · {timeIst(x.at)}</div>)}
        </div>) : <p class="py-2 text-sm text-slate-500">{t('No activity in the last 45 days.')}</p>}
      </div>
      <div class="card p-4"><div class="mb-1 font-semibold">{t('Service history')}</div>
        {duties.map((d) => <div class="flex justify-between py-1 text-sm"><span>{d.staff_name}</span><span class="text-xs text-slate-500">{dmy(d.start_date)} → {d.status === 'active' ? t('now') : d.end_date ? dmy(d.end_date) : '—'}</span></div>)}
      </div>
    </>
  ));
});

/* ---------- payments: bills, receipts, balance ---------- */
r.get('/family/payments', auth, async (c) => {
  const app = c.get('app');
  const cl = await me(app);
  const st = await clientStatement(app, cl.id);
  // every bill and receipt gets its own private link (used by the buttons below)
  for (const i of st.invoices) if (!i.share_token) { i.share_token = randomToken(18); await app.db.run('UPDATE invoices SET share_token = ? WHERE id = ? AND share_token IS NULL', i.share_token, i.id); }
  for (const x of st.receipts) if (!x.share_token) { x.share_token = randomToken(18); await app.db.run('UPDATE transactions SET share_token = ? WHERE id = ? AND share_token IS NULL', x.share_token, x.id); }
  return mobile(app, t('Payments'), (
    <>
      <div class="grid grid-cols-2 gap-2">
        {[['Total billed', st.total, ''], ['Paid', st.received, 'text-emerald-700'], ['Advance', st.advance, 'text-sky-700'], ['Balance due', st.outstanding, st.outstanding > 0 ? 'text-rose-600' : 'text-emerald-700']].map(([l, v, cls]) =>
          <div class="card p-3"><div class="text-[11px] text-slate-500">{t(l as string)}</div><div class={`text-lg font-bold ${cls}`}>{inr(v as number)}</div></div>)}
      </div>
      {st.pending > 0 ? <p class="text-xs text-amber-700">{inr(st.pending)} {t('received recently — being confirmed by the office.')}</p> : null}
      <div class="card p-4"><div class="mb-1 font-semibold">{t('Bills')}</div>
        {st.invoices.length ? st.invoices.map((i: any) => { const bal = Number(i.amount) - Number(i.paid_amount); return <a href={`/i/${i.share_token}`} class="flex items-center justify-between border-b border-slate-100 py-2 last:border-0">
          <div><div class="text-sm font-medium">{i.invoice_no}</div><div class="text-[11px] text-slate-500">{i.period_start ? `${dmy(i.period_start)} – ${dmy(i.period_end)}` : dmy(i.invoice_date ?? i.created_at)}{i.due_on && bal > 0 ? ` · ${t('due')} ${dmy(i.due_on)}` : ''}</div></div>
          <div class="text-right"><div class="font-semibold">{inr(i.amount)}</div>{bal > 0 ? <div class="text-[11px] font-medium text-rose-600">{inr(bal)} {t('to pay')} →</div> : <div class="text-[11px] text-emerald-700">✓ {t('paid')}</div>}</div></a>; }) : <p class="py-2 text-sm text-slate-500">{t('No bills yet.')}</p>}
      </div>
      <div class="card p-4"><div class="mb-1 font-semibold">{t('Payments made')}</div>
        {st.receipts.length ? st.receipts.map((x: any) => <a href={`/r/${x.share_token}`} class="flex justify-between border-b border-slate-100 py-2 text-sm last:border-0">
          <span>{dmy(x.date)} · {label(x.mode ?? '')}<div class="text-[11px] text-slate-500">{x.voucher_no}{x.status === 'draft' ? ` · ${t('being confirmed')}` : ''}</div></span><b>{inr(x.amount)}</b></a>) : <p class="py-2 text-sm text-slate-500">{t('No payments yet.')}</p>}
      </div>
    </>
  ));
});

export default r;
