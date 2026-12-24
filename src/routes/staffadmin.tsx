// Office side of the staff app: approvals (sign-ups, duty applications, daily work), open duties, work-entry register.
import { router, need, form, notFound, approver } from './_shared';
import { page } from '../lib/render';
import { UserError } from '../lib/app';
import { SERVICE_TYPES } from '../lib/config';
import { addDays, dmy, distanceM, inr, label, monthEnd, monthStart, today } from '../lib/util';
import { Badge, Card, Empty, PostButton } from '../views/ui';
import { Opt } from '../crud/options';
import { approveApplication, decideSignup, decideWorkLog, ensurePatient, internalPayroll, monthDays, rejectApplication, setWorkDuties, summarise, workDuties } from '../services/staffapp';
import { t } from '../i18n';

const r = router();
const SHIFTS: Record<string, string> = { '24h': '24 hours (live-in)', day_12h: 'Day 12 hours', night_12h: 'Night 12 hours', hourly: 'Hourly / visits' };

async function scoped(app: any, table: string, id: number | string) {
  const s = app.access.scope('t');
  const row = await app.db.first(`SELECT t.* FROM ${table} t WHERE t.id = ? AND ${s.sql}`, Number(id), ...s.params);
  if (!row) throw notFound();
  return row;
}

/* ============================ approvals inbox ============================ */
r.get('/staff-approvals', need('staff.approve'), async (c) => {
  const app = c.get('app');
  const s = app.access.scope('t');
  const [signups, apps, logs] = await Promise.all([
    app.db.all(`SELECT t.*, b.name AS branch_name, (SELECT COUNT(*) FROM staff_documents d WHERE d.staff_member_id = t.id) AS docs FROM staff_members t LEFT JOIN branches b ON b.id = t.branch_id WHERE t.approval = 'pending' AND ${s.sql} ORDER BY t.id`, ...s.params),
    app.db.all(`SELECT x.*, st.name AS staff_name, st.phone, st.staff_code, st.experience_years, st.designation, st.home_lat, st.home_lng, st.verification, t.ref_no, t.start_date, t.shift, c.name AS client_name, c.location, c.lat, c.lng, t.id AS open_id
      FROM duty_applications x JOIN open_duties t ON t.id = x.open_duty_id JOIN staff_members st ON st.id = x.staff_member_id JOIN clients c ON c.id = t.client_id
      WHERE x.status = 'applied' AND t.status = 'open' AND ${s.sql} ORDER BY t.start_date, x.id`, ...s.params),
    app.db.all(`SELECT t.*, st.name AS staff_name, st.user_id AS staff_user, c.name AS client_name FROM work_logs t JOIN staff_members st ON st.id = t.staff_member_id LEFT JOIN clients c ON c.id = t.client_id WHERE t.status = 'pending' AND ${s.sql} ORDER BY t.date, st.name LIMIT 300`, ...s.params),
  ]);
  const docUrls = new Map<number, string | null>();
  for (const l of logs) if (l.doc_key) docUrls.set(l.id, await app.fileUrl(l.doc_key));
  return page(app, 'Staff approvals', (
    <div class="space-y-4">
      <Card title={`${t('New nurse sign-ups')} (${signups.length})`} icon="user-plus" cls="overflow-x-auto">
        <table class="tbl w-full"><thead><tr><th>{t('Name')}</th><th>{t('Signed up')}</th><th>{t('Details')}</th><th>{t('ID')}</th><th></th></tr></thead><tbody>
          {signups.length ? signups.map((x) => (
            <tr>
              <td><a class="font-medium text-teal-700" href={`/m/staff/${x.id}`}>{x.name}</a><div class="text-xs text-slate-500">{x.phone} · {x.staff_code}</div></td>
              <td>{dmy(x.signup_at ?? x.created_at, true)}<div class="text-xs text-slate-500">{x.branch_name}</div></td>
              <td class="text-sm">{x.designation}{x.experience_years != null ? ` · ${x.experience_years} ${t('yrs')}` : ''}<div class="text-xs text-slate-500">{[x.home_area, x.district, x.languages].filter(Boolean).join(' · ')}</div></td>
              <td class="text-sm">{label(x.id_proof_type)} ••••{x.id_proof_last4}<div class="text-xs text-slate-500">{x.docs} {t('document(s)')}</div></td>
              <td class="whitespace-nowrap text-right">{!app.access.mayApprove('staff') ? <span class="text-xs text-slate-400">{t('Waiting for an approver.')}</span> : <>
                <PostButton action={`/staff-approvals/signup/${x.id}/approve`} text="Approve" style="p" confirm="Approve this nurse? They can then apply for open duties." cls="!py-1.5 text-sm" />{' '}
                <form method="post" action={`/staff-approvals/signup/${x.id}/reject`} class="mt-1 inline-flex gap-1" data-confirm={t('Reject this sign-up? Their login is switched off.')}><input name="note" class="inp !w-32 !py-1 text-xs" placeholder={t('Reason')} /><button class="btn btn-d !py-1.5 text-sm">{t('Reject')}</button></form></>}
              </td>
            </tr>)) : <Empty cols={5} text="No sign-ups waiting." />}
        </tbody></table>
        <p class="px-4 pb-3 text-xs text-slate-500">{t('Open the name to see the uploaded ID and certificate before approving. Approving makes them active; verify their documents on the staff page.')}</p>
      </Card>

      <Card title={`${t('Duty applications')} (${apps.length})`} icon="briefcase-medical" right={<a href="/open-duties" class="text-sm text-teal-700">{t('Open duties')}</a>} cls="overflow-x-auto">
        <table class="tbl w-full"><thead><tr><th>{t('Open duty')}</th><th>{t('Nurse')}</th><th>{t('Distance from home')}</th><th>{t('Note')}</th><th></th></tr></thead><tbody>
          {apps.length ? apps.map((x) => { const d = distanceM(x.home_lat, x.home_lng, x.lat, x.lng); return (
            <tr>
              <td><a class="text-teal-700" href={`/open-duties/${x.open_id}`}>{x.ref_no}</a><div class="text-xs text-slate-500">{x.client_name} · {dmy(x.start_date)} · {t(SHIFTS[x.shift] ?? x.shift)}</div></td>
              <td><a class="text-teal-700" href={`/m/staff/${x.staff_member_id}`}>{x.staff_name}</a><div class="text-xs text-slate-500">{x.designation}{x.experience_years != null ? ` · ${x.experience_years} ${t('yrs')}` : ''} · <Badge v={x.verification} /></div></td>
              <td>{d === null ? '—' : `${Math.round(d / 100) / 10} km`}</td>
              <td class="text-sm">{x.note ?? ''}</td>
              <td class="whitespace-nowrap text-right">{app.access.mayApprove('staff') ? <><PostButton action={`/staff-approvals/application/${x.id}/approve`} text="Give duty" style="p" confirm="Give this duty to this nurse? The duty is created and other applicants are told." cls="!py-1.5 text-sm" /> <PostButton action={`/staff-approvals/application/${x.id}/reject`} text="Reject" style="g" cls="!py-1.5 text-sm" /></> : <span class="text-xs text-slate-400">{t('Waiting for an approver.')}</span>}</td>
            </tr>); }) : <Empty cols={5} text="No applications waiting." />}
        </tbody></table>
      </Card>

      <Card title={`${t('Daily work entries')} (${logs.length})`} icon="clipboard-pen" right={<a href="/work-logs" class="text-sm text-teal-700">{t('Work register')}</a>} cls="overflow-x-auto">
        <form method="post" action="/staff-approvals/worklog/bulk" id="bulk"></form>
        <table class="tbl w-full"><thead><tr><th><input type="checkbox" onclick="document.querySelectorAll('.wl').forEach(function(x){x.checked=this.checked}.bind(this))" aria-label="all" /></th><th>{t('Date')}</th><th>{t('Staff')}</th><th>{t('Time')}</th><th>{t('Duties')}</th><th>{t('Location')}</th><th></th></tr></thead><tbody>
          {logs.length ? logs.map((x) => (
            <tr>
              <td>{x.staff_user === app.user!.id && !app.access.isOwner ? null : <input type="checkbox" class="wl" name="ids" value={x.id} form="bulk" />}</td>
              <td class="whitespace-nowrap">{dmy(x.date)}</td>
              <td><a class="text-teal-700" href={`/work-logs/staff/${x.staff_member_id}?month=${x.date.slice(0, 7)}`}>{x.staff_name}</a></td>
              <td class="whitespace-nowrap">{x.in_time}–{x.out_time}<div class="text-xs text-slate-500">{Math.floor(x.minutes / 60)}h {x.minutes % 60}m</div></td>
              <td class="text-sm">{(JSON.parse(x.duty_types || '[]') as string[]).join(', ')}{x.client_name ? <div class="text-xs text-slate-500">{x.client_name}</div> : null}{x.details ? <div class="text-xs text-slate-600">{x.details}</div> : null}{docUrls.get(x.id) ? <a href={docUrls.get(x.id)!} target="_blank" class="text-xs text-teal-700 underline">{t('document')}</a> : null}</td>
              <td>{x.lat != null ? <a class="text-xs text-teal-700 underline" target="_blank" href={`https://www.google.com/maps?q=${x.lat},${x.lng}`}>{t('map')}{x.accuracy ? ` ±${x.accuracy}m` : ''}</a> : <span class="text-xs text-slate-400">{t('none')}</span>}</td>
              <td class="whitespace-nowrap text-right">{!app.access.mayApprove('staff') ? <span class="text-xs text-slate-400">{t('Waiting for an approver.')}</span> : x.staff_user === app.user!.id && !app.access.isOwner ? <span class="text-xs text-slate-400">{t('your own')}</span> : <>
                <PostButton action={`/staff-approvals/worklog/${x.id}/approve`} text="Approve" style="p" cls="!py-1.5 text-sm" />{' '}
                <form method="post" action={`/staff-approvals/worklog/${x.id}/reject`} class="mt-1 inline-flex gap-1"><input name="note" required class="inp !w-28 !py-1 text-xs" placeholder={t('Reason')} /><button class="btn btn-d !py-1.5 text-sm">{t('Reject')}</button></form></>}</td>
            </tr>)) : <Empty cols={7} text="No work entries waiting." />}
        </tbody></table>
        {logs.length && app.access.mayApprove('staff') ? <div class="border-t border-slate-100 px-4 py-3"><button form="bulk" class="btn btn-p text-sm">{t('Approve ticked entries')}</button></div> : null}
      </Card>
    </div>
  ));
});

r.post('/staff-approvals/signup/:id/:d{approve|reject}', approver('staff'), async (c) => {
  const app = c.get('app');
  const st = await scoped(app, 'staff_members', c.req.param('id'));
  const approve = c.req.param('d') === 'approve';
  await decideSignup(app, st.id, approve, String((await form(c)).get('note') ?? '').trim() || null);
  return app.back({ ok: approve ? `${st.name} is approved and active.${st.user_id ? '' : ' To give app access, open their name and press “Create field-app login”.'}` : `${st.name}'s sign-up was rejected.` });
});

r.post('/staff-approvals/application/:id/:d{approve|reject}', approver('staff'), async (c) => {
  const app = c.get('app');
  const a = await app.db.find('duty_applications', Number(c.req.param('id')));
  if (!a) throw notFound();
  const o = await scoped(app, 'open_duties', a.open_duty_id);
  if (c.req.param('d') === 'reject') { await rejectApplication(app, a.id); return app.back({ ok: 'Application rejected.' }); }
  const id = await approveApplication(app, a.id);
  return app.back({ ok: `Duty created from ${o.ref_no}.` }, `/m/duties/${id}`);
});

r.post('/staff-approvals/worklog/bulk', approver('staff'), async (c) => {
  const app = c.get('app');
  const ids = (await form(c)).getAll('ids').map(Number).filter(Boolean);
  if (!ids.length) throw new UserError('Tick the entries to approve.');
  let n = 0;
  for (const id of ids) { await scoped(app, 'work_logs', id); await decideWorkLog(app, id, true, null); n++; }
  return app.back({ ok: `${n} entr${n === 1 ? 'y' : 'ies'} approved.` });
});

r.post('/staff-approvals/worklog/:id/:d{approve|reject}', approver('staff'), async (c) => {
  const app = c.get('app');
  const w = await scoped(app, 'work_logs', c.req.param('id'));
  const approve = c.req.param('d') === 'approve';
  await decideWorkLog(app, w.id, approve, String((await form(c)).get('note') ?? '').trim().slice(0, 300) || null);
  return app.back({ ok: approve ? 'Approved — counted as present.' : 'Rejected — the staff member is told why.' });
});

/* ============================ open duties ============================ */
r.get('/open-duties', need('care'), async (c) => {
  const app = c.get('app');
  const s = app.access.scope('t');
  const status = ['open', 'filled', 'cancelled'].includes(c.req.query('status') ?? '') ? c.req.query('status')! : 'open';
  const rows = await app.db.all(`SELECT t.*, c.name AS client_name, c.location, p.name AS patient_name, a.duty_code,
      (SELECT COUNT(*) FROM duty_applications x WHERE x.open_duty_id = t.id AND x.status = 'applied') AS n
    FROM open_duties t JOIN clients c ON c.id = t.client_id LEFT JOIN patients p ON p.id = t.patient_id LEFT JOIN assignments a ON a.id = t.assignment_id
    WHERE t.status = ? AND ${s.sql} ORDER BY t.start_date DESC, t.id DESC LIMIT 200`, status, ...s.params);
  return page(app, 'Open duties', (
    <Card title="Open duties" icon="briefcase-medical" right={<a href="/open-duties/new" class="btn btn-p !py-1.5 text-sm">+ {t('Post an open duty')}</a>} cls="overflow-x-auto">
      <div class="flex gap-2 px-4 pb-2">{['open', 'filled', 'cancelled'].map((k) => <a href={`/open-duties?status=${k}`} class={`rounded-lg px-3 py-1 text-sm ${status === k ? 'bg-teal-700 text-white' : 'ring-1 ring-slate-200'}`}>{t(label(k))}</a>)}</div>
      <table class="tbl w-full"><thead><tr><th>{t('Ref')}</th><th>{t('Client / patient')}</th><th>{t('Shift')}</th><th>{t('From')}</th><th>{t('Pay / day')}</th><th>{t('Applied')}</th><th>{t('Duty')}</th></tr></thead><tbody>
        {rows.length ? rows.map((o) => (
          <tr><td><a class="text-teal-700" href={`/open-duties/${o.id}`}>{o.ref_no}</a></td><td>{o.client_name}<div class="text-xs text-slate-500">{o.patient_name ?? ''}{o.location ? ` · ${o.location}` : ''}</div></td>
            <td>{t(SHIFTS[o.shift] ?? o.shift)}</td><td>{dmy(o.start_date)}</td><td>{inr(o.staff_rate)}</td><td>{o.n ? <b class="text-teal-700">{o.n}</b> : '0'}</td><td>{o.duty_code ? <a class="text-teal-700" href={`/m/duties/${o.assignment_id}`}>{o.duty_code}</a> : '—'}</td></tr>
        )) : <Empty cols={7} text="No open duties." />}
      </tbody></table>
      <p class="px-4 pb-3 text-xs text-slate-500">{t('Approved nurses of this business see open duties in their app (area, patient needs, shift, dates and their pay — never the client name, phone or the client rate) and apply. Approve one in Staff approvals.')}</p>
    </Card>
  ));
});

r.get('/open-duties/new', need('care'), async (c) => {
  const app = c.get('app');
  const clients = await Opt.clients(app);
  const cid = c.req.query('client_id') ?? '';
  return page(app, 'Post an open duty', (
    <form method="post" action="/open-duties" class="card mx-auto max-w-2xl space-y-4 p-5">
      <h1 class="text-lg font-semibold">{t('Post an open duty')}<span class="block text-sm font-normal text-slate-500">{t('Nurses apply from their app; you pick one and the duty is created.')}</span></h1>
      <label class="block text-sm font-medium">{t('Client')} *<select name="client_id" required class="inp mt-1"><option value="">—</option>{Object.entries(clients).map(([k, v]) => <option value={k} selected={k === cid}>{v}</option>)}</select></label>
      <div class="grid gap-4 sm:grid-cols-2">
        <label class="block text-sm font-medium">{t('Service')}<select name="service_type" class="inp mt-1"><option value="">—</option>{Object.entries(SERVICE_TYPES).map(([k, v]) => <option value={k}>{t(v)}</option>)}</select></label>
        <label class="block text-sm font-medium">{t('Shift')} *<select name="shift" required class="inp mt-1">{Object.entries(SHIFTS).map(([k, v]) => <option value={k}>{t(v)}</option>)}</select></label>
        <label class="block text-sm font-medium">{t('Start date')} *<input type="date" name="start_date" required min={today()} value={addDays(today(), 1)} class="inp mt-1" /></label>
        <label class="block text-sm font-medium">{t('End date')}<input type="date" name="end_date" class="inp mt-1" /></label>
        <label class="block text-sm font-medium">{t('Client charge per day (₹)')} *<input type="number" name="client_rate" required min="0" step="any" class="inp mt-1" /></label>
        <label class="block text-sm font-medium">{t('Staff pay per day (₹)')} *<input type="number" name="staff_rate" required min="0" step="any" class="inp mt-1" /></label>
        <label class="block text-sm font-medium">{t('Billing / salary cycle (days)')}<input type="number" name="cycle_days" min="1" max="31" value="28" class="inp mt-1" /></label>
        <label class="block text-sm font-medium">{t('Preferred nurse gender')}<select name="pref_gender" class="inp mt-1"><option value="">{t('Any')}</option><option value="female">{t('Female')}</option><option value="male">{t('Male')}</option></select></label>
      </div>
      <label class="block text-sm font-medium">{t('Requirements shown to nurses')}<textarea name="requirements" rows={2} maxlength={600} class="inp mt-1" placeholder={t('e.g. Ryles tube feeding, Malayalam speaking, 2+ years experience')}></textarea></label>
      <label class="block text-sm font-medium">{t('Duty scope (copied to the duty)')}<textarea name="notes" rows={2} maxlength={1000} class="inp mt-1"></textarea></label>
      <button class="btn btn-p">{t('Post to all nurses')}</button>
    </form>
  ));
});

r.post('/open-duties', need('care'), async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const cl = await scoped(app, 'clients', String(f.get('client_id') ?? 0));
  const n = (k: string) => (f.get(k) === '' || f.get(k) === null ? null : Number(f.get(k)));
  const start = String(f.get('start_date') ?? ''), end = String(f.get('end_date') ?? '') || null;
  const shift = String(f.get('shift') ?? '');
  if (!(shift in SHIFTS)) throw new UserError('Choose the shift.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || start < addDays(today(), -1)) throw new UserError('Choose a start date from today.');
  if (end && end < start) throw new UserError('End date is before the start date.');
  const cr = n('client_rate'), sr = n('staff_rate'), cyc = n('cycle_days') ?? 28;
  if (cr === null || sr === null || cr < 0 || sr < 0) throw new UserError('Enter the client charge and staff pay per day.');
  if (!Number.isInteger(cyc) || cyc < 1 || cyc > 31) throw new UserError('Cycle must be 1 to 31 days.');
  const p = await ensurePatient(app, cl);
  const st = String(f.get('service_type') ?? '');
  const id = await app.insert('open_duties', {
    entity_id: cl.entity_id, branch_id: cl.branch_id, ref_no: await app.nextCode(cl.entity_id, 'OD'), client_id: cl.id, patient_id: p?.id ?? null,
    service_type: st in SERVICE_TYPES ? st : cl.service_type ?? null, shift, start_date: start, end_date: end, cycle_days: cyc, client_rate: cr, staff_rate: sr,
    pref_gender: ['female', 'male'].includes(String(f.get('pref_gender'))) ? String(f.get('pref_gender')) : cl.pref_gender ?? null,
    requirements: String(f.get('requirements') ?? '').trim().slice(0, 600) || null, notes: String(f.get('notes') ?? '').trim().slice(0, 1000) || null, created_by: app.user!.id,
  });
  return app.back({ ok: 'Open duty posted. Approved nurses can now apply from their app.' }, `/open-duties/${id}`);
});

r.get('/open-duties/:id{[0-9]+}', need('care'), async (c) => {
  const app = c.get('app');
  const o = await scoped(app, 'open_duties', c.req.param('id'));
  const cl = await app.db.find('clients', o.client_id);
  const p = o.patient_id ? await app.db.find('patients', o.patient_id) : null;
  const apps = await app.db.all(`SELECT x.*, s.name, s.phone, s.staff_code, s.designation, s.experience_years, s.gender, s.languages, s.verification, s.home_lat, s.home_lng,
      (SELECT COUNT(*) FROM staff_documents d WHERE d.staff_member_id = s.id AND d.status = 'valid') AS docs
    FROM duty_applications x JOIN staff_members s ON s.id = x.staff_member_id WHERE x.open_duty_id = ? ORDER BY x.status = 'applied' DESC, x.id`, o.id);
  const mayDecide = app.access.mayApprove('staff');
  const pool = o.status === 'open' ? await app.db.all<any>(`SELECT s.id, s.name, s.staff_code, s.home_area FROM staff_members s WHERE s.entity_id = ? AND s.approval = 'approved' AND s.status = 'available' AND s.staff_type = 'nurse'
    AND s.id NOT IN (SELECT staff_member_id FROM duty_applications WHERE open_duty_id = ?) ORDER BY s.name LIMIT 300`, o.entity_id, o.id) : [];
  return page(app, o.ref_no, (
    <div class="space-y-4">
      <div class="card p-5">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div><div class="text-xs uppercase text-slate-500">{t('Open duty')} · {o.ref_no}</div><h1 class="text-xl font-semibold">{cl.name}</h1>
            <div class="text-sm text-slate-600">{p ? `${p.name} · ${p.patient_code} · ` : ''}{cl.location ?? ''}</div>
            <div class="mt-2 text-sm">{t(SHIFTS[o.shift] ?? o.shift)} · {dmy(o.start_date)} → {o.end_date ? dmy(o.end_date) : t('ongoing')} · {SERVICE_TYPES[o.service_type] ?? ''}</div>
            <div class="text-sm">{t('Client')} {inr(o.client_rate)} / {t('Staff')} {inr(o.staff_rate)} {t('per day')}</div>
            {o.requirements ? <div class="mt-1 whitespace-pre-line text-sm text-slate-600">{o.requirements}</div> : null}</div>
          <div class="text-right"><Badge v={o.status} />{o.assignment_id ? <div class="mt-1"><a class="text-sm text-teal-700" href={`/m/duties/${o.assignment_id}`}>{t('Open the duty')}</a></div> : null}
            {o.status === 'open' ? <div class="mt-2"><PostButton action={`/open-duties/${o.id}/cancel`} text="Cancel posting" style="d" confirm="Cancel this open duty? Applicants are told." cls="!py-1.5 text-sm" /></div> : null}</div>
        </div>
      </div>
      <Card title={`${t('Applicants')} (${apps.length})`} cls="overflow-x-auto">
        <table class="tbl w-full"><thead><tr><th>{t('Nurse')}</th><th>{t('Experience')}</th><th>{t('Documents')}</th><th>{t('Distance')}</th><th>{t('Status')}</th><th></th></tr></thead><tbody>
          {apps.length ? apps.map((x) => { const d = distanceM(x.home_lat, x.home_lng, cl.lat, cl.lng); return (
            <tr><td><a class="text-teal-700" href={`/m/staff/${x.staff_member_id}`}>{x.name}</a><div class="text-xs text-slate-500">{x.phone} · {x.designation} · {t(label(x.gender))}{x.languages ? ` · ${x.languages}` : ''}</div>{x.note ? <div class="text-xs text-slate-600">“{x.note}”</div> : null}</td>
              <td>{x.experience_years ?? '—'}</td><td>{x.docs} · <Badge v={x.verification} /></td><td>{d === null ? '—' : `${Math.round(d / 100) / 10} km`}</td><td><Badge v={x.status} /></td>
              <td class="whitespace-nowrap text-right">{mayDecide && x.status === 'applied' && o.status === 'open' ? <><PostButton action={`/staff-approvals/application/${x.id}/approve`} text="Give duty" style="p" confirm="Give this duty to this nurse?" cls="!py-1.5 text-sm" /> <PostButton action={`/staff-approvals/application/${x.id}/reject`} text="Reject" style="g" cls="!py-1.5 text-sm" /></> : null}</td></tr>); })
            : <Empty cols={6} text="No one has applied yet." />}
        </tbody></table>
        {pool.length ? <form method="post" action={`/open-duties/${o.id}/offer`} class="flex flex-wrap items-center gap-2 border-t border-slate-100 p-4">
          <span class="text-sm font-medium">{t('Offer directly to an available nurse')}</span>
          <select name="staff_member_id" class="inp !w-auto">{pool.map((x) => <option value={x.id}>{x.name} · {x.staff_code}{x.home_area ? ` · ${x.home_area}` : ''}</option>)}</select>
          <button class="btn btn-g">{t('Send offer')}</button><span class="text-xs text-slate-500">{t('She accepts or declines in the app; an accepted offer appears above as an application to confirm.')}</span>
        </form> : null}
      </Card>
    </div>
  ));
});

r.post('/open-duties/:id/cancel', need('care'), async (c) => {
  const app = c.get('app');
  const o = await scoped(app, 'open_duties', c.req.param('id'));
  if (o.status !== 'open') throw new UserError('Only an open posting can be cancelled.');
  await app.patch('open_duties', o.id, { status: 'cancelled' }, o);
  const users = await app.db.all(`SELECT s.user_id, x.id FROM duty_applications x JOIN staff_members s ON s.id = x.staff_member_id WHERE x.open_duty_id = ? AND x.status = 'applied'`, o.id);
  for (const u of users) {
    await app.db.run(`UPDATE duty_applications SET status = 'rejected', decided_by = ?, decided_at = ? WHERE id = ?`, app.user!.id, app.now(), u.id);
    if (u.user_id) await app.alert('duty_application', `Open duty ${o.ref_no} was cancelled by the office.`, { user_id: u.user_id, entity_id: o.entity_id, url: '/jobs' });
  }
  return app.back({ ok: 'Posting cancelled.' }, '/open-duties');
});

/* ============================ work register (internal staff) ============================ */
r.get('/work-logs', need('staff.approve', 'payroll'), async (c) => {
  const app = c.get('app');
  const month = /^\d{4}-\d{2}$/.test(c.req.query('month') ?? '') ? `${c.req.query('month')}-01` : monthStart(today());
  const s = app.access.scope('t');
  const staff = await app.db.all(`SELECT t.* FROM staff_members t WHERE t.staff_type = 'internal' AND t.approval = 'approved' AND ${s.sql} ORDER BY t.name`, ...s.params);
  const rows: any[] = [];
  for (const st of staff) rows.push({ st, sum: summarise(await monthDays(app, st, month)) });
  const ws = app.access.workspace;
  const duties = ws ? await workDuties(app, ws.id) : [];
  const prev = addDays(month, -1).slice(0, 7), next = addDays(month, 32).slice(0, 7);
  const lastMonth = addDays(monthStart(today()), -1).slice(0, 7);
  return page(app, 'Work register', (
    <div class="space-y-4">
      <Card title="Daily work — internal staff" icon="clipboard-pen" right={<span class="flex items-center gap-2 text-sm"><a href={`/work-logs?month=${prev}`}>‹</a><b>{month.slice(0, 7)}</b><a href={`/work-logs?month=${next}`}>›</a></span>} cls="overflow-x-auto">
        <table class="tbl w-full"><thead><tr><th>{t('Staff')}</th><th>{t('Present')}</th><th>{t('Pending')}</th><th>{t('Absent')}</th><th>{t('Monthly salary')}</th><th>{t('Earned so far')}</th></tr></thead><tbody>
          {rows.length ? rows.map(({ st, sum }) => { const dim = Number(monthEnd(month).slice(8)); return (
            <tr><td><a class="text-teal-700" href={`/work-logs/staff/${st.id}?month=${month.slice(0, 7)}`}>{st.name}</a><div class="text-xs text-slate-500">{st.designation}</div></td>
              <td class="font-medium text-emerald-700">{sum.present}</td><td class={sum.pending ? 'font-medium text-amber-700' : ''}>{sum.pending}</td><td class={sum.absent ? 'text-rose-600' : ''}>{sum.absent}</td>
              <td>{st.monthly_salary ? inr(st.monthly_salary) : <span class="text-xs text-rose-600">{t('not set')}</span>}</td><td>{st.monthly_salary ? inr(Math.round(Number(st.monthly_salary) / dim * sum.present)) : '—'}</td></tr>); })
            : <Empty cols={6} text="No internal staff. Set Staff type = Internal staff on a staff record and create their app login." />}
        </tbody></table>
        <p class="px-4 pb-3 text-xs text-slate-500">{t('Salary = monthly salary ÷ days in the month × approved days. Every day counts; a day without an approved entry is absent.')}</p>
      </Card>
      <div class="grid gap-4 lg:grid-cols-2">
        {app.can('payroll') ? (
          <Card title="Make monthly salaries" icon="wallet">
            <form method="post" action="/work-logs/payroll" class="flex flex-wrap items-end gap-2 p-4 pt-0">
              <label class="text-sm">{t('Month')}<input type="month" name="month" value={lastMonth} max={lastMonth} class="inp mt-1" /></label>
              <button class="btn btn-p" data-confirm={t('Create draft salaries for internal staff for this month?')}>{t('Create draft salaries')}</button>
            </form>
            <p class="px-4 pb-3 text-xs text-slate-500">{t('Draft salaries go to the Salary register for approval and payment as usual. Staff with entries still waiting for approval are skipped until they are decided.')}</p>
          </Card>) : null}
        {ws && app.can('staff.approve') ? (
          <Card title="Duty list for daily entries" icon="list-checks">
            <form method="post" action="/work-logs/duties" class="space-y-2 p-4 pt-0">
              <textarea name="list" rows={8} class="inp font-mono text-sm">{duties.join('\n')}</textarea>
              <p class="text-xs text-slate-500">{t('One duty per line. Staff tick these in their daily entry. Keep "Other" so unusual work can be described.')}</p>
              <button class="btn btn-g">{t('Save list')}</button>
            </form>
          </Card>) : null}
      </div>
    </div>
  ));
});

r.get('/work-logs/staff/:id', need('staff.approve', 'payroll'), async (c) => {
  const app = c.get('app');
  const st = await scoped(app, 'staff_members', c.req.param('id'));
  const month = /^\d{4}-\d{2}$/.test(c.req.query('month') ?? '') ? `${c.req.query('month')}-01` : monthStart(today());
  const days = await monthDays(app, st, month);
  const sum = summarise(days);
  const tone: Record<string, string> = { present: 'green', pending: 'amber', absent: 'red', not_yet: 'slate', before_start: 'slate' };
  return page(app, `${st.name} · work`, (
    <Card title={`${st.name} — ${month.slice(0, 7)}`} right={<span class="text-sm">{t('Present')} <b>{sum.present}</b> · {t('Pending')} <b>{sum.pending}</b> · {t('Absent')} <b>{sum.absent}</b></span>} cls="overflow-x-auto">
      <table class="tbl w-full"><thead><tr><th>{t('Date')}</th><th>{t('Day')}</th><th>{t('Time')}</th><th>{t('Duties')}</th><th>{t('Decision')}</th></tr></thead><tbody>
        {days.filter((d) => d.state !== 'before_start').map((d) => (
          <tr><td class="whitespace-nowrap">{dmy(d.date)}</td><td><Badge v={label(d.state)} tone={tone[d.state]} /></td><td>{d.log ? `${d.log.in_time}–${d.log.out_time}` : '—'}</td>
            <td class="text-sm">{d.log ? (JSON.parse(d.log.duty_types || '[]') as string[]).join(', ') : ''}{d.log?.details ? <div class="text-xs text-slate-500">{d.log.details}</div> : null}</td>
            <td class="text-xs">{d.log?.decision_note ?? ''}{d.log?.status === 'pending' && app.access.mayApprove('staff') && st.user_id !== app.user!.id ? <PostButton action={`/staff-approvals/worklog/${d.log.id}/approve`} text="Approve" style="p" cls="!py-1 text-xs" /> : null}</td></tr>
        ))}
      </tbody></table>
    </Card>
  ));
});

r.post('/work-logs/payroll', need('payroll'), async (c) => {
  const app = c.get('app');
  const m = String((await form(c)).get('month') ?? '');
  if (!/^\d{4}-\d{2}$/.test(m)) throw new UserError('Choose the month.');
  const ws = app.access.workspace;
  if (!ws) throw new UserError('Open a business first.');
  const out = await internalPayroll(app, ws.id, `${m}-01`);
  const msg = `${out.made.length} draft salar${out.made.length === 1 ? 'y' : 'ies'} created.${out.skipped.length ? ` Skipped: ${out.skipped.join('; ')}.` : ''}`;
  return app.back(out.skipped.length ? { warn: msg } : { ok: msg }, out.made.length ? '/m/salaries?status=draft' : undefined);
});

r.post('/work-logs/duties', need('staff.approve'), async (c) => {
  const app = c.get('app');
  const ws = app.access.workspace;
  if (!ws) throw new UserError('Open a business first.');
  await setWorkDuties(app, ws.id, String((await form(c)).get('list') ?? '').split('\n'));
  return app.back({ ok: 'Duty list saved.' });
});

export default r;
