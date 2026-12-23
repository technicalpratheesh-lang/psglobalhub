// Academy actions: class attendance, teaching log, assessments, fee receipts, certificates, documents, faculty portal.
import { raw } from 'hono/html';
import { router, need, role, auth, form, num, str, forbid, notFound, approver } from './_shared';
import { page, mobile } from '../lib/render';
import { UserError, type App } from '../lib/app';
import { REGISTRY } from '../crud/registry';
import { findScoped } from '../crud/engine';
import { DOC_TYPES } from '../lib/config';
import { addDays, dmy, inr, label, phone10, randomCode, today } from '../lib/util';
import { Badge, Empty } from '../views/ui';
import * as Ledger from '../services/ledger';
import { attendancePercent, feeBalance, placeAsStaff, scorePercent } from '../services/academy';

const r = router();

/** Faculty may only work on batches they lead or have taught; office users need the academy module + scope */
async function batchFor(app: App, id: number) {
  const u = app.user!;
  if (u.role === 'faculty') {
    const f = await app.db.first('SELECT * FROM faculties WHERE user_id = ?', u.id);
    const b = await app.db.find('batches', id);
    if (!f || !b || (b.lead_faculty_id !== f.id && !(await app.db.value('SELECT id FROM faculty_sessions WHERE batch_id = ? AND faculty_id = ?', b.id, f.id)))) throw forbid();
    return { batch: b, faculty: f };
  }
  if (!app.can('academy')) throw forbid();
  const b = await findScoped(app, REGISTRY.batches, id);
  if (!b) throw notFound();
  return { batch: b, faculty: null };
}

r.post('/academy/batch/:id/attendance', auth, async (c) => {
  const app = c.get('app');
  const { batch } = await batchFor(app, Number(c.req.param('id')));
  const f = await form(c);
  const date = String(f.get('date') ?? '');
  const type = String(f.get('session_type') ?? 'theory');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today() || !['theory', 'practical', 'field'].includes(type)) throw new UserError('Choose a valid date and session.');
  const adm = await app.db.all(`SELECT id FROM admissions WHERE batch_id = ? AND status = 'active'`, batch.id);
  await app.db.batch(adm.map((a) => {
    const st = String(f.get(`status_${a.id}`) ?? 'absent');
    return app.db.stmt(
      `INSERT INTO class_attendances (batch_id, admission_id, date, session_type, status) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(admission_id, date, session_type) DO UPDATE SET status = excluded.status, updated_at = CURRENT_TIMESTAMP`,
      batch.id, a.id, date, type, ['present', 'absent', 'late', 'excused'].includes(st) ? st : 'absent',
    );
  }));
  return app.back({ ok: `Attendance saved for ${dmy(date)}.` });
});

r.post('/academy/batch/:id/session', auth, async (c) => {
  const app = c.get('app');
  const { batch, faculty } = await batchFor(app, Number(c.req.param('id')));
  const f = await form(c);
  const date = String(f.get('date') ?? '');
  const hours = num(f.get('hours')) ?? 0;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today() || hours < 0.5 || hours > 12) throw new UserError('Enter a valid date and 0.5–12 hours.');
  const fid = faculty ? faculty.id : Number(f.get('faculty_id')); // faculty can only log their own sessions
  if (!faculty && !(await findScoped(app, REGISTRY.faculty, fid))) throw new UserError('Choose a faculty member.');
  await app.insert('faculty_sessions', { faculty_id: fid, batch_id: batch.id, date, session_type: String(f.get('session_type') ?? 'theory'), hours, topic: str(f.get('topic')) });
  return app.back({ ok: 'Teaching session logged — it feeds faculty payroll and batch cost.' });
});

r.post('/academy/admission/:id/assessment', auth, async (c) => {
  const app = c.get('app');
  const adm = await app.db.find('admissions', Number(c.req.param('id')));
  if (!adm) throw notFound();
  const { faculty } = await batchFor(app, adm.batch_id);
  const f = await form(c);
  const max = num(f.get('max_marks')) ?? 100;
  const marks = num(f.get('marks'));
  const kind = String(f.get('kind') ?? '');
  if (!['theory', 'practical', 'field', 'viva', 'final'].includes(kind) || !str(f.get('title')) || max <= 0 || (marks !== null && (marks < 0 || marks > max))) throw new UserError('Check the assessment details (marks cannot exceed the maximum).');
  await app.insert('assessments', { admission_id: adm.id, kind, title: str(f.get('title')), max_marks: max, marks, assessed_on: String(f.get('assessed_on') ?? today()), faculty_id: faculty?.id ?? null, remarks: str(f.get('remarks')) });
  return app.back({ ok: 'Assessment recorded.' });
});

r.post('/fees/:id/pay', need('finance', 'academy'), async (c) => {
  const app = c.get('app');
  const ins = await app.db.find('fee_installments', Number(c.req.param('id')));
  const adm = ins ? await findScoped(app, REGISTRY.admissions, ins.admission_id) : null;
  if (!ins || !adm) throw notFound();
  const f = await form(c);
  const parts = Ledger.parseParts(f);
  const amount = Ledger.partsTotal(parts);
  if (amount <= 0 || amount > ins.amount - ins.paid + 0.009) throw new UserError(`Amount must be between ₹1 and ${inr(ins.amount - ins.paid)}.`);
  const date = String(f.get('date') ?? today());
  if (date > today()) throw new UserError('Date cannot be in the future.');
  const ids = await Ledger.recordSplit(app, {
    entity_id: adm.entity_id, branch_id: adm.branch_id, date, direction: 'in', category: 'course_fee',
    party_name: adm.student_name, party_type: 'student', party_id: adm.student_id, batch_id: adm.batch_id,
    link_type: 'fee_installment', link_id: ins.id, description: `${adm.admission_no} instalment ${ins.seq}`, allow_duplicate: !!f.get('allow_duplicate'),
  }, parts);
  const v = (await app.db.all<any>(`SELECT voucher_no FROM transactions WHERE id IN (${ids.join(',')})`)).map((x) => x.voucher_no).join(' + ');
  return app.back({ ok: `Fee receipt ${v} is ready — send it to the student now. It shows as pending verification until finance approves it.` }, app.can('finance') ? `/m/transactions/${ids[0]}#share` : undefined);
});

/* ---------- Certificates ---------- */
r.post('/certificates/:id/issue', approver('staff', 'academy'), async (c) => {
  const app = c.get('app');
  const cert = await findScoped(app, REGISTRY.certificates, c.req.param('id'));
  if (!cert) throw notFound();
  if (cert.status !== 'draft') throw new UserError('Only draft certificates can be issued.');
  const adm = await app.db.find('admissions', cert.admission_id);
  const course = await app.db.first('SELECT c.* FROM batches b JOIN courses c ON c.id = b.course_id WHERE b.id = ?', adm.batch_id);
  const att = await attendancePercent(app, adm.id);
  const sc = await scorePercent(app, adm.id);
  const problems: string[] = [];
  if (att !== null && att < course.min_attendance) problems.push(`attendance ${att}% is below ${course.min_attendance}%`);
  if (sc !== null && sc < course.pass_mark) problems.push(`score ${sc}% is below the pass mark ${course.pass_mark}%`);
  if (feeBalance(adm) > 0.009 && adm.payment_plan !== 'salary_deduction') problems.push(`fee balance ${inr(feeBalance(adm))} is pending`);
  if (problems.length && !app.access.isOwner) throw new UserError(`Cannot issue: ${problems.join('; ')}. Only the owner can override.`);
  await app.patch('certificates', cert.id, { status: 'issued', issued_on: cert.issued_on ?? today(), issued_by: app.user!.id }, cert);
  await app.patch('admissions', adm.id, { status: 'completed', final_score: sc }, adm);
  await app.db.run(`UPDATE students SET status = 'completed' WHERE id = ? AND status = 'admitted'`, adm.student_id);
  return app.back(problems.length ? { warn: `Certificate issued with owner override: ${problems.join('; ')}.` } : { ok: 'Certificate issued.' });
});

r.post('/certificates/:id/revoke', approver('staff', 'academy'), async (c) => {
  const app = c.get('app');
  const cert = await findScoped(app, REGISTRY.certificates, c.req.param('id'));
  if (!cert) throw notFound();
  await app.patch('certificates', cert.id, { status: 'revoked', revoke_reason: str((await form(c)).get('reason')) ?? `Revoked by ${app.user!.name}` }, cert);
  return app.back({ ok: 'Certificate revoked.' });
});

r.get('/certificates/:id/print', need('academy'), async (c) => {
  const app = c.get('app');
  const cert = await findScoped(app, REGISTRY.certificates, c.req.param('id'));
  if (!cert) throw notFound();
  return c.html(await certificateSheet(app, cert));
});

/** One certificate page (A4 landscape) — used alone or many in a row for a batch */
async function certPage(app: App, cert: any) {
  const e = await app.db.find('entities', cert.entity_id);
  const st = await app.db.find('students', cert.student_id);
  const b = await app.db.first('SELECT b.* FROM admissions a JOIN batches b ON b.id = a.batch_id WHERE a.id = ?', cert.admission_id);
  const url = app.verifyUrl(cert.verify_code);
  return (
    <div class="cert relative mx-auto mb-6 flex h-[210mm] w-[297mm] flex-col items-center justify-center bg-white p-16 text-center" style={`border:14px double ${e.color}`}>
      <div class="text-sm uppercase tracking-[.4em] text-slate-500">{e.legal_name ?? e.name}</div>
      <h1 class="mt-4 text-5xl" style={`color:${e.color}`}>Certificate</h1>
      <div class="mt-1 text-lg tracking-widest text-slate-600">OF COMPLETION</div>
      <p class="mt-10 text-lg">This is to certify that</p>
      <div class="mt-2 border-b-2 px-10 pb-1 text-4xl font-semibold">{st.name}</div>
      <p class="mt-6 max-w-3xl text-lg">has successfully completed the <b>{cert.title}</b>{b ? ` conducted from ${dmy(b.start_date)} to ${dmy(b.end_date)}` : ''}{cert.grade ? <> with grade <b>{cert.grade}</b></> : null}.</p>
      <div class="absolute bottom-14 left-16 text-left text-sm"><div>Certificate no: <b>{cert.certificate_no}</b></div><div>Date of issue: {dmy(cert.issued_on)}</div><div class="mt-10 border-t pt-1">Course Director</div></div>
      <div class="absolute bottom-14 right-16 text-center text-xs"><div class="qr" data-url={url}></div><div class="mt-1">Verify: {url}</div></div>
      {cert.status !== 'issued' ? <div class="absolute inset-0 grid rotate-[-20deg] place-items-center text-8xl font-bold text-rose-500/20">{cert.status.toUpperCase()}</div> : null}
    </div>
  );
}

export async function certificateSheet(app: App, cert: any | any[]) {
  const list = Array.isArray(cert) ? cert : [cert];
  const pages: any[] = [];
  for (const c of list) pages.push(await certPage(app, c));
  return (
    <html lang="en">
      <head><meta charset="utf-8" /><title>{list.length === 1 ? list[0].certificate_no : `${list.length} certificates`}</title><link rel="stylesheet" href="/vendor/app.css" /><script src="/vendor/qrcode.min.js"></script>
        {raw('<style>@page{size:A4 landscape;margin:0}@media print{.noprint{display:none}.cert{margin:0!important;page-break-after:always}} body{font-family:Georgia,serif}</style>')}</head>
      <body class="bg-slate-200">
        <div class="noprint p-3 text-right"><button onclick="window.print()" class="rounded bg-violet-700 px-4 py-2 font-sans text-white">Print / save PDF{list.length > 1 ? ` (${list.length})` : ''}</button></div>
        {pages.length ? pages : <p class="p-10 text-center font-sans">No issued certificates in this batch yet.</p>}
        {raw(`<script>document.querySelectorAll('.qr').forEach(function(el){new QRCode(el,{text:el.dataset.url,width:110,height:110})});</script>`)}
      </body>
    </html>
  );
}

/* ---------- Batch certificates ---------- */
r.post('/academy/batch/:id/certificates', need('academy'), async (c) => {
  const app = c.get('app');
  const b = await findScoped(app, REGISTRY.batches, c.req.param('id'));
  if (!b) throw notFound();
  const course = await app.db.find('courses', b.course_id);
  const adm = await app.db.all(`SELECT a.*, s.name AS student_name FROM admissions a JOIN students s ON s.id = a.student_id WHERE a.batch_id = ? AND a.status IN ('active','completed')
    AND NOT EXISTS (SELECT 1 FROM certificates x WHERE x.admission_id = a.id AND x.status != 'revoked')`, b.id);
  let made = 0;
  const skipped: string[] = [];
  for (const a of adm) {
    const att = await attendancePercent(app, a.id);
    const sc = await scorePercent(app, a.id);
    const why = [
      att !== null && att < course.min_attendance ? `attendance ${att}%` : null,
      sc === null ? 'no marks' : sc < course.pass_mark ? `score ${sc}%` : null,
      feeBalance(a) > 0.009 && a.payment_plan !== 'salary_deduction' ? `fee due ${inr(feeBalance(a))}` : null,
    ].filter(Boolean);
    if (why.length) { skipped.push(`${a.student_name} (${why.join(', ')})`); continue; }
    let code = randomCode(10);
    while (await app.db.value('SELECT id FROM certificates WHERE verify_code = ?', code)) code = randomCode(10);
    await app.insert('certificates', {
      entity_id: a.entity_id, admission_id: a.id, student_id: a.student_id, certificate_no: await app.nextCode(a.entity_id, 'CERT', true), verify_code: code,
      title: course.name, grade: sc! >= 85 ? "A" : sc! >= 70 ? "B" : "C", status: 'draft',
    });
    made++;
  }
  const msg = `${made} draft certificate(s) created — issue them from Approvals.`;
  return app.back(skipped.length ? { warn: `${msg} Not eligible: ${skipped.slice(0, 15).join('; ')}${skipped.length > 15 ? '…' : ''}` } : { ok: msg });
});

r.get('/academy/batch/:id/certificates/print', need('academy'), async (c) => {
  const app = c.get('app');
  const b = await findScoped(app, REGISTRY.batches, c.req.param('id'));
  if (!b) throw notFound();
  const certs = await app.db.all(`SELECT x.* FROM certificates x JOIN admissions a ON a.id = x.admission_id JOIN students s ON s.id = x.student_id WHERE a.batch_id = ? AND x.status = 'issued' ORDER BY s.name`, b.id);
  return c.html(await certificateSheet(app, certs));
});

/* ---------- Student → staff in one click ---------- */
r.post('/students/:id/make-staff/:entity', need('academy'), async (c) => {
  const app = c.get('app');
  const st = await findScoped(app, REGISTRY.students, c.req.param('id'));
  if (!st) throw notFound();
  const e = app.access.allEntities.find((x) => x.id === Number(c.req.param('entity')) && x.kind !== 'academy');
  if (!e) throw new UserError('Choose Tata Home Nursing or DearCare Services.');
  const [, sid] = await placeAsStaff(app, st, e.id);
  // the staff record lives in the other entity's books: open it in that workspace
  return app.back({ ok: `${st.name} is now staff in ${e.name}. Complete the pay rate and documents.` }, app.can('care') ? `/workspace/${e.id}?to=/m/staff/${sid}` : `/m/students/${st.id}`);
});

/* ---------- Fees due + WhatsApp reminders ---------- */
r.get('/academy/fees', need('academy', 'finance'), async (c) => {
  const app = c.get('app');
  const s = app.access.scope('a');
  const t = today();
  const show = c.req.query('show') === 'all' ? 'all' : 'due';
  const rows = await app.db.all(
    `SELECT i.*, a.admission_no, a.id AS adm_id, s.name AS student_name, s.phone, s.guardian_phone, b.batch_code, c.name AS course_name FROM fee_installments i
     JOIN admissions a ON a.id = i.admission_id JOIN students s ON s.id = a.student_id JOIN batches b ON b.id = a.batch_id JOIN courses c ON c.id = b.course_id
     WHERE i.status IN ('due','partly_paid') AND i.source = 'direct' AND a.status != 'dropped' ${show === 'due' ? 'AND i.due_on <= ?' : ''} AND ${s.sql} ORDER BY i.due_on LIMIT 500`,
    ...(show === 'due' ? [addDays(t, 7)] : []), ...s.params,
  );
  const over = rows.filter((x) => x.due_on < t);
  const total = (l: any[]) => l.reduce((a, x) => a + Number(x.amount) - Number(x.paid), 0);
  return page(app, 'Fees due', (
    <>
      <div class="mb-5 flex flex-wrap items-end gap-3">
        <div><h1 class="text-xl font-semibold">Fees due</h1><p class="text-sm text-slate-500">{over.length} overdue ({inr(total(over))}) · {rows.length - over.length} due within 7 days ({inr(total(rows) - total(over))})</p></div>
        <div class="ml-auto flex gap-2"><a href="/academy/fees" class={`chip ${show === 'due' ? 'on' : ''}`}>Overdue &amp; next 7 days</a><a href="/academy/fees?show=all" class={`chip ${show === 'all' ? 'on' : ''}`}>All unpaid</a></div>
      </div>
      <div class="card overflow-x-auto">
        <table class="tbl tbl-cards w-full"><thead><tr><th>Due</th><th>Student</th><th>Course · batch</th><th class="text-right">Balance</th><th>Last reminder</th><th></th></tr></thead><tbody>
          {rows.length ? rows.map((x) => (
            <tr>
              <td data-label="Due"><span class={x.due_on < t ? 'font-medium text-rose-600' : ''}>{dmy(x.due_on)}</span><div class="text-xs text-slate-500">Instalment {x.seq}</div></td>
              <td data-label="Student"><a class="text-teal-700" href={`/m/admissions/${x.adm_id}`}>{x.student_name}</a><div class="text-xs text-slate-500">{x.phone}</div></td>
              <td data-label="Course · batch">{x.course_name}<div class="text-xs text-slate-500">{x.batch_code} · {x.admission_no}</div></td>
              <td data-label="Balance" class="text-right font-semibold">{inr(Number(x.amount) - Number(x.paid))}</td>
              <td data-label="Last reminder">{x.last_reminded_at ? dmy(x.last_reminded_at, true) : '—'}</td>
              <td class="whitespace-nowrap text-right"><form method="post" action={`/fees/${x.id}/remind`} target="_blank" onsubmit="setTimeout(function(){location.reload()},1500)"><button class="btn btn-g !py-1 text-xs"><i data-lucide="message-circle"></i>WhatsApp reminder</button></form></td>
            </tr>
          )) : <Empty cols={6} text="No fees due. 🎉" />}
        </tbody></table>
      </div>
    </>
  ));
});

r.post('/fees/:id/remind', need('academy', 'finance'), async (c) => {
  const app = c.get('app');
  const ins = await app.db.find('fee_installments', Number(c.req.param('id')));
  const adm = ins ? await findScoped(app, REGISTRY.admissions, ins.admission_id) : null;
  if (!ins || !adm) throw notFound();
  const st = await app.db.find('students', adm.student_id);
  const e = await app.db.find('entities', adm.entity_id);
  const bal = inr(Number(ins.amount) - Number(ins.paid));
  const late = ins.due_on < today();
  const msg = `Dear ${st.name}, your ${e.name} fee instalment ${ins.seq} of ${bal} (${adm.admission_no}) ${late ? 'was due on' : 'is due on'} ${dmy(ins.due_on)}. Please pay at the office or by UPI and share the receipt. Thank you.\n\n` +
    `പ്രിയ ${st.name}, നിങ്ങളുടെ ഫീസ് ഗഡു ${ins.seq} — ${bal} — ${dmy(ins.due_on)} ${late ? 'ന് അടയ്ക്കേണ്ടതായിരുന്നു' : 'ന് അടയ്ക്കണം'}. ദയവായി ഓഫീസിലോ UPI വഴിയോ അടച്ച് രസീത് അയയ്ക്കുക. നന്ദി.`;
  await app.db.run('UPDATE fee_installments SET last_reminded_at = ? WHERE id = ?', app.now(), ins.id);
  const ph = phone10(st.phone);
  if (!ph) throw new UserError('This student has no valid phone number.');
  return c.redirect(`https://wa.me/91${ph}?text=${encodeURIComponent(msg)}`, 302);
});

/* ---------- Student documents ---------- */
r.post('/students/:id/documents', need('academy'), async (c) => {
  const app = c.get('app');
  const st = await findScoped(app, REGISTRY.students, c.req.param('id'));
  if (!st) throw notFound();
  const f = await form(c);
  const type = String(f.get('doc_type') ?? '');
  if (!(type in DOC_TYPES)) throw new UserError('Choose the document type.');
  const key = await app.upload(`student-docs/${st.id}`, f.get('file'));
  if (!key) throw new UserError('Choose a file to upload.');
  await app.insert('student_documents', { student_id: st.id, doc_type: type, file_key: key, uploaded_by: app.user!.id });
  return app.back({ ok: 'Document uploaded for verification.' });
});

r.post('/documents/:id/verify', need('academy'), async (c) => {
  const app = c.get('app');
  const d = await app.db.find('student_documents', Number(c.req.param('id')));
  if (!d || !(await findScoped(app, REGISTRY.students, d.student_id))) throw notFound();
  const f = await form(c);
  const status = String(f.get('status') ?? '');
  if (!['verified', 'rejected'].includes(status)) throw new UserError('Choose verify or reject.');
  await app.patch('student_documents', d.id, { status, remarks: str(f.get('remarks')), verified_by: app.user!.id, verified_at: app.now() }, d);
  return app.back({ ok: `Document ${status}.` });
});

r.get('/academy/documents', need('academy'), async (c) => {
  const app = c.get('app');
  const s = app.access.scope('s');
  const docs = await app.db.all(`SELECT d.*, s.name AS student_name FROM student_documents d JOIN students s ON s.id = d.student_id WHERE d.status = 'pending' AND ${s.sql} ORDER BY d.id LIMIT 200`, ...s.params);
  const urls = new Map<number, string | null>();
  for (const d of docs) urls.set(d.id, await app.fileUrl(d.file_key));
  return page(app, 'Document verification', (
    <>
      <h1 class="mb-5 text-xl font-semibold">Student document verification <span class="text-sm font-normal text-slate-500">({docs.length} pending)</span></h1>
      <div class="card overflow-x-auto">
        <table class="tbl w-full"><thead><tr><th>Uploaded</th><th>Student</th><th>Document</th><th>File</th><th>Decision</th></tr></thead><tbody>
          {docs.length ? docs.map((d) => (
            <tr><td>{dmy(d.created_at, true)}</td><td><a class="text-teal-700" href={`/m/students/${d.student_id}`}>{d.student_name}</a></td><td>{DOC_TYPES[d.doc_type] ?? label(d.doc_type)}</td>
              <td><a class="text-teal-700 underline" target="_blank" href={urls.get(d.id) ?? '#'}>Open</a></td>
              <td><form method="post" action={`/documents/${d.id}/verify`} class="flex gap-1"><input name="remarks" class="inp !py-1" placeholder="Remarks (shown to student)" />
                <button name="status" value="verified" class="btn btn-p !py-1">Verify</button><button name="status" value="rejected" class="btn btn-d !py-1">Reject</button></form></td></tr>
          )) : <Empty cols={5} text="No documents waiting." />}
        </tbody></table>
      </div>
    </>
  ));
});

/* ---------- Faculty portal ---------- */
r.get('/teach', role('faculty'), async (c) => {
  const app = c.get('app');
  const f = await app.db.first('SELECT * FROM faculties WHERE user_id = ?', app.user!.id);
  if (!f) throw forbid('No faculty profile is linked to this login.');
  const batches = await app.db.all(
    `SELECT b.*, c.name AS course_name FROM batches b JOIN courses c ON c.id = b.course_id WHERE (b.lead_faculty_id = ? OR b.id IN (SELECT batch_id FROM faculty_sessions WHERE faculty_id = ?)) AND b.status IN ('planned','running')`, f.id, f.id,
  );
  const sessions = await app.db.all('SELECT s.*, b.batch_code FROM faculty_sessions s JOIN batches b ON b.id = s.batch_id WHERE s.faculty_id = ? ORDER BY s.date DESC LIMIT 30', f.id);
  const sal = await app.db.all(`SELECT * FROM salaries WHERE payee_type = 'faculty' AND payee_id = ? ORDER BY period_end DESC LIMIT 6`, f.id);
  return mobile(app, 'My classes', (
    <>
      <div class="card p-4"><div class="text-xs uppercase text-slate-500">Faculty</div><div class="text-lg font-semibold">{f.name}</div><div class="text-sm text-slate-500">{f.specialisation} · {label(f.pay_type)} {inr(f.rate)}</div></div>
      <div class="card p-4"><h2 class="mb-2 font-semibold">My batches</h2>
        {batches.length ? batches.map((b) => <a href={`/teach/batch/${b.id}`} class="block border-t py-2"><b>{b.batch_code}</b> · {b.course_name}<div class="text-xs text-slate-500">{dmy(b.start_date)} – {dmy(b.end_date)} · {label(b.status)}</div></a>) : <p class="text-sm text-slate-500">No running batches assigned to you.</p>}
      </div>
      <div class="card p-4"><h2 class="mb-2 font-semibold">Recent sessions</h2>
        <table class="tbl w-full">{sessions.length ? sessions.map((s) => <tr><td>{dmy(s.date)}</td><td>{s.batch_code}</td><td>{label(s.session_type)}</td><td>{s.hours} h</td></tr>) : <tr><td class="text-slate-500">None yet.</td></tr>}</table></div>
      <div class="card p-4"><h2 class="mb-2 font-semibold">My pay</h2>
        <table class="tbl w-full">{sal.length ? sal.map((s) => <tr><td>{s.period_start.slice(0, 7)}</td><td>{Number(s.units)} {s.unit_label}</td><td>{inr(s.net)}</td><td><Badge v={s.status} /></td></tr>) : <tr><td class="text-slate-500">No salary records yet.</td></tr>}</table></div>
    </>
  ));
});

r.get('/teach/batch/:id', role('faculty'), async (c) => {
  const app = c.get('app');
  const { batch } = await batchFor(app, Number(c.req.param('id')));
  const course = await app.db.find('courses', batch.course_id);
  const adm = await app.db.all(`SELECT a.*, s.name AS student_name, (SELECT COUNT(*) FROM assessments x WHERE x.admission_id = a.id) AS n FROM admissions a JOIN students s ON s.id = a.student_id WHERE a.batch_id = ? AND a.status = 'active' ORDER BY s.name`, batch.id);
  const sel = (n: string) => <select name={n} class="inp !w-auto !py-1"><option value="present">Present</option><option value="late">Late</option><option value="absent">Absent</option><option value="excused">Excused</option></select>;
  return mobile(app, batch.batch_code, (
    <>
      <a href="/teach" class="text-sm text-teal-700">← My classes</a>
      <div class="card p-4"><div class="text-lg font-semibold">{batch.batch_code}</div><div class="text-sm text-slate-500">{course?.name}</div></div>
      <form method="post" action={`/academy/batch/${batch.id}/session`} class="card space-y-2 p-4">
        <h2 class="font-semibold">Log today's session</h2>
        <div class="grid grid-cols-2 gap-2">
          <input type="date" name="date" value={today()} class="inp" />
          <select name="session_type" class="inp"><option value="theory">Theory</option><option value="practical">Practical</option><option value="field">Field</option></select>
          <input type="number" step="0.5" name="hours" value="2" class="inp" /><input name="topic" class="inp" placeholder="Topic" />
        </div>
        <button class="btn btn-p w-full">Save session</button>
      </form>
      <form method="post" action={`/academy/batch/${batch.id}/attendance`} class="card p-4">
        <h2 class="mb-2 font-semibold">Attendance</h2>
        <div class="mb-2 grid grid-cols-2 gap-2"><input type="date" name="date" value={today()} class="inp" /><select name="session_type" class="inp"><option value="theory">Theory</option><option value="practical">Practical</option><option value="field">Field</option></select></div>
        {adm.map((a) => <div class="flex items-center justify-between border-t py-2"><span>{a.student_name}</span>{sel(`status_${a.id}`)}</div>)}
        <button class="btn btn-p mt-3 w-full">Save attendance</button>
      </form>
      <div class="card p-4"><h2 class="mb-2 font-semibold">Assessment marks</h2>
        {adm.map((a) => (
          <details class="border-t py-2"><summary class="cursor-pointer">{a.student_name} <span class="text-xs text-slate-500">· {a.n} recorded</span></summary>
            <form method="post" action={`/academy/admission/${a.id}/assessment`} class="mt-2 grid grid-cols-2 gap-2">
              <select name="kind" class="inp">{['theory', 'practical', 'field', 'viva', 'final'].map((k) => <option value={k}>{label(k)}</option>)}</select>
              <input name="title" class="inp" placeholder="Title" required />
              <input type="number" step="0.5" name="marks" class="inp" placeholder="Marks" /><input type="number" step="0.5" name="max_marks" value="100" class="inp" />
              <input type="date" name="assessed_on" value={today()} class="inp" /><input name="remarks" class="inp" placeholder="Mentoring remarks" />
              <button class="btn btn-g col-span-2">Save mark</button>
            </form></details>
        ))}
      </div>
    </>
  ));
});

export default r;
