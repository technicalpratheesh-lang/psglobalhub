// Student portal and public certificate verification.
import { router, role, form, forbid, notFound } from './_shared';
import { mobile } from '../lib/render';
import { UserError } from '../lib/app';
import { DOC_TYPES } from '../lib/config';
import { dmy, inr, label } from '../lib/util';
import { BarePage } from '../views/layout';
import { Badge } from '../views/ui';
import { attendancePercent, feeBalance, scorePercent } from '../services/academy';
import { t } from '../i18n';

const r = router();

async function me(c: any) {
  const app = c.get('app');
  const s = await app.db.first('SELECT * FROM students WHERE user_id = ?', app.user!.id);
  if (!s) throw forbid('No student profile is linked to this login.');
  return s;
}

r.get('/portal', role('student'), async (c) => {
  const app = c.get('app');
  const s = await me(c);
  const adm = await app.db.all('SELECT a.*, b.batch_code, b.start_date, b.end_date, c.name AS course_name FROM admissions a JOIN batches b ON b.id = a.batch_id JOIN courses c ON c.id = b.course_id WHERE a.student_id = ?', s.id);
  const extra = new Map<number, any>();
  for (const a of adm) {
    extra.set(a.id, {
      att: await attendancePercent(app, a.id), sc: await scorePercent(app, a.id),
      ins: await app.db.all(`SELECT * FROM fee_installments WHERE admission_id = ? AND status != 'paid' ORDER BY seq`, a.id),
      asm: await app.db.all('SELECT * FROM assessments WHERE admission_id = ? ORDER BY assessed_on', a.id),
    });
  }
  const docs = await app.db.all('SELECT * FROM student_documents WHERE student_id = ? ORDER BY id DESC', s.id);
  const certs = await app.db.all(`SELECT * FROM certificates WHERE student_id = ? AND status = 'issued'`, s.id);
  return mobile(app, t('Student portal'), (
    <>
      <div class="card p-4"><div class="text-xs uppercase text-slate-500">DearCare Academy · {t('Student')}</div><div class="text-lg font-semibold">{s.name}</div><div class="text-sm text-slate-500">{s.student_code} · <Badge v={s.status} /></div></div>
      {adm.map((a) => { const x = extra.get(a.id); return (
        <div class="card p-4">
          <div class="font-semibold">{a.course_name}</div>
          <div class="text-sm text-slate-500">{t('Batch')} {a.batch_code} · {dmy(a.start_date)} – {dmy(a.end_date)}</div>
          <div class="mt-3 grid grid-cols-3 gap-2 text-center">
            <div class="rounded-lg bg-slate-50 p-2"><div class="text-xs text-slate-500">{t('Attendance')}</div><b>{x.att ?? '—'}%</b></div>
            <div class="rounded-lg bg-slate-50 p-2"><div class="text-xs text-slate-500">{t('Score')}</div><b>{x.sc ?? '—'}%</b></div>
            <div class="rounded-lg bg-slate-50 p-2"><div class="text-xs text-slate-500">{t('Fee due')}</div><b class={feeBalance(a) > 0 ? 'text-rose-600' : 'text-emerald-700'}>{inr(feeBalance(a))}</b></div>
          </div>
          {x.ins.length ? <table class="tbl mt-3 w-full"><tr><th>{t('Due date')}</th><th>{t('Amount')}</th><th>{t('Status')}</th></tr>{x.ins.map((i: any) => <tr><td>{dmy(i.due_on)}</td><td>{inr(i.amount - i.paid)}</td><td>{i.source === 'salary_deduction' ? t('From salary') : label(i.status)}</td></tr>)}</table> : null}
          {x.asm.length ? <details class="mt-3 text-sm"><summary class="cursor-pointer font-medium">{t('Assessment results')}</summary><table class="tbl mt-1 w-full">{x.asm.map((q: any) => <tr><td>{label(q.kind)}</td><td>{q.title}</td><td>{q.marks ?? '—'}/{Number(q.max_marks)}</td></tr>)}</table></details> : null}
        </div>
      ); })}
      <div class="card p-4"><h2 class="mb-2 font-semibold">{t('My certificates')}</h2>
        {certs.length ? certs.map((ct) => (
          <div class="border-t py-2"><b>{ct.title}</b><div class="text-xs text-slate-500">{ct.certificate_no} · {t('issued {d}', { d: dmy(ct.issued_on) })}</div>
            <div class="mt-1 flex gap-3 text-sm"><a class="text-teal-700 underline" href={`/portal/certificate/${ct.id}`}>{t('Download')}</a><a class="text-teal-700 underline" target="_blank" href={app.verifyUrl(ct.verify_code)}>{t('Verification page')}</a></div></div>
        )) : <p class="text-sm text-slate-500">{t('Your certificate will appear here once the academy issues it.')}</p>}
      </div>
      <div class="card p-4"><h2 class="mb-2 font-semibold">{t('My documents')}</h2>
        <form method="post" enctype="multipart/form-data" action="/portal/upload" class="space-y-2">
          <select name="doc_type" class="inp">{Object.entries(DOC_TYPES).map(([k, v]) => <option value={k}>{t(v)}</option>)}</select>
          <input type="file" name="file" accept="image/*,application/pdf" required class="inp" />
          <button class="btn btn-p w-full">{t('Upload for verification')}</button>
        </form>
        <table class="tbl mt-3 w-full">{docs.map((d) => <tr><td>{t(DOC_TYPES[d.doc_type] ?? d.doc_type)}</td><td><Badge v={d.status} /></td><td class="text-xs text-slate-500">{d.remarks}</td></tr>)}</table>
      </div>
    </>
  ));
});

r.post('/portal/upload', role('student'), async (c) => {
  const app = c.get('app');
  const s = await me(c);
  const f = await form(c);
  const type = String(f.get('doc_type') ?? '');
  if (!(type in DOC_TYPES)) throw new UserError('Choose the document type.');
  const key = await app.upload(`student-docs/${s.id}`, f.get('file'));
  if (!key) throw new UserError('Choose a file to upload.');
  await app.insert('student_documents', { student_id: s.id, doc_type: type, file_key: key, uploaded_by: app.user!.id });
  return app.back({ ok: 'Uploaded. The academy office will verify it.' }, '/portal');
});

r.get('/portal/certificate/:id', role('student'), async (c) => {
  const app = c.get('app');
  const s = await me(c);
  const ct = await app.db.first(`SELECT * FROM certificates WHERE id = ? AND student_id = ? AND status = 'issued'`, Number(c.req.param('id')), s.id);
  if (!ct) throw notFound();
  return c.redirect(ct.file_key ? (await app.fileUrl(ct.file_key))! : app.verifyUrl(ct.verify_code));
});

/* ---------- Public verification (no login) ---------- */
function VerifyPage({ appName, code, c }: { appName: string; code?: string; c?: any | null }) {
  const searched = code !== undefined;
  const row = (k: string, v: any) => <div class="flex justify-between gap-4"><dt class="text-slate-500">{k}</dt><dd class="text-right">{v}</dd></div>;
  return (
    <BarePage title="Certificate verification" appName={appName}>
      <div class="min-h-screen bg-slate-100"><div class="mx-auto max-w-lg p-4 pt-10">
        <div class="mb-6 text-center"><div class="mx-auto mb-2 grid h-12 w-12 place-items-center rounded-xl bg-violet-700 text-xl font-bold text-white">D</div>
          <h1 class="text-xl font-semibold">DearCare Academy</h1><p class="text-sm text-slate-500">Certificate verification</p></div>
        <form action="/verify" class="mb-5 flex gap-2 rounded-xl bg-white p-3 shadow-sm">
          <input name="code" value={code ?? ''} placeholder="Verification code or certificate number" class="flex-1 rounded-lg border px-3 py-2 uppercase" required />
          <button class="rounded-lg bg-violet-700 px-4 font-medium text-white">Verify</button>
        </form>
        {searched ? (c && c.status === 'issued' ? (
          <div class="rounded-2xl border-2 border-emerald-300 bg-white p-6 shadow-sm">
            <div class="mb-4 flex items-center gap-2 text-emerald-700"><b class="text-lg">✔ Genuine certificate</b></div>
            <dl class="space-y-2 text-sm">
              {row('Awarded to', <b>{c.student_name}</b>)}{row('Certificate', c.title)}{row('Course', c.course_name)}
              {row('Batch', `${c.batch_code} (${dmy(c.start_date)} – ${dmy(c.end_date)})`)}{c.grade ? row('Grade', c.grade) : null}
              {row('Certificate no.', <span class="font-mono">{c.certificate_no}</span>)}{row('Issued on', dmy(c.issued_on))}{row('Issued by', c.entity_legal ?? c.entity_name)}
            </dl>
          </div>
        ) : c && c.status === 'revoked' ? (
          <div class="rounded-2xl border-2 border-rose-300 bg-white p-6 text-rose-700 shadow-sm"><b class="text-lg">This certificate has been revoked.</b><p class="mt-1 text-sm text-slate-600">Certificate {c.certificate_no} is no longer valid. Contact DearCare Academy for details.</p></div>
        ) : (
          <div class="rounded-2xl border-2 border-amber-300 bg-white p-6 shadow-sm"><b class="text-lg text-amber-700">No certificate found</b><p class="mt-1 text-sm text-slate-600">Check the code and try again, or contact DearCare Academy directly.</p></div>
        )) : null}
        <p class="mt-8 text-center text-xs text-slate-400">Only certificates issued by DearCare Academy can be verified here.</p>
      </div></div>
    </BarePage>
  );
}

// Verification lives on the academy website. These routes only forward old links there (or work stand-alone when SITE_URL is not set).
r.get('/verify', async (c) => {
  const code = (c.req.query('code') ?? '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
  const site = c.get('app').env.SITE_URL;
  if (site) return c.redirect(code ? c.get('app').verifyUrl(code) : site.replace(/\/$/, '') + '/verify');
  if (code) return c.redirect(`/verify/${code}`);
  return c.html(<VerifyPage appName={c.get('app').env.APP_NAME} />);
});

r.get('/verify/:code', async (c) => {
  const app = c.get('app');
  const code = c.req.param('code').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 40);
  if (app.env.SITE_URL) return c.redirect(app.verifyUrl(code));
  const ct = await app.db.first(
    `SELECT t.*, s.name AS student_name, b.batch_code, b.start_date, b.end_date, co.name AS course_name, e.name AS entity_name, e.legal_name AS entity_legal
     FROM certificates t JOIN students s ON s.id = t.student_id JOIN admissions a ON a.id = t.admission_id JOIN batches b ON b.id = a.batch_id JOIN courses co ON co.id = b.course_id JOIN entities e ON e.id = t.entity_id
     WHERE (t.verify_code = ? OR t.certificate_no = ?) AND t.status IN ('issued','revoked')`, code, code,
  );
  if (ct) await app.db.run('UPDATE certificates SET verify_count = verify_count + 1 WHERE id = ?', ct.id);
  return c.html(<VerifyPage appName={app.env.APP_NAME} code={code} c={ct} />);
});

export default r;
