// Staff app pages: open duties (nurses), daily work entry (internal staff), my profile & documents, my reports.
import { attendanceCard } from '../views/attcard';
import { raw } from 'hono/html';
import { router, auth, form } from './_shared';
import { mobile } from '../lib/render';
import { UserError } from '../lib/app';
import { SERVICE_TYPES, STAFF_DOC_TYPES, WORK_LOG_BACK_DAYS } from '../lib/config';
import { addDays, dmy, inr, label, monthStart, today } from '../lib/util';
import { Badge } from '../views/ui';
import { applyForDuty, monthDays, myStaff, openDutiesFor, readGps, saveWorkLog, summarise, upload, withdrawApplication, workDuties } from '../services/staffapp';
import { gpsScript } from '../views/careforms';
import { t } from '../i18n';

const r = router();

async function me(app: any) {
  const st = await myStaff(app);
  if (!st) throw new UserError('No staff record is linked to your login. Contact the office.');
  return st;
}

const SHIFTS: Record<string, string> = { '24h': '24 hours (live-in)', day_12h: 'Day 12 hours', night_12h: 'Night 12 hours', hourly: 'Hourly / visits' };

/* ============================ open duties ============================ */
r.get('/jobs', auth, async (c) => {
  const app = c.get('app');
  const st = await me(app);
  if (st.approval !== 'approved') return c.redirect('/field');
  const list = await openDutiesFor(app, st);
  const mine = await app.db.all(`SELECT x.*, o.ref_no, o.start_date, o.status AS duty_status FROM duty_applications x JOIN open_duties o ON o.id = x.open_duty_id WHERE x.staff_member_id = ? ORDER BY x.id DESC LIMIT 10`, st.id);
  return mobile(app, t('Open duties'), (
    <>
      <div class="card p-4"><div class="text-lg font-semibold">{t('Open duties')}<span class="block text-xs font-normal text-slate-500">ലഭ്യമായ ഡ്യൂട്ടികൾ · {t('Apply; the office picks one nurse and confirms.')}</span></div></div>
      {list.length ? list.map((o) => (
        <div class="card p-4">
          <div class="flex items-start justify-between gap-2">
            <div><div class="font-semibold">{SERVICE_TYPES[o.service_type] ?? t('Care duty')} · {t(SHIFTS[o.shift] ?? o.shift)}</div>
              <div class="text-sm text-slate-600">{o.area ?? '—'}{o.branch_name ? ` · ${o.branch_name}` : ''}</div></div>
            <div class="text-right"><div class="text-lg font-bold text-emerald-700">{inr(o.staff_rate)}</div><div class="text-[11px] text-slate-500">{t('per day')}</div></div>
          </div>
          <div class="mt-2 text-sm">{t('From')} <b>{dmy(o.start_date)}</b>{o.end_date ? <> {t('to')} <b>{dmy(o.end_date)}</b></> : ` · ${t('ongoing')}`}</div>
          {o.patient_age || o.patient_gender || o.main_concern ? <div class="mt-1 text-sm text-slate-600">{t('Patient')}: {[o.patient_age ? `${o.patient_age} yrs` : '', o.patient_gender ? t(label(o.patient_gender)) : '', o.main_concern].filter(Boolean).join(' · ')}</div> : null}
          {o.pref_gender ? <div class="text-xs text-slate-500">{t('Preferred')}: {t(label(o.pref_gender))} {t('nurse')}</div> : null}
          {o.requirements ? <div class="mt-1 whitespace-pre-line text-xs text-slate-600">{o.requirements}</div> : null}
          <div class="mt-1 text-xs text-slate-400">{o.ref_no} · {o.applicants} {t('applied')}</div>
          {o.my_status === 'applied' ? (
            <form method="post" action={`/jobs/${o.id}/withdraw`} class="mt-3 flex items-center gap-2"><Badge v="applied" tone="amber" /><span class="text-xs text-slate-500">{t('Waiting for the office')}</span><button class="btn btn-g ml-auto !py-1.5 text-sm">{t('Withdraw')}</button></form>
          ) : o.my_status === 'rejected' ? <div class="mt-3"><Badge v="not selected" tone="slate" /></div> : (
            <form method="post" action={`/jobs/${o.id}/apply`} class="mt-3 space-y-2">
              <input name="note" maxlength={200} class="inp" placeholder={t('Note for the office (optional)')} />
              <button class="btn btn-p w-full">{t('Apply for this duty')} · അപേക്ഷിക്കുക</button>
            </form>
          )}
        </div>
      )) : <div class="card p-6 text-center text-sm text-slate-500">{t('No open duties right now. Check again later.')}</div>}
      {mine.length ? (
        <div class="card p-4"><div class="mb-2 font-semibold">{t('My applications')}</div>
          <table class="tbl w-full">{mine.map((x) => <tr><td>{x.ref_no}</td><td>{dmy(x.start_date)}</td><td><Badge v={x.status === 'approved' ? 'approved' : x.status} /></td></tr>)}</table></div>
      ) : null}
    </>
  ));
});

r.post('/jobs/:id/apply', auth, async (c) => {
  const app = c.get('app');
  const st = await me(app);
  const note = String((await form(c)).get('note') ?? '').trim().slice(0, 200) || null;
  await applyForDuty(app, st, Number(c.req.param('id')), note);
  return app.back({ ok: 'Applied. The office will confirm if you get this duty.' }, '/jobs');
});

r.post('/jobs/:id/withdraw', auth, async (c) => {
  const app = c.get('app');
  await withdrawApplication(app, await me(app), Number(c.req.param('id')));
  return app.back({ ok: 'Application withdrawn.' }, '/jobs');
});

/* ============================ daily work entry ============================ */
const tone: Record<string, string> = { present: 'bg-emerald-100 text-emerald-800', pending: 'bg-amber-100 text-amber-800', absent: 'bg-rose-100 text-rose-800', not_yet: 'bg-slate-100 text-slate-400', before_start: 'bg-white text-slate-300' };

r.get('/worklog', auth, async (c) => {
  const app = c.get('app');
  const st = await me(app);
  if (st.staff_type !== 'internal') throw new UserError('Daily work entry is for internal staff. Ask the office if you should be set up as internal staff.');
  if (st.approval !== 'approved') return c.redirect('/field');
  const date = /^\d{4}-\d{2}-\d{2}$/.test(c.req.query('date') ?? '') ? c.req.query('date')! : today();
  const month = /^\d{4}-\d{2}$/.test(c.req.query('month') ?? '') ? `${c.req.query('month')}-01` : monthStart(date);
  const [log, list, days, clients] = await Promise.all([
    app.db.first('SELECT * FROM work_logs WHERE staff_member_id = ? AND date = ?', st.id, date),
    workDuties(app, st.entity_id),
    monthDays(app, st, month),
    app.db.all(`SELECT id, name, location FROM clients WHERE entity_id = ? AND status = 'active' ORDER BY name LIMIT 500`, st.entity_id),
  ]);
  const sum = summarise(days);
  // "same as last time": prefill a new entry from the latest earlier entry
  const prev0 = !log && c.req.query('copy') ? await app.db.first<any>('SELECT * FROM work_logs WHERE staff_member_id = ? AND date < ? ORDER BY date DESC LIMIT 1', st.id, date) : null;
  const src = log ?? (prev0 ? { ...prev0, details: prev0.details, status: null, doc_key: null } : null);
  const picked: string[] = src?.duty_types ? JSON.parse(src.duty_types) : [];
  const locked = log?.status === 'approved';
  const docUrl = log?.doc_key ? await app.fileUrl(log.doc_key) : null;
  const prev = addDays(month, -1).slice(0, 7), next = addDays(addDays(month, 32), 0).slice(0, 7);
  return mobile(app, t('Daily work'), (
    <>
      <div class="card p-4">
        <div class="flex items-center justify-between"><div class="text-lg font-semibold">{t('Daily work entry')}<span class="block text-xs font-normal text-slate-500">ദിവസേനയുള്ള ജോലി രേഖ</span></div>
          <form method="get"><input type="date" name="date" value={date} min={addDays(today(), -WORK_LOG_BACK_DAYS)} max={today()} class="inp !w-auto !py-1.5 text-sm" onchange="this.form.submit()" /></form></div>
        {log ? <div class="mt-2 text-sm">{t('Status')}: <Badge v={log.status === 'approved' ? 'present' : log.status} />{log.decision_note ? <span class="block text-xs text-rose-700">{log.decision_note}</span> : null}</div> : null}
        <p class="mt-2 text-xs text-slate-500">{t('Present is marked only after your manager approves. A day without an entry counts as absent.')}<span class="block">മാനേജർ അംഗീകരിച്ചാൽ മാത്രം ഹാജർ; രേഖപ്പെടുത്താത്ത ദിവസം ഹാജരില്ല.</span></p>
      </div>
      <form method="post" action="/worklog" enctype="multipart/form-data" class="card space-y-3 p-4" data-gps>
        <input type="hidden" name="lat" /><input type="hidden" name="lng" /><input type="hidden" name="accuracy" /><input type="hidden" name="date" value={date} />
        {!log ? <a href={`/worklog?date=${date}&copy=1`} class="btn btn-g w-full text-sm"><i data-lucide="copy"></i>{t('Same as my last entry')}</a> : null}
        <fieldset disabled={locked} class="space-y-3">
          <div class="grid grid-cols-2 gap-3">
            <label class="block text-sm font-medium">{t('In time')}<span class="block text-xs font-normal text-slate-500">വന്ന സമയം</span><input type="time" name="in_time" required value={src?.in_time ?? ''} class="inp mt-1" /></label>
            <label class="block text-sm font-medium">{t('Out time')}<span class="block text-xs font-normal text-slate-500">പോയ സമയം</span><input type="time" name="out_time" required value={src?.out_time ?? ''} class="inp mt-1" /></label>
          </div>
          <div><div class="text-sm font-medium">{t('Duties done')}<span class="block text-xs font-normal text-slate-500">ചെയ്ത ജോലികൾ (ഒന്നോ അതിലധികമോ)</span></div>
            <div class="mt-1 grid grid-cols-2 gap-1.5">{list.map((d) => <label class="flex items-start gap-2 rounded-lg border border-slate-200 p-2 text-sm"><input type="checkbox" name="duty_types" value={d} checked={picked.includes(d)} class="mt-0.5 h-4 w-4" />{t(d)}</label>)}</div></div>
          <label class="block text-sm font-medium">{t('Client (if the work was for one)')}<select name="client_id" class="inp mt-1"><option value="">—</option>{clients.map((cl) => <option value={cl.id} selected={src?.client_id === cl.id}>{cl.name}{cl.location ? ` · ${cl.location}` : ''}</option>)}</select></label>
          <label class="block text-sm font-medium">{t('Details')}<span class="block text-xs font-normal text-slate-500">വിശദാംശം</span><textarea name="details" rows={3} maxlength={1500} class="inp mt-1">{src?.details ?? ''}</textarea></label>
          <label class="block text-sm font-medium">{t('Document / photo (optional)')}<input type="file" name="doc" accept="image/*,application/pdf" class="inp mt-1" />{docUrl ? <a href={docUrl} target="_blank" class="mt-1 block text-xs text-teal-700 underline">{t('View the attached document')}</a> : null}</label>
          <div class="gps-msg hidden rounded-xl bg-rose-50 p-3 text-sm text-rose-700" role="alert"></div>
          <button type="submit" class="btn btn-p w-full">{log ? t('Update entry') : t('Submit for approval')} · സമർപ്പിക്കുക</button>
          <p class="text-center text-xs text-slate-500">{t('Your location is recorded when you submit.')}</p>
        </fieldset>
        {locked ? <p class="text-sm text-emerald-700">{t('This day is approved. Ask your manager if it needs a change.')}</p> : null}
      </form>
      <div class="card p-4">
        <div class="mb-2 flex items-center justify-between"><a href={`/worklog?month=${prev}`} class="px-2 text-teal-700">‹</a><b>{new Date(month + 'T00:00:00Z').toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</b><a href={`/worklog?month=${next}`} class="px-2 text-teal-700">›</a></div>
        <div class="mb-3 grid grid-cols-3 gap-2 text-center text-xs"><div class="rounded-lg bg-emerald-50 p-2">{t('Present')}<b class="block text-lg">{sum.present}</b></div><div class="rounded-lg bg-amber-50 p-2">{t('Pending')}<b class="block text-lg">{sum.pending}</b></div><div class="rounded-lg bg-rose-50 p-2">{t('Absent')}<b class="block text-lg">{sum.absent}</b></div></div>
        <div class="grid grid-cols-7 gap-1">{days.map((d) => <a href={d.date <= today() && d.date >= addDays(today(), -WORK_LOG_BACK_DAYS) ? `/worklog?date=${d.date}` : undefined} title={`${dmy(d.date)} · ${label(d.state)}`} class={`grid h-9 place-items-center rounded text-xs ${tone[d.state]} ${d.date === date ? 'ring-2 ring-teal-600' : ''}`}>{d.date.slice(8)}</a>)}</div>
        <p class="mt-2 text-[11px] text-slate-500">{t('Green present · amber waiting for approval · red absent')}</p>
      </div>
    </>
  ), raw(gpsScript(true)));
});

r.post('/worklog', auth, async (c) => {
  const app = c.get('app');
  const st = await me(app);
  if (st.approval !== 'approved') throw new UserError('Your registration is waiting for approval.');
  const f = await form(c);
  await saveWorkLog(app, st, f, readGps(f));
  const d = String(f.get('date'));
  return app.back({ ok: 'Work entry submitted. It counts as present after your manager approves it.' }, `/worklog?date=${d}`);
});

/* ============================ my profile ============================ */
r.get('/me', auth, async (c) => {
  const app = c.get('app');
  const st = await me(app);
  const docs = await app.db.all('SELECT * FROM staff_documents WHERE staff_member_id = ? ORDER BY id DESC', st.id);
  const photo = await app.fileUrl(st.photo_key);
  const F = ({ n, en, ml, v, type = 'text' }: { n: string; en: string; ml: string; v: any; type?: string }) => (
    <label class="block text-sm font-medium">{t(en)}<span class="block text-xs font-normal text-slate-500">{ml}</span>
      {type === 'textarea' ? <textarea name={n} rows={2} maxlength={600} class="inp mt-1">{v ?? ''}</textarea> : <input type={type} name={n} value={v ?? ''} maxlength={200} class="inp mt-1" />}</label>
  );
  const attendance = await attendanceCard(app, { userId: app.user!.id, staffId: st.id, office: st.staff_type === 'internal' });
  return mobile(app, t('My profile'), (
    <>
      <div class="card flex items-center gap-3 p-4">
        {photo ? <img src={photo} alt="" class="h-16 w-16 rounded-xl object-cover" /> : <span class="grid h-16 w-16 place-items-center rounded-xl bg-slate-100 text-slate-400"><i data-lucide="user-round" class="h-7 w-7"></i></span>}
        <div><div class="text-lg font-semibold">{st.name}</div><div class="text-sm text-slate-500">{st.staff_code} · {st.designation}</div>
          <div class="mt-1 flex flex-wrap gap-1"><Badge v={st.approval === 'pending' ? 'awaiting approval' : st.approval} tone={st.approval === 'approved' ? 'green' : st.approval === 'pending' ? 'amber' : 'red'} /><Badge v={st.verification === 'verified' ? 'verified' : 'documents pending'} tone={st.verification === 'verified' ? 'green' : 'amber'} /></div></div>
      </div>
      <div class="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[['/me/work', 'calendar-days', 'My duties & attendance'], ['/me/pay', 'wallet', 'My pay & slips'], ['/me/reviews', 'star', 'My reviews'], ['/me/agreement', 'file-signature', st.agreement_accepted_at ? 'Staff agreement' : 'Accept agreement']].map(([h, i, l]) =>
          <a href={h} class="card flex flex-col items-center gap-1 p-3 text-center text-sm font-medium"><i data-lucide={i} class="h-5 w-5 text-teal-700"></i>{t(l)}</a>)}
      </div>
      {st.approval === 'approved' && st.status !== 'on_duty' ? (
        <form method="post" action="/me/availability" class="card flex items-center gap-2 p-4">
          <div class="flex-1"><div class="font-semibold">{t('Availability')} · ലഭ്യത</div><div class="text-sm text-slate-500">{st.status === 'leave' ? t('You are on leave — no duties are offered.') : t('You are available for new duties.')}</div></div>
          <button name="status" value={st.status === 'leave' ? 'available' : 'leave'} class={`btn ${st.status === 'leave' ? 'btn-p' : 'btn-g'}`}>{st.status === 'leave' ? t('I am available') : t('Mark me on leave')}</button>
        </form>) : st.status === 'on_duty' ? <div class="card p-4 text-sm"><b>{t('Availability')}:</b> {t('On duty')}</div> : null}
      {attendance}
      <form method="post" action="/me" class="card space-y-3 p-4">
        <div class="font-semibold">{t('My details')} · എന്റെ വിവരങ്ങൾ</div>
        <div class="text-sm text-slate-500">{t('Mobile')}: {st.phone} · {t('ID')}: {st.id_proof_type ? label(st.id_proof_type) : '—'} {st.id_proof_last4 ? `••••${st.id_proof_last4}` : ''}</div>
        <F n="alt_phone" en="Family / alternate phone" ml="കുടുംബാംഗത്തിന്റെ ഫോൺ" v={st.alt_phone} type="tel" />
        <F n="address" en="Address" ml="വിലാസം" v={st.address} type="textarea" />
        <div class="grid grid-cols-2 gap-3"><F n="home_area" en="Home area" ml="സ്ഥലം" v={st.home_area} /><F n="district" en="District" ml="ജില്ല" v={st.district} /></div>
        <div class="grid grid-cols-2 gap-3"><F n="languages" en="Languages" ml="ഭാഷകൾ" v={st.languages} /><F n="experience_years" en="Experience (years)" ml="പരിചയം" v={st.experience_years} type="number" /></div>
        <F n="skills" en="Skills" ml="കഴിവുകൾ" v={st.skills} type="textarea" />
        <F n="bank_details" en="Bank / UPI for salary" ml="ശമ്പളത്തിനുള്ള ബാങ്ക് / UPI" v={st.bank_details} />
        <button class="btn btn-p w-full">{t('Save my details')}</button>
      </form>
      <form method="post" action="/me/document" enctype="multipart/form-data" class="card space-y-3 p-4">
        <div class="font-semibold">{t('My documents')} · രേഖകൾ</div>
        <select name="doc_type" class="inp" required>{Object.entries(STAFF_DOC_TYPES).map(([k, [l]]) => <option value={k}>{t(l)}</option>)}</select>
        <input type="file" name="file" accept="image/*,application/pdf" required class="inp" />
        <button class="btn btn-g w-full">{t('Upload for verification')}</button>
        <table class="tbl w-full">{docs.map((d) => <tr><td>{t(STAFF_DOC_TYPES[d.doc_type]?.[0] ?? d.doc_type)}</td><td class="text-xs text-slate-500">{dmy(d.created_at)}{d.expires_on ? <div class={d.expires_on <= addDays(today(), 30) ? 'text-rose-600' : ''}>{t('expires')} {dmy(d.expires_on)}</div> : null}</td><td><Badge v={d.status === 'rejected' ? 'rejected' : 'uploaded'} tone={d.status === 'rejected' ? 'red' : 'slate'} /></td></tr>)}</table>
      </form>
    </>
  ));
});

r.post('/me', auth, async (c) => {
  const app = c.get('app');
  const st = await me(app);
  const f = await form(c);
  const s = (k: string, n = 200) => { const v = String(f.get(k) ?? '').trim(); return v ? v.slice(0, n) : null; };
  const exp = s('experience_years') === null ? null : Number(s('experience_years'));
  if (exp !== null && (!Number.isInteger(exp) || exp < 0 || exp > 60)) throw new UserError('Experience must be a whole number of years.');
  await app.patch('staff_members', st.id, { alt_phone: s('alt_phone', 15), address: s('address', 400), home_area: s('home_area', 80), district: s('district', 60), languages: s('languages', 100), experience_years: exp, skills: s('skills', 600), bank_details: s('bank_details', 120) }, st);
  return app.back({ ok: 'Saved.' }, '/me');
});

r.post('/me/document', auth, async (c) => {
  const app = c.get('app');
  const st = await me(app);
  const f = await form(c);
  const type = String(f.get('doc_type') ?? '');
  if (!(type in STAFF_DOC_TYPES)) throw new UserError('Choose the document type.');
  const key = await upload(app, `staff-docs/${st.id}`, f.get('file'));
  if (!key) throw new UserError('Choose a file to upload.');
  await app.insert('staff_documents', { entity_id: st.entity_id, branch_id: st.branch_id, staff_member_id: st.id, doc_type: type, file_key: key, notes: 'Uploaded by the staff member from the app', created_by: app.user!.id });
  await app.alert('staff_doc', `${st.name} uploaded a document (${STAFF_DOC_TYPES[type][0]})`, { entity_id: st.entity_id, branch_id: st.branch_id, url: `/m/staff/${st.id}`, dedupe_key: `sdoc-${st.id}-${Date.now()}` });
  return app.back({ ok: 'Uploaded. The office will verify it.' }, '/me');
});

/* ============================ my reports ============================ */
r.get('/my-reports', auth, async (c) => {
  const app = c.get('app');
  const rows = await app.db.all(`SELECT * FROM (
      SELECT 'visit' AS kind, v.id, v.ref_no, v.visit_type AS what, COALESCE(v.visit_at, v.created_at) AS at, v.status, v.geo_flag, p.name AS patient_name, p.id AS pid FROM patient_visits v JOIN patients p ON p.id = v.patient_id WHERE v.user_id = ?
      UNION ALL SELECT 'assessment', a.id, a.ref_no, 'assessment', a.created_at, a.status, a.geo_flag, COALESCE(p.name, c.patient_name, c.name), a.patient_id FROM care_assessments a JOIN clients c ON c.id = a.client_id LEFT JOIN patients p ON p.id = a.patient_id WHERE a.user_id = ?
    ) ORDER BY at DESC LIMIT 60`, app.user!.id, app.user!.id);
  return mobile(app, t('My reports'), (
    <div class="card p-4">
      <div class="mb-2 font-semibold">{t('My reports')} · എന്റെ റിപ്പോർട്ടുകൾ</div>
      {rows.length ? <table class="tbl w-full">{rows.map((x) => (
        <tr><td><a class="text-teal-700" href={x.kind === 'visit' ? `/care/visits/${x.id}` : `/care/assess/${x.id}`}>{x.ref_no}</a><div class="text-xs text-slate-500">{dmy(x.at, true)}</div></td>
          <td>{x.patient_name}<div class="text-xs text-slate-500">{t(label(x.what))}</div></td>
          <td><Badge v={x.status === 'reviewed' ? 'reviewed' : 'submitted'} tone={x.status === 'reviewed' ? 'green' : 'amber'} /></td></tr>))}</table>
        : <p class="text-sm text-slate-500">{t('Reports you submit (patient visits and assessments) appear here.')}</p>}
    </div>
  ));
});

export default r;
