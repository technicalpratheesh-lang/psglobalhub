// Patient care card (supervisor / nurse / doctor visits), care assessments, and the office review list.
import { homePath } from '../lib/auth';
import { linkAssessment } from '../services/homecheck';
import { router, auth, need, form, forbid, notFound } from './_shared';
import { page } from '../lib/render';
import { UserError } from '../lib/app';
import { FIELD_ROLES } from '../lib/config';
import { addDays, dmy, label, nowUtc, today, utcToIstLocal } from '../lib/util';
import { Badge, Card, Empty } from '../views/ui';
import { assessmentPage, careCardPage, readAssessment, readVisit, visitPage, ASSESS_KEYS } from '../views/careforms';
import { canReachClient, checkPlace, ensurePatient, gpsRequired, readGps, addPatient, myStaff } from '../services/staffapp';
import { t } from '../i18n';

const r = router();

const backFor = (app: any, clientId: number) => (FIELD_ROLES.includes(app.user.role) ? '/field' : app.can('care') ? `/m/clients/${clientId}` : '/');
const flashText = (app: any) => app.flash?.ok ?? app.flash?.warn ?? '';
const errText = (app: any) => (app.flash?.errors ?? []).join(' ');
const canReview = (app: any, row: any) => app.can('care') && (app.access.isOwner || app.access.allBranches.some((b: any) => b.id === row.branch_id) || (app.user.role === 'entity_admin' && app.user.entity_id === row.entity_id));

async function patientFor(app: any, pid: string | number) {
  const p = await app.db.find('patients', Number(pid));
  if (!p) throw notFound();
  const c = await canReachClient(app, p.client_id);
  if (!c) throw forbid('This patient is not one of your clients.');
  return { p, c };
}

function reviewBox(action: string, row: any, reviewer: string | null) {
  const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (x) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[x]!);
  if (row.status === 'reviewed') return `<section class="card no-print" style="background:#e4f4ec"><b style="color:#145c3c">Reviewed</b> by ${esc(reviewer)} · ${esc(row.reviewed_at?.slice(0, 16))}${row.review_note ? `<p>${esc(row.review_note)}</p>` : ''}</section>`;
  return `<section class="card no-print"><form method="post" action="${action}"><label><b style="color:#173a3c">Office review</b><span class="ml">ഓഫീസ് പരിശോധന</span><textarea name="note" rows="2" placeholder="Note for the record (optional)" style="width:100%;margin-top:8px"></textarea></label><button class="primary" style="margin-top:8px">Mark reviewed</button></form></section>`;
}

/* ---------- start: client → its (first) patient card ---------- */
r.get('/care/start', auth, async (c) => {
  const app = c.get('app');
  const cl = await canReachClient(app, Number(c.req.query('client_id')));
  if (!cl) throw forbid('This client is not one of yours.');
  const p = await ensurePatient(app, cl);
  if (!p) throw new UserError('Add the patient name on the client first.');
  return c.redirect(`/care/patients/${p.id}${c.req.query('tab') ? `?tab=${Number(c.req.query('tab'))}` : ''}`);
});

/* ---------- patient care card ---------- */
r.get('/care/patients/:id', auth, async (c) => {
  const app = c.get('app');
  const { p, c: cl } = await patientFor(app, c.req.param('id'));
  const [visits, assessments, ent] = await Promise.all([
    app.db.all('SELECT v.*, u.name AS user_name FROM patient_visits v LEFT JOIN users u ON u.id = v.user_id WHERE v.patient_id = ? ORDER BY COALESCE(v.visit_at, v.created_at) DESC LIMIT 60', p.id),
    app.db.all('SELECT * FROM care_assessments WHERE patient_id = ? OR (patient_id IS NULL AND client_id = ?) ORDER BY created_at DESC LIMIT 30', p.id, cl.id),
    app.db.find('entities', p.entity_id),
  ]);
  const role = app.user!.role;
  const tab = Math.min(2, Math.max(0, Number(c.req.query('tab') ?? (FIELD_ROLES.includes(role) ? 1 : 0)) || 0));
  return c.html(careCardPage({
    entityName: ent?.name ?? '', patient: p, client: cl, last: visits[0] ?? null, visits, assessments, tab,
    backHref: backFor(app, cl.id), gpsRequired: gpsRequired(app), canEditPatient: true, canVisit: true,
    defaultType: role === 'nurse' ? 'nurse' : ['field_coordinator', 'care_coordinator', 'branch_manager', 'entity_admin', 'owner'].includes(role) ? 'supervisor' : 'nurse',
    staffName: app.user!.name, flash: flashText(app), error: errText(app), nowLocal: utcToIstLocal(nowUtc()),
  }));
});

r.post('/care/patients/:id', auth, async (c) => {
  const app = c.get('app');
  const { p } = await patientFor(app, c.req.param('id'));
  const f = await form(c);
  const s = (k: string, n = 300) => { const v = String(f.get(k) ?? '').trim(); return v ? v.slice(0, n) : null; };
  const name = s('name', 120);
  if (!name) throw new UserError('Patient name is required.');
  const age = s('age') === null ? null : Number(s('age'));
  if (age !== null && (!Number.isInteger(age) || age < 0 || age > 120)) throw new UserError('Age must be a whole number up to 120.');
  const on = s('reported_on');
  if (on && !/^\d{4}-\d{2}-\d{2}$/.test(on)) throw new UserError('Reported date is not a valid date.');
  await app.patch('patients', p.id, { name, age, family_contact: s('family_contact'), location: s('location'), main_concern: s('main_concern', 500), family_report: s('family_report', 4000), reported_by: s('reported_by'), reported_on: on }, p);
  return app.back({ ok: 'Patient details saved. · വിവരങ്ങൾ സേവ് ചെയ്തു.' }, `/care/patients/${p.id}?tab=0`);
});

r.post('/care/patients/:id/visits', auth, async (c) => {
  const app = c.get('app');
  const { p, c: cl } = await patientFor(app, c.req.param('id'));
  const f = await form(c);
  const v = readVisit(f);
  if (!['supervisor', 'nurse', 'doctor'].includes(v.visit_type)) throw new UserError('Choose the visit type.');
  if (!v.visit_at) throw new UserError('Enter the visit time.');
  const asTime = (x: string) => (x ? x.replace('T', ' ').slice(0, 16) : null);
  if (v.visit_at && asTime(v.visit_at)! > utcToIstLocal(nowUtc(new Date(Date.now() + 3600_000))).replace('T', ' ')) throw new UserError('Visit time is in the future.');
  if (v.bp && !/^\s*(\d{2,3}\s*\/\s*\d{2,3}|not measured|അളന്നിട്ടില്ല)\s*$/i.test(v.bp)) throw new UserError('BP should look like 120/80, or write "Not measured".');
  const st = await myStaff(app);
  const ref = await app.nextCode(p.entity_id, 'PV');
  const place = await checkPlace(app, readGps(f), cl, `${v.visit_type} visit report`, `/care/patients/${p.id}?tab=2`);
  const id = await app.insert('patient_visits', {
    entity_id: p.entity_id, branch_id: p.branch_id, ref_no: ref, client_id: cl.id, patient_id: p.id, visit_type: v.visit_type,
    visit_at: asTime(v.visit_at), user_id: app.user!.id, staff_member_id: st?.id ?? null,
    complaint: v.complaint || null, bp: v.bp || null, sugar: v.sugar || null, pulse: v.pulse || null, spo2: v.spo2 || null, temperature: v.temperature || null,
    measured_at: asTime(v.measured_at), next_visit: v.next_visit || null, assigned_to: v.assigned_to || null,
    data_json: JSON.stringify(v), ...place, status: 'submitted',
  });
  await app.alert('care_report', `${app.user!.name} submitted a ${v.visit_type} visit for ${p.name}`, { entity_id: p.entity_id, branch_id: p.branch_id, url: `/care/visits/${id}`, dedupe_key: `pv-${id}` });
  return app.back({ ok: `Visit ${ref} submitted to the office. · ഓഫീസിലേക്ക് അയച്ചു.` }, `/care/patients/${p.id}?tab=2`);
});

r.get('/care/visits/:id', auth, async (c) => {
  const app = c.get('app');
  const v = await app.db.first('SELECT v.*, u.name AS user_name, rv.name AS reviewer FROM patient_visits v LEFT JOIN users u ON u.id = v.user_id LEFT JOIN users rv ON rv.id = v.reviewed_by WHERE v.id = ?', Number(c.req.param('id')));
  if (!v) throw notFound();
  const { p, c: cl } = await patientFor(app, v.patient_id);
  const ent = await app.db.find('entities', v.entity_id);
  return c.html(visitPage({ entityName: ent?.name ?? '', v, patient: p, client: cl, backHref: FIELD_ROLES.includes(app.user!.role) ? `/care/patients/${p.id}?tab=2` : '/care-reports?kind=visits', flash: flashText(app),
    reviewHtml: canReview(app, v) ? reviewBox(`/care/visits/${v.id}/review`, v, v.reviewer) : undefined }));
});

r.post('/care/visits/:id/review', need('care'), async (c) => {
  const app = c.get('app');
  const v = await app.db.find('patient_visits', Number(c.req.param('id')));
  if (!v || !canReview(app, v)) throw notFound();
  if (v.status === 'reviewed') return app.back({ ok: 'Already reviewed.' });
  const note = String((await form(c)).get('note') ?? '').trim().slice(0, 1000) || null;
  await app.patch('patient_visits', v.id, { status: 'reviewed', reviewed_by: app.user!.id, reviewed_at: app.now(), review_note: note }, v);
  return app.back({ ok: 'Marked reviewed.' });
});

/* ---------- care assessment ---------- */
async function assessCtx(app: any, cl: any, patientId: number | null) {
  const patients = await app.db.all('SELECT id, name, patient_code AS code FROM patients WHERE client_id = ? ORDER BY id', cl.id);
  const duty = await app.db.first(`SELECT a.*, s.name AS staff_name, s.staff_code FROM assignments a JOIN staff_members s ON s.id = a.staff_member_id WHERE a.client_id = ? ORDER BY a.status = 'active' DESC, a.start_date DESC LIMIT 1`, cl.id);
  const ent = await app.db.find('entities', cl.entity_id);
  return { patients, duty, ent, pid: patientId && patients.some((p: any) => p.id === patientId) ? patientId : patients[0]?.id ?? null };
}

r.get('/care/assess/new', auth, async (c) => {
  const app = c.get('app');
  const cl = await canReachClient(app, Number(c.req.query('client_id')));
  if (!cl) throw forbid('This client is not one of yours.');
  await ensurePatient(app, cl);
  const x = await assessCtx(app, cl, Number(c.req.query('patient_id')) || null);
  const v = { assessor: app.user!.name, visit: today(), contact_phone: cl.phone ?? '', location: cl.location ?? '', duty_from: x.duty?.start_date ?? '', duty_to: x.duty?.end_date ?? '', role: app.user!.role === 'nurse' ? 'Qualified nurse' : '' };
  return c.html(assessmentPage({
    action: `/care/assess?client_id=${cl.id}`, readonly: false, entityName: x.ent?.name ?? '', clientName: cl.name, clientCode: cl.client_code,
    patients: x.patients, patientId: x.pid, staffName: x.duty?.staff_name ?? '—', staffCode: x.duty?.staff_code ?? '—', backHref: backFor(app, cl.id), gpsRequired: gpsRequired(app), flash: errText(app),
  }, v));
});

r.post('/care/assess', auth, async (c) => {
  const app = c.get('app');
  const cl = await canReachClient(app, Number(c.req.query('client_id')));
  if (!cl) throw forbid('This client is not one of yours.');
  const f = await form(c);
  const v = readAssessment(f);
  if (!v.assessor) throw new UserError('Enter who assessed the patient.');
  if (!v.role) throw new UserError('Choose your role.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v.visit) || v.visit > today()) throw new UserError('Enter the visit date (today or earlier).');
  if (v.review && v.review < v.visit) throw new UserError('Next review date is before the visit date.');
  if (v.duty_from && v.duty_to && v.duty_to < v.duty_from) throw new UserError('Duty "to" date is before the "from" date.');
  const x = await assessCtx(app, cl, Number(f.get('patient_id')) || null);
  const ref = await app.nextCode(cl.entity_id, 'AS');
  const place = await checkPlace(app, readGps(f), cl, 'care assessment', `/care-reports?kind=assessments&q=${ref}`);
  const id = await app.insert('care_assessments', {
    entity_id: cl.entity_id, branch_id: cl.branch_id, ref_no: ref, client_id: cl.id, patient_id: x.pid, assignment_id: x.duty?.id ?? null,
    staff_member_id: x.duty?.staff_member_id ?? null, duty_from: v.duty_from || null, duty_to: v.duty_to || null, user_id: app.user!.id,
    assessor_name: v.assessor, assessor_role: v.role, visit_date: v.visit, review_date: v.review || null, data_json: JSON.stringify(v), ...place, status: 'submitted',
  });
  await app.alert('care_report', `${app.user!.name} submitted a care assessment for ${cl.name}`, { entity_id: cl.entity_id, branch_id: cl.branch_id, url: `/care/assess/${id}`, dedupe_key: `as-${id}` });
  // a home check sent to this person: now waits for the office to verify → back to their list of work
  if (await linkAssessment(app, cl.id, id)) return app.back({ ok: `Home check submitted (${ref}). The office will verify it. · ഓഫീസിലേക്ക് അയച്ചു.` }, homePath(app.user!.role));
  return app.back({ ok: `Assessment ${ref} submitted to the office. · ഓഫീസിലേക്ക് അയച്ചു.` }, `/care/assess/${id}`);
});

r.get('/care/assess/:id', auth, async (c) => {
  const app = c.get('app');
  const a = await app.db.first('SELECT a.*, u.name AS user_name, rv.name AS reviewer FROM care_assessments a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN users rv ON rv.id = a.reviewed_by WHERE a.id = ?', Number(c.req.param('id')));
  if (!a) throw notFound();
  const cl = await canReachClient(app, a.client_id);
  if (!cl) throw forbid('This client is not one of yours.');
  const x = await assessCtx(app, cl, a.patient_id);
  const st = a.staff_member_id ? await app.db.find('staff_members', a.staff_member_id) : null;
  const v = JSON.parse(a.data_json || '{}');
  for (const [k] of ASSESS_KEYS) v[k] ??= '';
  const geo = a.lat != null ? `Location recorded${a.distance_m != null ? ` · ${a.distance_m} m from the client's home` : ''}${a.geo_flag ? ' · <span class="flag">outside the expected area</span>' : ''}` : 'No location recorded';
  return c.html(assessmentPage({
    action: '', readonly: true, entityName: x.ent?.name ?? '', clientName: cl.name, clientCode: cl.client_code, patients: x.patients, patientId: a.patient_id,
    staffName: st?.name ?? '—', staffCode: st?.staff_code ?? '—', refNo: a.ref_no, status: a.status, submittedBy: `${a.user_name ?? ''} (${a.assessor_role ?? ''})`,
    submittedAt: dmy(a.created_at, true), geo, backHref: FIELD_ROLES.includes(app.user!.role) ? (a.patient_id ? `/care/patients/${a.patient_id}?tab=2` : '/field') : app.can('care') ? '/care-reports?kind=assessments' : '/',
    gpsRequired: false, flash: flashText(app), reviewHtml: canReview(app, a) ? reviewBox(`/care/assess/${a.id}/review`, a, a.reviewer) : undefined,
  }, v));
});

r.post('/care/assess/:id/review', need('care'), async (c) => {
  const app = c.get('app');
  const a = await app.db.find('care_assessments', Number(c.req.param('id')));
  if (!a || !canReview(app, a)) throw notFound();
  if (a.status === 'reviewed') return app.back({ ok: 'Already reviewed.' });
  const note = String((await form(c)).get('note') ?? '').trim().slice(0, 1000) || null;
  await app.patch('care_assessments', a.id, { status: 'reviewed', reviewed_by: app.user!.id, reviewed_at: app.now(), review_note: note }, a);
  return app.back({ ok: 'Marked reviewed.' });
});

/* ---------- office: another patient for the same client ---------- */
r.post('/clients/:id/patients', need('care'), async (c) => {
  const app = c.get('app');
  const cl = await canReachClient(app, Number(c.req.param('id')));
  if (!cl) throw notFound();
  const f = await form(c);
  const name = String(f.get('name') ?? '').trim();
  if (!name) throw new UserError('Enter the patient name.');
  const age = f.get('age') ? Number(f.get('age')) : null;
  if (age !== null && (!Number.isInteger(age) || age < 0 || age > 120)) throw new UserError('Age must be a whole number up to 120.');
  if (!(await app.db.value('SELECT id FROM patients WHERE client_id = ?', cl.id))) await ensurePatient(app, cl);
  const id = await addPatient(app, cl, { name: name.slice(0, 120), age, gender: String(f.get('gender') ?? '') || null, main_concern: String(f.get('main_concern') ?? '').trim() || null, family_contact: cl.phone, location: cl.location });
  return app.back({ ok: 'Patient added.' }, `/care/patients/${id}?tab=0`);
});

/* ---------- office: care reports to review ---------- */
r.get('/care-reports', need('care'), async (c) => {
  const app = c.get('app');
  const kind = c.req.query('kind') === 'assessments' ? 'assessments' : 'visits';
  const status = c.req.query('status') ?? 'submitted';
  const q = (c.req.query('q') ?? '').trim();
  const s = app.access.scope('t');
  const where = [s.sql], params: any[] = [...s.params];
  if (status !== 'all') { where.push('t.status = ?'); params.push(status === 'reviewed' ? 'reviewed' : 'submitted'); }
  if (c.req.query('far') === '1') where.push('t.geo_flag = 1');
  if (q) { where.push('(c.name LIKE ? OR c.client_code LIKE ? OR t.ref_no LIKE ? OR u.name LIKE ?' + (kind === 'visits' ? ' OR p.name LIKE ? OR p.patient_code LIKE ?)' : ')')); const like = `%${q}%`; params.push(like, like, like, like, ...(kind === 'visits' ? [like, like] : [])); }
  const rows = kind === 'visits'
    ? await app.db.all(`SELECT t.*, c.name AS client_name, c.client_code, p.name AS patient_name, p.patient_code, u.name AS user_name FROM patient_visits t JOIN clients c ON c.id = t.client_id JOIN patients p ON p.id = t.patient_id LEFT JOIN users u ON u.id = t.user_id WHERE ${where.join(' AND ')} ORDER BY t.created_at DESC LIMIT 200`, ...params)
    : await app.db.all(`SELECT t.*, c.name AS client_name, c.client_code, p.name AS patient_name, p.patient_code, u.name AS user_name FROM care_assessments t JOIN clients c ON c.id = t.client_id LEFT JOIN patients p ON p.id = t.patient_id LEFT JOIN users u ON u.id = t.user_id WHERE ${where.join(' AND ')} ORDER BY t.created_at DESC LIMIT 200`, ...params);
  const [nv, na, due] = await Promise.all([
    app.db.value<number>(`SELECT COUNT(*) FROM patient_visits t WHERE t.status = 'submitted' AND ${s.sql}`, ...s.params),
    app.db.value<number>(`SELECT COUNT(*) FROM care_assessments t WHERE t.status = 'submitted' AND ${s.sql}`, ...s.params),
    app.db.all(`SELECT t.next_visit, t.assigned_to, p.id AS pid, p.name AS patient_name, c.name AS client_name FROM patient_visits t JOIN patients p ON p.id = t.patient_id JOIN clients c ON c.id = t.client_id
      WHERE t.next_visit BETWEEN ? AND ? AND ${s.sql} AND t.id = (SELECT MAX(x.id) FROM patient_visits x WHERE x.patient_id = t.patient_id) ORDER BY t.next_visit LIMIT 30`, addDays(today(), -7), addDays(today(), 3), ...s.params),
  ]);
  const tab = (k: string, lbl: string, n: number) => <a href={`/care-reports?kind=${k}&status=${status}`} class={`rounded-lg px-3 py-1.5 text-sm ${kind === k ? 'bg-teal-700 text-white' : 'bg-white ring-1 ring-slate-200'}`}>{t(lbl)} {n ? <span class="ml-1 rounded-full bg-rose-600 px-1.5 text-xs text-white">{n}</span> : null}</a>;
  return page(app, 'Care reports', (
    <div class="space-y-4">
      <div class="flex flex-wrap items-center gap-2">
        {tab('visits', 'Patient visits', Number(nv ?? 0))}{tab('assessments', 'Care assessments', Number(na ?? 0))}
        <form method="get" class="ml-auto flex flex-wrap gap-2"><input type="hidden" name="kind" value={kind} />
          <select name="status" class="inp !w-auto" onchange="this.form.submit()">{[['submitted', 'To review'], ['reviewed', 'Reviewed'], ['all', 'All']].map(([k, l]) => <option value={k} selected={status === k}>{t(l)}</option>)}</select>
          <label class="flex items-center gap-1 text-sm"><input type="checkbox" name="far" value="1" checked={c.req.query('far') === '1'} onchange="this.form.submit()" /> {t('Sent away from home')}</label>
          <input name="q" value={q} class="inp !w-48" placeholder={t('Client, patient, staff…')} />
        </form>
      </div>
      <Card title={kind === 'visits' ? 'Patient visits' : 'Care assessments'} cls="overflow-x-auto">
        <table class="tbl w-full"><thead><tr><th>{t('Ref')}</th><th>{t('When')}</th><th>{t('Patient / client')}</th><th>{kind === 'visits' ? t('Type') : t('Role')}</th><th>{t('By')}</th>{kind === 'visits' ? <th>BP · Sugar</th> : <th>{t('Next review')}</th>}<th>{t('Location')}</th><th>{t('Status')}</th></tr></thead><tbody>
          {rows.length ? rows.map((x: any) => (
            <tr>
              <td><a class="text-teal-700" href={kind === 'visits' ? `/care/visits/${x.id}` : `/care/assess/${x.id}`}>{x.ref_no}</a></td>
              <td>{kind === 'visits' ? dmy(x.visit_at ?? x.created_at, true) : dmy(x.visit_date)}</td>
              <td>{x.patient_name ?? '—'}<div class="text-xs text-slate-500">{x.client_name} · {x.patient_code ?? x.client_code}</div></td>
              <td>{kind === 'visits' ? label(x.visit_type) : x.assessor_role}</td>
              <td>{x.user_name}</td>
              {kind === 'visits' ? <td>{x.bp ?? '—'} · {x.sugar ?? '—'}</td> : <td>{x.review_date ? dmy(x.review_date) : '—'}</td>}
              <td>{x.lat == null ? <span class="text-xs text-slate-400">{t('none')}</span> : x.geo_flag ? <Badge v={`${x.distance_m} m away`} tone="red" /> : x.distance_m != null ? <span class="text-xs text-emerald-700">{x.distance_m} m</span> : <span class="text-xs text-slate-500">{t('recorded')}</span>}</td>
              <td><Badge v={x.status === 'submitted' ? 'pending' : 'reviewed'} tone={x.status === 'submitted' ? 'amber' : 'green'} /></td>
            </tr>)) : <Empty cols={8} text="Nothing to review." />}
        </tbody></table>
      </Card>
      {due.length ? (
        <Card title="Next visits due (last 7 days to next 3 days)" cls="overflow-x-auto">
          <table class="tbl w-full"><tbody>{due.map((d: any) => <tr><td class={d.next_visit < today() ? 'font-medium text-rose-600' : ''}>{dmy(d.next_visit)}</td><td><a class="text-teal-700" href={`/care/patients/${d.pid}?tab=2`}>{d.patient_name}</a><div class="text-xs text-slate-500">{d.client_name}</div></td><td>{d.assigned_to ?? '—'}</td></tr>)}</tbody></table>
        </Card>) : null}
    </div>
  ));
});

export default r;
