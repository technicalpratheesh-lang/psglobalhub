// Checklist part 2 pages: client account statement (+ public /s/), monthly feedback (+ public /f/), recruitment
// pipeline, performance & retention, message outbox. Staff self-service pages live in staffself.tsx.
import { router, auth, need, form, notFound, forbid, approver } from './_shared';
import { page } from '../lib/render';
import { UserError } from '../lib/app';
import { STAFF_DOC_TYPES } from '../lib/config';
import { addMonths, dmy, inr, label, phone10, today } from '../lib/util';
import { Badge, Card, Empty, PostButton, Stat } from '../views/ui';
import { BarePage } from '../views/layout';
import { ShareBox } from '../views/sharebox';
import { brandOf } from '../views/docs';
import { waNumber } from '../services/bills';
import * as Ledger from '../services/ledger';
import {
  CRITERIA, LOW_RATING, REFERRAL_AMOUNT, SCREENING, SKILLS_EVERY_MONTHS, STAGES, bonusCandidates, clientStatement, monthlyFeedback, quarter,
  scheduleInterview, setStage, statementLink, submitFeedback,
} from '../services/people';
import { t } from '../i18n';

const r = router();
const origin = (c: any) => new URL(c.req.url).origin;
const noIndex = (c: any) => { c.header('Cache-Control', 'no-store'); c.header('X-Robots-Tag', 'noindex'); };
const tokenOk = (tk: string) => /^[A-Za-z0-9_-]{16,40}$/.test(tk);

async function scoped(app: any, table: string, id: any) {
  const s = app.access.scope('t');
  const row = await app.db.first(`SELECT t.* FROM ${table} t WHERE t.id = ? AND ${s.sql}`, Number(id), ...s.params);
  if (!row) throw notFound();
  return row;
}
const Stars = ({ n }: { n: number | null }) => n == null ? <span class="text-slate-400">—</span> : <span class="whitespace-nowrap text-amber-500" title={`${n}/5`}>{'★'.repeat(Math.round(n))}<span class="text-slate-300">{'★'.repeat(5 - Math.round(n))}</span> <span class="text-xs text-slate-600">{Number(n).toFixed(1)}</span></span>;
const stars5 = (v: any) => (v.client_score == null ? null : Math.round((Number(v.client_score) / 16) * 10) / 10);

/* ============================ client account statement ============================ */
function StatementBody({ ent, client, st, customer }: { ent: any; client: any; st: Awaited<ReturnType<typeof clientStatement>>; customer?: boolean }) {
  const B = brandOf(ent);
  return (
    <div class="space-y-4">
      <div class="card overflow-hidden">
        <div class="p-5 text-white" style={`background:${B.navy}`}><img src={B.logo} alt={ent.name} class={`mb-2 h-12 ${B.onWhite ? 'rounded-lg bg-white px-2 py-1' : ''}`} /><div class="text-xl font-bold">{ent.name}</div><div class="text-xs opacity-90">{ent.address}</div><div class="text-xs opacity-90">{ent.phone}</div></div>
        <div class="p-5">
          <div class="text-sm text-slate-500">Account statement · അക്കൗണ്ട് സ്റ്റേറ്റ്‌മെന്റ് · {dmy(today())}</div>
          <div class="text-lg font-semibold">{client.name}{client.client_code ? <span class="text-sm font-normal text-slate-500"> · {client.client_code}</span> : null}</div>
          <div class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[['Total billed', st.total, ''], ['Received', st.received, 'text-emerald-700'], ['Advance', st.advance, 'text-sky-700'], ['Outstanding', st.outstanding, st.outstanding > 0 ? 'text-rose-600' : 'text-emerald-700']].map(([l, v, cls]) =>
              <div class="rounded-xl bg-slate-50 p-3"><div class="text-xs text-slate-500">{l}</div><div class={`text-lg font-bold ${cls}`}>{inr(v as number)}</div></div>)}
          </div>
          {st.pending > 0 ? <p class="mt-2 text-xs text-amber-700">{inr(st.pending)} {customer ? 'received recently — being confirmed by the office.' : 'in receipts waiting for verification (not counted yet).'}</p> : null}
        </div>
      </div>
      <div class="card overflow-x-auto"><div class="border-b border-slate-100 px-4 py-3 font-semibold">Invoices · ഇൻവോയ്സുകൾ</div>
        <table class="tbl w-full text-sm"><thead><tr><th>Invoice</th><th>Date / period</th><th class="text-right">Amount</th><th class="text-right">Paid</th><th class="text-right">Balance</th><th>Status</th></tr></thead><tbody>
          {st.invoices.length ? st.invoices.map((i: any) => <tr>
            <td>{customer ? (i.share_token ? <a class="text-teal-700" href={`/i/${i.share_token}`}>{i.invoice_no}</a> : i.invoice_no) : <a class="text-teal-700" href={`/m/invoices/${i.id}`}>{i.invoice_no}</a>}</td>
            <td>{i.period_start ? `${dmy(i.period_start)} – ${dmy(i.period_end)}` : dmy(i.invoice_date ?? i.created_at)}</td>
            <td class="text-right">{inr(i.amount)}</td><td class="text-right">{inr(i.paid_amount)}</td><td class="text-right font-medium">{inr(Number(i.amount) - Number(i.paid_amount))}</td><td><Badge v={i.status} /></td></tr>) : <Empty cols={6} text="No invoices yet." />}
        </tbody></table></div>
      <div class="card overflow-x-auto"><div class="border-b border-slate-100 px-4 py-3 font-semibold">Payments received · ലഭിച്ച തുകകൾ</div>
        <table class="tbl w-full text-sm"><thead><tr><th>Receipt</th><th>Date</th><th>Mode</th><th class="text-right">Amount</th><th>Status</th></tr></thead><tbody>
          {st.receipts.length ? st.receipts.map((x: any) => <tr>
            <td>{customer ? (x.share_token ? <a class="text-teal-700" href={`/r/${x.share_token}`}>{x.voucher_no}</a> : x.voucher_no) : <a class="text-teal-700" href={`/m/transactions/${x.id}`}>{x.voucher_no}</a>}</td>
            <td>{dmy(x.date)}</td><td>{label(x.mode ?? '')}</td><td class="text-right">{inr(x.amount)}</td><td><Badge v={x.status === 'draft' ? (customer ? 'received' : 'pending verification') : x.link_type ? 'received' : 'advance'} tone={x.status === 'draft' ? 'amber' : 'green'} /></td></tr>) : <Empty cols={5} text="No payments yet." />}
        </tbody></table></div>
    </div>
  );
}

r.get('/clients/:id{[0-9]+}/statement', need('care', 'finance'), async (c) => {
  const app = c.get('app');
  const client = await scoped(app, 'clients', c.req.param('id'));
  const [ent, st] = await Promise.all([app.db.find('entities', client.entity_id), clientStatement(app, client.id)]);
  const link = await statementLink(app, client, origin(c));
  return page(app, `Statement · ${client.name}`, (
    <div class="mx-auto max-w-4xl space-y-4">
      <a href={`/m/clients/${client.id}`} class="text-sm text-teal-700">← {client.name}</a>
      <StatementBody ent={ent} client={client} st={st} />
      <ShareBox url={link} wa={waNumber(client.phone)} email={client.email} title={`${ent.name} — account statement`}
        text={`${ent.name} — account statement for ${client.name}: billed ${inr(st.total)}, received ${inr(st.received)}${st.advance ? `, advance ${inr(st.advance)}` : ''}, outstanding ${inr(st.outstanding)}. Details:`} />
    </div>
  ));
});

r.get('/s/:token', async (c) => {
  const app = c.get('app');
  const tk = c.req.param('token');
  if (!tokenOk(tk)) throw notFound();
  const client = await app.db.first<any>('SELECT * FROM clients WHERE statement_token = ?', tk);
  if (!client) throw notFound();
  const [ent, st, duties, agrs, fb] = await Promise.all([app.db.find('entities', client.entity_id), clientStatement(app, client.id),
    app.db.all<any>(`SELECT a.duty_code, a.start_date, a.end_date, a.shift, a.service_type, a.status, s.name AS staff_name, s.designation, s.bio_token, s.staff_code FROM assignments a JOIN staff_members s ON s.id = a.staff_member_id WHERE a.client_id = ? AND a.status IN ('active','hold') ORDER BY a.start_date DESC`, client.id),
    app.db.all<any>(`SELECT token, title, status, signed_at FROM agreements WHERE client_id = ? AND kind = 'client' AND status != 'cancelled' ORDER BY id DESC`, client.id),
    app.db.first<any>(`SELECT token FROM feedback_requests WHERE client_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1`, client.id)]);
  noIndex(c);
  // the client's own page: current care, staff biodata, agreements, feedback, invoices and payments — nothing about anyone else
  const care = (
    <div class="card mb-4 p-5">
      <div class="font-semibold">Your care · നിങ്ങളുടെ പരിചരണം</div>
      {duties.length ? duties.map((d) => <div class="mt-2 flex items-center justify-between gap-2 rounded-xl bg-slate-50 p-3 text-sm">
        <div><div class="font-medium">{d.staff_name} <span class="text-xs text-slate-500">· {d.designation} · ID {d.staff_code}</span></div><div class="text-xs text-slate-500">{label(d.service_type ?? '')} · {label(d.shift)} · from {dmy(d.start_date)}</div></div>
        {d.bio_token ? <a class="text-teal-700" href={`/bio/${d.bio_token}`}>Biodata →</a> : null}</div>) : <p class="mt-1 text-sm text-slate-500">No running service.</p>}
      {agrs.map((a) => <a href={`/a/${a.token}`} class="mt-2 flex justify-between rounded-xl border border-slate-200 p-3 text-sm"><span>{a.title}</span><b class={a.status === 'accepted' ? 'text-emerald-700' : 'text-amber-700'}>{a.status === 'accepted' ? `✓ accepted ${dmy(a.signed_at)}` : 'Please read & accept →'}</b></a>)}
      {fb ? <a href={`/f/${fb.token}`} class="mt-2 block rounded-xl bg-amber-50 p-3 text-sm font-medium text-amber-900">★ Rate this month's care — 1 minute →</a> : null}
    </div>);
  return c.html(<BarePage title={`${ent.name} — my account`} appName={ent.name} lang={app.lang}><div class="mx-auto max-w-3xl p-4">{care}<StatementBody ent={ent} client={client} st={st} customer /></div></BarePage>);
});

/* ============================ public monthly feedback ============================ */
async function feedbackReq(app: any, tk: string) {
  if (!tokenOk(tk)) throw notFound();
  const f = await app.db.first(`SELECT f.*, s.name AS staff_name, s.staff_code, s.designation, s.photo_key, c.name AS client_name FROM feedback_requests f
    JOIN staff_members s ON s.id = f.staff_member_id JOIN clients c ON c.id = f.client_id WHERE f.token = ?`, tk);
  if (!f) throw notFound();
  return f;
}

function FeedbackPage({ app, f, ent, photo, error, done, values }: { app: any; f: any; ent: any; photo: string | null; error?: string; done?: boolean; values?: Record<string, string> }) {
  const B = brandOf(ent);
  const month = (() => { try { return new Date(`${f.period}-01T00:00:00`).toLocaleDateString(app.lang === 'ml' ? 'ml-IN' : app.lang === 'ta' ? 'ta-IN' : 'en-IN', { month: 'long', year: 'numeric' }); } catch { return f.period; } })();
  const phone = waNumber(ent.phone);
  return (
    <div class="mx-auto max-w-md p-4">
      <div class="mb-3 flex justify-end gap-1">{[['en', 'English'], ['ml', 'മലയാളം'], ['ta', 'தமிழ்']].map(([k, l]) => <form method="post" action="/lang"><input type="hidden" name="lang" value={k} /><button class={`rounded-full px-3 py-1 text-xs ${app.lang === k ? 'bg-slate-800 text-white' : 'bg-white ring-1 ring-slate-200'}`}>{l}</button></form>)}</div>
      <div class="card overflow-hidden">
        <div class="p-4 text-white" style={`background:${B.navy}`}><img src={B.logo} alt={ent.name} class={`h-10 ${B.onWhite ? 'rounded-lg bg-white px-2 py-1' : ''}`} /></div>
        <div class="p-5">
          <div class="flex items-center gap-3">
            {photo ? <img src={photo} alt="" class="h-16 w-16 rounded-xl object-cover" /> : <span class="grid h-16 w-16 place-items-center rounded-xl bg-slate-100 text-2xl text-slate-400">👤</span>}
            <div><div class="text-lg font-semibold">{f.staff_name}</div><div class="text-sm text-slate-500">{f.designation}{f.staff_code ? ` · ID ${f.staff_code}` : ''}</div><div class="text-xs text-slate-500">{t('Care in {month}', { month })} · {f.client_name}</div></div>
          </div>
          {done || f.status === 'answered' ? (
            <div class="mt-6 space-y-3 text-center">
              <div class="rounded-xl bg-emerald-50 p-4 text-emerald-800"><div class="text-3xl">🙏</div>{t('Thank you for your feedback!')}</div>
              {phone ? <a class="btn btn-g w-full" href={`https://wa.me/${phone}`}>{t('Message the office on WhatsApp')}</a> : null}
            </div>)
            : f.status === 'expired' ? <div class="mt-6 rounded-xl bg-slate-50 p-4 text-center">{t('This feedback link has expired.')}{ent.phone ? <div class="mt-2 text-sm">{t('Please call the office')}: <a class="text-teal-700" href={`tel:${ent.phone}`}>{ent.phone}</a></div> : null}</div> : (
            <form method="post" class="mt-5 space-y-4">
              <p class="text-sm text-slate-600">{t('Tap the stars: 1 = very poor, 5 = excellent.')}</p>
              {error ? <div class="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{t(error)}</div> : null}
              {CRITERIA.map(([k, en]) => (
                <fieldset><legend class="text-sm font-medium">{t(en)}</legend>
                  <div class="stars mt-1 flex flex-row-reverse justify-end gap-1">
                    {[5, 4, 3, 2, 1].map((n) => <><input type="radio" id={`${k}${n}`} name={k} value={n} class="peer sr-only" required checked={values?.[k] === String(n)} /><label for={`${k}${n}`} class="cursor-pointer px-0.5 text-4xl leading-none text-slate-300" title={`${n}`} aria-label={`${n} / 5`}>★</label></>)}
                  </div></fieldset>
              ))}
              <label class="block text-sm font-medium">{t('Any complaint?')}<textarea name="complaint" rows={2} maxlength={1500} class="inp mt-1">{values?.complaint ?? ''}</textarea></label>
              <label class="block text-sm font-medium">{t('Suggestions')}<textarea name="suggestions" rows={2} maxlength={1500} class="inp mt-1">{values?.suggestions ?? ''}</textarea></label>
              <button class="btn btn-p w-full !py-3" style={`background:${B.accent}`} onclick="var f=this.form;if(f.checkValidity()){this.disabled=true;this.textContent='…';f.submit()}">{t('Send feedback')}</button>
              <p class="text-center text-xs text-slate-400">{t("Your answers go only to {name}'s management.", { name: ent.name })}</p>
            </form>)}
        </div>
      </div>
      <style>{`.stars input:checked ~ label, .stars label:hover, .stars label:hover ~ label { color:#f59e0b }`}</style>
    </div>
  );
}

r.get('/f/:token', async (c) => {
  const app = c.get('app');
  const f = await feedbackReq(app, c.req.param('token'));
  const ent = await app.db.find('entities', f.entity_id);
  noIndex(c);
  return c.html(<BarePage title={`${t('Feedback')} · ${ent.name}`} appName={ent.name} lang={app.lang}><FeedbackPage app={app} f={f} ent={ent} photo={await app.fileUrl(f.photo_key)} /></BarePage>);
});

r.post('/f/:token', async (c) => {
  const app = c.get('app');
  const f = await feedbackReq(app, c.req.param('token'));
  const ent = await app.db.find('entities', f.entity_id);
  noIndex(c);
  const show = async (extra: any, status = 200) => c.html(<BarePage title={`${t('Feedback')} · ${ent.name}`} appName={ent.name} lang={app.lang}><FeedbackPage app={app} f={f} ent={ent} photo={await app.fileUrl(f.photo_key)} {...extra} /></BarePage>, status as any);
  const fd = await form(c);
  const values = Object.fromEntries([...CRITERIA.map(([k]) => k), 'complaint', 'suggestions'].map((k) => [k, String(fd.get(k) ?? '')]));
  try { await submitFeedback(app, f, fd); } catch (e) { if (e instanceof UserError) return /already been sent/.test(e.message) ? show({ done: true }) : show({ error: e.message, values }, 422); throw e; }
  return show({ done: true });
});

/* ============================ office: feedback & reviews ============================ */
r.get('/feedback', need('care'), async (c) => {
  const app = c.get('app');
  const s = app.access.scope('t');
  const tab = ['pending', 'answered', 'low', 'staff'].includes(c.req.query('tab') ?? '') ? c.req.query('tab')! : 'pending';
  const period = today().slice(0, 7);
  const [counts] = await app.db.all<any>(`SELECT SUM(t.status = 'pending') AS pending, SUM(t.status = 'answered' AND t.period = ?) AS answered,
      (SELECT COUNT(*) FROM client_reviews r WHERE r.status = 'open' AND ${s.sql.replace(/t\./g, 'r.')}) AS open_n
    FROM feedback_requests t WHERE ${s.sql}`, period, ...s.params, ...s.params);
  let body: any;
  if (tab === 'pending') {
    const rows = await app.db.all<any>(`SELECT t.*, c.name AS client_name, c.phone, s2.name AS staff_name FROM feedback_requests t JOIN clients c ON c.id = t.client_id JOIN staff_members s2 ON s2.id = t.staff_member_id
      WHERE t.status = 'pending' AND ${s.sql} ORDER BY t.created_at DESC LIMIT 300`, ...s.params);
    body = <table class="tbl w-full"><thead><tr><th>{t('Month')}</th><th>{t('Client')}</th><th>{t('Staff')}</th><th>{t('Asked on')}</th><th>{t('Reminded')}</th><th></th></tr></thead><tbody>
      {rows.length ? rows.map((x) => { const url = `${origin(c)}/f/${x.token}`; const msg = `Dear ${x.client_name}, please rate ${x.staff_name}'s care this month (1 minute): ${url}`; return <tr>
        <td>{x.period}</td><td>{x.client_name}</td><td>{x.staff_name}</td><td>{dmy(x.created_at)}</td><td>{x.reminded_at ? dmy(x.reminded_at) : '—'}</td>
        <td class="whitespace-nowrap"><a target="_blank" rel="noopener" class="btn !bg-[#25D366] !py-1 text-sm text-white" href={`https://wa.me/${waNumber(x.phone) ?? ''}?text=${encodeURIComponent(msg)}`}>WhatsApp</a> <a class="text-sm text-teal-700" href={url} target="_blank">{t('Open link')}</a></td></tr>; }) : <Empty cols={6} text="No feedback waiting." />}</tbody></table>;
  } else if (tab === 'staff') {
    const rows = await app.db.all<any>(`SELECT s2.id, s2.name, s2.staff_code, COUNT(r.id) AS n, ROUND(AVG(r.client_score) / 16.0, 1) AS avg, SUM(r.review_type = 'complaint') AS complaints, MAX(r.reviewed_on) AS last_on
      FROM client_reviews r JOIN staff_members s2 ON s2.id = r.staff_member_id WHERE ${s.sql.replace(/t\./g, 'r.')} GROUP BY s2.id ORDER BY avg ASC LIMIT 500`, ...s.params);
    body = <table class="tbl w-full"><thead><tr><th>{t('Staff')}</th><th>{t('Rating')}</th><th>{t('Reviews')}</th><th>{t('Complaints')}</th><th>{t('Last')}</th></tr></thead><tbody>
      {rows.length ? rows.map((x) => <tr><td><a class="text-teal-700" href={`/m/staff/${x.id}`}>{x.name}</a> <span class="text-xs text-slate-500">{x.staff_code}</span></td><td><Stars n={x.avg} /></td><td>{x.n}</td><td>{x.complaints || '—'}</td><td>{dmy(x.last_on)}</td></tr>) : <Empty cols={5} text="No reviews yet." />}</tbody></table>;
  } else {
    const where = tab === 'low' ? `(t.status = 'open' OR t.client_score < ${LOW_RATING * 16})` : `t.source = 'feedback_link'`;
    const rows = await app.db.all<any>(`SELECT t.*, c.name AS client_name, s2.name AS staff_name FROM client_reviews t JOIN clients c ON c.id = t.client_id LEFT JOIN staff_members s2 ON s2.id = t.staff_member_id
      WHERE ${where} AND ${s.sql} ORDER BY t.status = 'open' DESC, t.reviewed_on DESC LIMIT 300`, ...s.params);
    body = <table class="tbl w-full"><thead><tr><th>{t('Date')}</th><th>{t('Client')}</th><th>{t('Staff')}</th><th>{t('Rating')}</th><th>{t('Complaint / suggestion')}</th><th>{t('Status')}</th></tr></thead><tbody>
      {rows.length ? rows.map((x) => <tr><td><a class="text-teal-700" href={`/m/reviews/${x.id}`}>{dmy(x.reviewed_on)}</a></td><td>{x.client_name}</td><td>{x.staff_name ?? '—'}</td><td><Stars n={stars5(x)} /></td>
        <td class="max-w-xs text-sm">{x.comments ? <div class="text-rose-700">{x.comments}</div> : null}{x.suggestions ? <div class="text-slate-600">{x.suggestions}</div> : null}{x.resolution ? <div class="text-xs text-emerald-700">✓ {x.resolution}</div> : null}</td><td><Badge v={x.status} /></td></tr>) : <Empty cols={6} text="Nothing here." />}</tbody></table>;
  }
  return page(app, 'Client feedback', (
    <div class="space-y-4">
      <div class="grid gap-3 sm:grid-cols-3">
        <Stat label="Waiting for client" value={String(counts?.pending ?? 0)} icon="hourglass" tone="amber" href="/feedback?tab=pending" />
        <Stat label={`Answered in ${period}`} value={String(counts?.answered ?? 0)} icon="star" tone="teal" href="/feedback?tab=answered" />
        <Stat label="Complaints / low ratings open" value={String(counts?.open_n ?? 0)} icon="triangle-alert" tone="rose" href="/feedback?tab=low" />
      </div>
      <Card title="Monthly client feedback" icon="star" right={<PostButton action="/feedback/run" text={t('Create this month\'s requests now')} style="p" />} cls="overflow-x-auto">
        <div class="flex flex-wrap gap-2 px-4 py-2">{[['pending', 'Waiting'], ['answered', 'Answered'], ['low', 'Low ratings & complaints'], ['staff', 'Ratings by staff']].map(([k, l]) => <a href={`/feedback?tab=${k}`} class={`rounded-lg px-3 py-1 text-sm ${tab === k ? 'bg-teal-700 text-white' : 'ring-1 ring-slate-200'}`}>{t(l)}</a>)}</div>
        <p class="px-4 pb-2 text-xs text-slate-500">{t('Requests are created on the 1st of every month for each running duty and queued in Messages; clients who do not answer get one reminder after 5 days. Ratings below 3 stars or any complaint alert the supervisor and management.')}</p>
        {body}
      </Card>
    </div>
  ));
});

r.post('/feedback/run', need('care'), async (c) => {
  const app = c.get('app');
  const n = await monthlyFeedback(app);
  return app.back({ ok: `${n} feedback request(s) created and queued in Messages.` }, '/feedback');
});

r.post('/reviews/:id{[0-9]+}/resolve', need('care'), async (c) => {
  const app = c.get('app');
  const v = await scoped(app, 'client_reviews', c.req.param('id'));
  const note = String((await form(c)).get('resolution') ?? '').trim().slice(0, 1000);
  if (!note) throw new UserError('Write what was done (e.g. spoke to the nurse, replaced staff).');
  await app.patch('client_reviews', v.id, { resolution: note, resolved_by: app.user!.id, resolved_at: app.now(), status: 'closed' }, v);
  return app.back({ ok: 'Complaint marked resolved.' }, `/m/reviews/${v.id}`);
});

/* ============================ recruitment ============================ */
const RECRUIT_SQL = `(t.recruit_stage IS NOT NULL OR t.approval != 'approved')`;

r.get('/recruitment', need('staff.approve'), async (c) => {
  const app = c.get('app');
  const s = app.access.scope('t');
  const stage = c.req.query('stage') && c.req.query('stage')! in STAGES ? c.req.query('stage')! : '';
  const counts = await app.db.all<any>(`SELECT COALESCE(t.recruit_stage, CASE t.approval WHEN 'pending' THEN 'screening' WHEN 'rejected' THEN 'rejected' ELSE 'approved' END) AS st, COUNT(*) AS n
    FROM staff_members t WHERE ${RECRUIT_SQL} AND ${s.sql} GROUP BY st`, ...s.params);
  const cnt = Object.fromEntries(counts.map((x) => [x.st, x.n]));
  const rows = await app.db.all<any>(`SELECT t.*, b.name AS branch_name FROM staff_members t LEFT JOIN branches b ON b.id = t.branch_id
    WHERE ${RECRUIT_SQL} AND ${s.sql} ${stage ? `AND COALESCE(t.recruit_stage, CASE t.approval WHEN 'pending' THEN 'screening' WHEN 'rejected' THEN 'rejected' ELSE 'approved' END) = ?` : `AND COALESCE(t.recruit_stage, '') NOT IN ('approved','rejected')`}
    ORDER BY COALESCE(t.signup_at, t.created_at) DESC LIMIT 300`, ...s.params, ...(stage ? [stage] : []));
  const ents = app.access.entities.filter((e: any) => e.kind !== 'academy');
  const o = origin(c);
  return page(app, 'Recruitment', (
    <div class="space-y-4">
      <div class="flex flex-wrap gap-2">
        <a href="/recruitment" class={`rounded-lg px-3 py-1.5 text-sm ${!stage ? 'bg-teal-700 text-white' : 'bg-white ring-1 ring-slate-200'}`}>{t('In progress')}</a>
        {Object.entries(STAGES).map(([k, l]) => <a href={`/recruitment?stage=${k}`} class={`rounded-lg px-3 py-1.5 text-sm ${stage === k ? 'bg-teal-700 text-white' : 'bg-white ring-1 ring-slate-200'}`}>{t(l)} <b>{cnt[k] ?? 0}</b></a>)}
      </div>
      <Card title="Candidates" icon="user-plus" cls="overflow-x-auto">
        <table class="tbl w-full"><thead><tr><th>{t('Name')}</th><th>{t('Mobile')}</th><th>{t('Applied')}</th><th>{t('Source')}</th><th>{t('Stage')}</th><th>{t('Interview')}</th><th>{t('Office')}</th></tr></thead><tbody>
          {rows.length ? rows.map((x) => <tr><td><a class="text-teal-700" href={`/recruitment/${x.id}`}>{x.name}</a><div class="text-xs text-slate-500">{x.designation}{!x.user_id && x.recruit_stage === 'applied' ? ' · quick registration' : ''}</div></td>
            <td>{x.phone}</td><td>{dmy(x.signup_at ?? x.created_at)}</td><td>{label(x.source ?? '—')}</td><td><Badge v={STAGES[x.recruit_stage] ?? x.approval} /></td>
            <td>{x.interview_at ? `${dmy(String(x.interview_at).slice(0, 10))} ${String(x.interview_at).slice(11, 16)}` : '—'}</td><td>{x.branch_name}</td></tr>) : <Empty cols={7} text="No candidates here." />}
        </tbody></table>
      </Card>
      <Card title="Recruitment links" icon="link">
        <div class="space-y-3 p-4 text-sm">
          <p class="text-slate-500">{t('Post these on WhatsApp, Facebook, Instagram or your website. Each link records where the candidate came from. The quick link asks only name and mobile.')}</p>
          {ents.map((e: any) => (
            <div><div class="font-medium">{e.name}</div>
              <div class="mt-1 grid gap-1 sm:grid-cols-2">{['whatsapp', 'facebook', 'instagram', 'website'].flatMap((src) => [[`${label(src)} — full form`, `${o}/join?src=${src}&e=${e.id}`], [`${label(src)} — quick`, `${o}/join/quick?src=${src}`]]).map(([l, u]) =>
                <div class="flex items-center gap-2 rounded-lg bg-slate-50 px-2 py-1" x-data="{ok:false}"><span class="w-40 shrink-0 text-xs text-slate-500">{l}</span><code class="truncate text-xs">{u}</code><button type="button" class="ml-auto text-xs text-teal-700" {...{ '@click': `navigator.clipboard.writeText(${JSON.stringify(u)});ok=true` }} x-text="ok?'✓':'Copy'">Copy</button></div>)}</div></div>
          ))}
          <p class="text-xs text-slate-500">{t('Staff referral link: add &ref=<staff mobile> to a full-form link. The referrer earns')} {inr(REFERRAL_AMOUNT)} {t('after the new nurse completes 90 present days (approval needed).')}</p>
        </div>
      </Card>
    </div>
  ));
});

const VERIFY: [string, string][] = [['identity', 'Identity proof checked'], ['qualification', 'Qualification certificate checked'], ['experience', 'Experience certificate / previous work checked'], ['police', 'Police clearance certificate'], ['noc', 'NOC from previous employer']];

r.get('/recruitment/:id{[0-9]+}', need('staff.approve'), async (c) => {
  const app = c.get('app');
  const st = await scoped(app, 'staff_members', c.req.param('id'));
  const docs = await app.db.all<any>('SELECT * FROM staff_documents WHERE staff_member_id = ? ORDER BY id DESC', st.id);
  const scr = JSON.parse(st.screening_json || '{}'); const ver = JSON.parse(st.verify_json || '{}');
  const stage = st.recruit_stage ?? (st.approval === 'pending' ? 'screening' : st.approval === 'rejected' ? 'rejected' : 'approved');
  const o = origin(c);
  const invite = `${o}/join?phone=${st.phone}&e=${st.entity_id}${st.source ? `&src=${st.source}` : ''}`;
  return page(app, `Candidate · ${st.name}`, (
    <div class="grid gap-4 lg:grid-cols-2">
      <Card title={st.name} icon="user" right={<Badge v={STAGES[stage] ?? stage} />}>
        <div class="space-y-1 p-4 text-sm">
          <div>{st.designation} · {st.staff_code} · {st.phone} {st.gender ? `· ${label(st.gender)}` : ''}</div>
          <div class="text-slate-500">{st.home_area ?? ''} {st.district ? `· ${st.district}` : ''} · {t('Source')}: {label(st.source ?? '—')} · {t('Applied')} {dmy(st.signup_at ?? st.created_at)}</div>
          {st.referred_by_staff_id ? <div class="text-slate-500">{t('Referred by staff')} <a class="text-teal-700" href={`/m/staff/${st.referred_by_staff_id}`}>#{st.referred_by_staff_id}</a></div> : null}
          <div class="flex flex-wrap gap-2 pt-2">
            <a target="_blank" rel="noopener" class="btn !bg-[#25D366] !py-1.5 text-sm text-white" href={`https://wa.me/${waNumber(st.phone) ?? ''}`}>WhatsApp</a>
            <a class="btn btn-g !py-1.5 text-sm" href={`tel:${st.phone}`}>{t('Call')}</a>
            <a class="btn btn-g !py-1.5 text-sm" href={`/m/staff/${st.id}`}>{t('Full staff record')}</a>
            {!st.user_id && st.recruit_stage === 'applied' ? <a target="_blank" rel="noopener" class="btn btn-p !py-1.5 text-sm" href={`https://wa.me/${waNumber(st.phone) ?? ''}?text=${encodeURIComponent(`Hello ${st.name}, please complete your registration here: ${invite}`)}`}>{t('Send full registration link')}</a> : null}
          </div>
          {st.agreement_accepted_at ? <div class="pt-2 text-emerald-700">✓ {t('Staff agreement accepted')} {dmy(st.agreement_accepted_at, true)}{st.joined_confirmed_at ? ` · ${t('joining confirmed')}` : ''}</div> : stage === 'approved' ? <div class="pt-2 text-amber-700">{t('Waiting for the staff agreement to be accepted in the app.')}</div> : null}
        </div>
      </Card>
      <Card title="Screening answers" icon="list-checks">
        <table class="tbl w-full text-sm">{SCREENING.map(([k, q]) => <tr><td class="text-slate-500">{q}</td><td class="font-medium">{scr[k] ?? '—'}</td></tr>)}</table>
      </Card>
      <Card title="Interview" icon="calendar-clock">
        <form method="post" action={`/recruitment/${st.id}/interview`} class="grid gap-2 p-4 sm:grid-cols-3">
          <input type="datetime-local" name="at" required class="inp" value={st.interview_at ? String(st.interview_at).replace(' ', 'T').slice(0, 16) : ''} />
          <select name="mode" class="inp">{['phone', 'video', 'office'].map((m) => <option value={m} selected={st.interview_mode === m}>{t(label(m))}</option>)}</select>
          <input name="link" class="inp" placeholder="Video call link" value={st.interview_link ?? ''} maxlength={300} />
          <button class="btn btn-g sm:col-span-3">{t('Schedule & notify')}</button>
        </form>
        <form method="post" action={`/recruitment/${st.id}/assess`} class="grid gap-2 border-t border-slate-100 p-4 sm:grid-cols-4">
          <label class="text-sm">{t('Interview score (1–10)')}<input type="number" name="score" min="1" max="10" required class="inp mt-1" value={st.interview_score ?? ''} /></label>
          <label class="text-sm sm:col-span-3">{t('Assessment remarks')}<textarea name="remarks" rows={2} maxlength={1000} class="inp mt-1">{st.interview_remarks ?? ''}</textarea></label>
          <button class="btn btn-g sm:col-span-4">{t('Save assessment')}</button>
        </form>
      </Card>
      <Card title="Verification & reference check" icon="shield-check">
        <form method="post" action={`/recruitment/${st.id}/verify`} class="space-y-2 p-4 text-sm">
          {VERIFY.map(([k, l]) => <label class="flex items-center gap-2"><input type="checkbox" name={k} value="1" checked={!!ver[k]} class="h-4 w-4" />{t(l)}{ver[k] ? <span class="text-xs text-slate-500">— {ver[k].by} · {dmy(ver[k].on)}</span> : null}</label>)}
          <div class="grid gap-2 pt-2 sm:grid-cols-2"><input name="ref_name" class="inp" placeholder={t('Previous employer / referee name')} value={st.ref_name ?? ''} maxlength={100} /><input name="ref_phone" class="inp" placeholder={t('Referee phone')} value={st.ref_phone ?? ''} maxlength={15} /></div>
          <textarea name="ref_result" rows={2} maxlength={600} class="inp" placeholder={t('What the referee said')}>{st.ref_result ?? ''}</textarea>
          <button class="btn btn-g w-full">{t('Save checks')}</button>
        </form>
        <div class="border-t border-slate-100 p-4 text-sm"><div class="mb-1 font-medium">{t('Documents')}</div>
          {docs.length ? docs.map((d) => <div class="flex justify-between"><span>{t(STAFF_DOC_TYPES[d.doc_type]?.[0] ?? d.doc_type)}{d.expires_on ? ` · ${t('expires')} ${dmy(d.expires_on)}` : ''}</span><Badge v={d.status} /></div>) : <div class="text-slate-500">{t('No documents uploaded.')}</div>}
          <a class="text-xs text-teal-700" href={`/m/staff/${st.id}`}>{t('Verify or add documents on the staff record →')}</a></div>
      </Card>
      <Card title="Decision" icon="gavel" cls="lg:col-span-2">
        <form method="post" action={`/recruitment/${st.id}/stage`} class="flex flex-wrap items-end gap-2 p-4">
          <label class="text-sm">{t('Move to')}<select name="stage" class="inp mt-1">{Object.entries(STAGES).map(([k, l]) => <option value={k} selected={k === stage}>{t(l)}</option>)}</select></label>
          <input name="note" class="inp flex-1" maxlength={300} placeholder={t('Note (optional)')} />
          <button class="btn btn-p">{t('Save')}</button>
        </form>
        <p class="px-4 pb-4 text-xs text-slate-500">{t('Approved → added to the approved staff pool and asked to accept the staff agreement. Training required → a DearCare Academy enquiry is created. Rejected → the login is closed.')}</p>
      </Card>
    </div>
  ));
});

r.post('/recruitment/:id{[0-9]+}/:act{stage|interview|assess|verify}', need('staff.approve'), async (c) => {
  const app = c.get('app');
  const st = await scoped(app, 'staff_members', c.req.param('id'));
  const f = await form(c);
  const s = (k: string, n = 300) => String(f.get(k) ?? '').trim().slice(0, n) || null;
  const act = c.req.param('act');
  if (act === 'stage') {
    const stage = s('stage') ?? '';
    if (stage === 'approved' && !st.user_id && st.recruit_stage === 'applied') throw new UserError('This is a quick registration — send the full registration link first, so the office has their details and documents.');
    await setStage(app, st, stage, s('note'));
    return app.back({ ok: `Moved to ${STAGES[stage]}.` });
  }
  if (act === 'interview') { await scheduleInterview(app, st, s('at') ?? '', s('mode') ?? '', s('link')); return app.back({ ok: 'Interview scheduled — the candidate is told in the app and a WhatsApp message is queued.' }); }
  if (act === 'assess') {
    const score = Number(s('score'));
    if (!Number.isInteger(score) || score < 1 || score > 10) throw new UserError('Score must be 1 to 10.');
    await app.patch('staff_members', st.id, { interview_score: score, interview_remarks: s('remarks', 1000), recruit_stage: ['applied', 'screening', 'interview'].includes(st.recruit_stage ?? '') ? 'verification' : st.recruit_stage }, st);
    return app.back({ ok: 'Assessment saved.' });
  }
  const old = JSON.parse(st.verify_json || '{}');
  const ver: Record<string, any> = {};
  for (const [k] of VERIFY) if (f.get(k)) ver[k] = old[k] ?? { by: app.user!.name, on: today() };
  await app.patch('staff_members', st.id, { verify_json: JSON.stringify(ver), ref_name: s('ref_name', 100), ref_phone: phone10(s('ref_phone', 15)), ref_result: s('ref_result', 600) }, st);
  return app.back({ ok: 'Checks saved.' });
});

/* duty offer: office offers an open duty straight to one approved nurse; she accepts or declines in the app */
r.post('/open-duties/:id{[0-9]+}/offer', need('care'), async (c) => {
  const app = c.get('app');
  const od = await scoped(app, 'open_duties', c.req.param('id'));
  if (od.status !== 'open') throw new UserError('This duty is no longer open.');
  const sid = Number((await form(c)).get('staff_member_id'));
  const st = await app.db.first<any>(`SELECT * FROM staff_members WHERE id = ? AND entity_id = ? AND approval = 'approved'`, sid, od.entity_id);
  if (!st) throw new UserError('Choose an approved nurse.');
  await app.db.run(`INSERT INTO duty_applications (open_duty_id, staff_member_id, status, note) VALUES (?, ?, 'offered', ?) ON CONFLICT (open_duty_id, staff_member_id) DO UPDATE SET status = 'offered', updated_at = CURRENT_TIMESTAMP`, od.id, st.id, `Offered by ${app.user!.name}`);
  if (st.user_id) await app.alert('duty_offer', `Duty offer ${od.ref_no} from ${dmy(od.start_date)} — ${inr(od.staff_rate)}/day. Accept or decline.`, { user_id: st.user_id, entity_id: od.entity_id, url: '/me/work', dedupe_key: `offer-${od.id}-${st.id}` });
  await app.db.run(`INSERT OR IGNORE INTO messages (entity_id, branch_id, kind, to_name, to_phone, body, link, ref_type, ref_id, dedupe_key) VALUES (?,?,?,?,?,?,?,?,?,?)`,
    od.entity_id, od.branch_id, 'duty', st.name, st.phone, `Hello ${st.name}, a duty is offered to you from ${dmy(od.start_date)} (${inr(od.staff_rate)}/day). Open the app to accept:`, '/me/work', 'open_duty', od.id, `offer-${od.id}-${st.id}`);
  return app.back({ ok: `Offered to ${st.name}.` });
});

/* ============================ performance & retention ============================ */
const SKILLS = ['Patient handling & transfers', 'Vital signs & monitoring', 'Medication & injections', 'Hygiene & bed-sore care', 'Feeding / tube care', 'Documentation & reports', 'Communication with family', 'Emergency response'];

r.get('/performance', need('staff.approve'), async (c) => {
  const app = c.get('app');
  const s = app.access.scope('t');
  const [inc, cands, due] = await Promise.all([
    app.db.all<any>(`SELECT t.*, s2.name AS staff_name, s3.name AS referred_name FROM incentives t JOIN staff_members s2 ON s2.id = t.staff_member_id LEFT JOIN staff_members s3 ON s3.id = t.referred_staff_id
      WHERE ${s.sql} ORDER BY CASE t.status WHEN 'eligible' THEN 0 WHEN 'approved' THEN 1 WHEN 'tracking' THEN 2 ELSE 3 END, t.id DESC LIMIT 200`, ...s.params),
    bonusCandidates(app),
    app.db.all<any>(`SELECT t.id, t.name, t.staff_code, (SELECT MAX(assessed_on) FROM staff_assessments a WHERE a.staff_member_id = t.id AND a.kind = 'skills') AS last_on,
        COALESCE((SELECT MAX(next_due) FROM staff_assessments a WHERE a.staff_member_id = t.id AND a.kind = 'skills'), date(COALESCE(t.approved_at, t.created_at), '+6 months')) AS due_on
      FROM staff_members t WHERE t.approval = 'approved' AND t.status != 'inactive' AND ${s.sql} ORDER BY due_on LIMIT 300`, ...s.params),
  ]);
  const accounts = await app.db.all<any>(`SELECT id, name, type, entity_id FROM accounts WHERE active = 1 AND entity_id IN (${app.access.entityIds().map(() => '?').join(',') || 'NULL'}) ORDER BY name`, ...app.access.entityIds());
  const overdue = due.filter((d) => d.due_on <= today());
  return page(app, 'Performance & retention', (
    <div class="space-y-4">
      <Card title="Referral incentives & bonuses" icon="gift" cls="overflow-x-auto">
        <table class="tbl w-full"><thead><tr><th>{t('Staff')}</th><th>{t('For')}</th><th>{t('Amount')}</th><th>{t('Status')}</th><th></th></tr></thead><tbody>
          {inc.length ? inc.map((x) => <tr><td><a class="text-teal-700" href={`/m/staff/${x.staff_member_id}`}>{x.staff_name}</a></td>
            <td class="text-sm">{x.kind === 'referral' ? <>{t('Referred')} {x.referred_name}</> : <>{t('3-month performance bonus')} {x.period}</>}<div class="text-xs text-slate-500">{x.notes}</div></td>
            <td>{inr(x.amount)}</td><td><Badge v={x.status} /></td>
            <td class="whitespace-nowrap">
              {['eligible', 'tracking'].includes(x.status) && app.access.mayApprove('staff') ? <><PostButton action={`/performance/incentive/${x.id}/approve`} text={t('Approve')} style="p" confirm={x.status === 'tracking' ? 'Not eligible yet — approve anyway?' : undefined} /> <PostButton action={`/performance/incentive/${x.id}/reject`} text={t('Reject')} style="d" confirm="Reject this incentive?" /></> : null}
              {x.status === 'approved' && app.can('finance') ? <details><summary class="cursor-pointer text-sm text-teal-700">{t('Pay')}</summary>
                <form method="post" action={`/performance/incentive/${x.id}/paid`} class="mt-1 flex gap-1"><select name="account_id" class="inp !py-1 text-sm">{accounts.filter((a) => a.entity_id === x.entity_id).map((a) => <option value={a.id}>{a.name}</option>)}</select><button class="btn btn-p !py-1 text-sm">{t('Record payment')}</button></form></details> : null}
            </td></tr>) : <Empty cols={5} text="No incentives yet. Referrals are tracked automatically when a new nurse gives a staff member's mobile at sign-up." />}
        </tbody></table>
      </Card>
      <Card title={`3-month performance bonus — ${quarter()}`} icon="trophy" cls="overflow-x-auto">
        <p class="px-4 pt-2 text-xs text-slate-500">{t('Nurses with about 90 present days in the last three months. Check rating and complaints, then award.')}</p>
        <table class="tbl w-full"><thead><tr><th>{t('Staff')}</th><th>{t('Present days')}</th><th>{t('Rating')}</th><th>{t('Complaints')}</th><th></th></tr></thead><tbody>
          {cands.length ? cands.map((x) => <tr><td><a class="text-teal-700" href={`/m/staff/${x.id}`}>{x.name}</a></td><td>{x.days}</td><td><Stars n={x.rating} /></td><td class={x.complaints ? 'text-rose-600' : ''}>{x.complaints}</td>
            <td>{x.awarded ? <Badge v="awarded" tone="green" /> : <form method="post" action="/performance/bonus" class="flex gap-1"><input type="hidden" name="staff_member_id" value={x.id} /><input type="number" name="amount" min="1" required class="inp !w-28 !py-1" placeholder="₹" /><button class="btn btn-g !py-1 text-sm">{t('Award')}</button></form>}</td></tr>) : <Empty cols={5} text="No one has completed three months of duty yet." />}
        </tbody></table>
      </Card>
      <Card title="Skills assessments (every six months)" icon="clipboard-check" right={overdue.length ? <span class="text-rose-600">{overdue.length} {t('due')}</span> : null} cls="overflow-x-auto">
        <table class="tbl w-full"><thead><tr><th>{t('Staff')}</th><th>{t('Last assessed')}</th><th>{t('Next due')}</th><th></th></tr></thead><tbody>
          {due.length ? due.slice(0, 100).map((x) => <tr><td>{x.name} <span class="text-xs text-slate-500">{x.staff_code}</span></td><td>{x.last_on ? dmy(x.last_on) : '—'}</td><td class={x.due_on <= today() ? 'font-medium text-rose-600' : ''}>{dmy(x.due_on)}</td><td><a class="text-sm text-teal-700" href={`/performance/assess/${x.id}`}>{t('Assess')}</a></td></tr>) : <Empty cols={4} />}
        </tbody></table>
      </Card>
    </div>
  ));
});

r.post('/performance/incentive/:id{[0-9]+}/:act{approve|reject|paid}', need('staff.approve', 'finance'), async (c) => {
  const app = c.get('app');
  const x = await scoped(app, 'incentives', c.req.param('id'));
  const act = c.req.param('act');
  if (act !== 'paid') {
    if (!app.access.mayApprove('staff')) throw forbid('Only staff assigned for approval can do this.');
    if (!['tracking', 'eligible'].includes(x.status)) throw new UserError('Already decided.');
    await app.patch('incentives', x.id, { status: act === 'approve' ? 'approved' : 'rejected', decided_by: app.user!.id, decided_at: app.now() }, x);
    return app.back({ ok: act === 'approve' ? 'Approved — finance can now pay it.' : 'Rejected.' });
  }
  if (!app.can('finance')) throw forbid();
  if (x.status !== 'approved') throw new UserError('Approve it first.');
  const st = await app.db.find('staff_members', x.staff_member_id);
  const tx = await Ledger.record(app, { entity_id: x.entity_id, branch_id: x.branch_id, account_id: Number((await form(c)).get('account_id')), date: today(), direction: 'out', category: 'staff_incentive', amount: Number(x.amount),
    party_name: st.name, party_type: 'staff', party_id: st.id, link_type: 'incentive', link_id: x.id, description: x.kind === 'referral' ? 'Staff referral incentive' : `Performance bonus ${x.period}` });
  await app.patch('incentives', x.id, { status: 'paid', transaction_id: tx }, x);
  if (st.user_id) await app.alert('incentive', `${x.kind === 'referral' ? 'Referral incentive' : 'Performance bonus'} of ${inr(x.amount)} has been paid.`, { user_id: st.user_id, entity_id: x.entity_id, url: '/me/pay' });
  return app.back({ ok: 'Payment recorded in the day book (needs approval like any entry).' });
});

r.post('/performance/bonus', approver('staff'), async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const st = await scoped(app, 'staff_members', f.get('staff_member_id'));
  const amount = Number(f.get('amount'));
  if (!(amount > 0) || amount > 100000) throw new UserError('Enter the bonus amount.');
  if (await app.db.value(`SELECT id FROM incentives WHERE staff_member_id = ? AND kind = 'performance_bonus' AND period = ?`, st.id, quarter())) throw new UserError('A bonus is already recorded for this quarter.');
  await app.insert('incentives', { entity_id: st.entity_id, branch_id: st.branch_id, staff_member_id: st.id, kind: 'performance_bonus', period: quarter(), amount, status: 'approved', decided_by: app.user!.id, decided_at: app.now(), notes: '3-month performance bonus' });
  return app.back({ ok: `Bonus of ${inr(amount)} approved for ${st.name}.` });
});

r.get('/performance/assess/:id{[0-9]+}', need('staff.approve', 'care'), async (c) => {
  const app = c.get('app');
  const st = await scoped(app, 'staff_members', c.req.param('id'));
  const hist = await app.db.all<any>('SELECT a.*, u.name AS by_name FROM staff_assessments a LEFT JOIN users u ON u.id = a.user_id WHERE a.staff_member_id = ? ORDER BY a.assessed_on DESC LIMIT 20', st.id);
  return page(app, `Assessment · ${st.name}`, (
    <div class="grid gap-4 lg:grid-cols-2">
      <Card title={`Assess ${st.name}`} icon="clipboard-check">
        <form method="post" class="space-y-2 p-4">
          <select name="kind" class="inp"><option value="skills">{t('Six-monthly skills assessment')}</option><option value="supervisor">{t('Supervisor visit / assessment')}</option></select>
          <table class="tbl w-full text-sm">{SKILLS.map((k, i) => <tr><td>{t(k)}</td><td><select name={`s${i}`} class="inp !py-1"><option value="">—</option>{[5, 4, 3, 2, 1].map((n) => <option value={n}>{n} ★</option>)}</select></td></tr>)}</table>
          <textarea name="remarks" rows={3} maxlength={1000} class="inp" placeholder={t('Remarks, training needs')}></textarea>
          <button class="btn btn-p w-full">{t('Save assessment')}</button>
        </form>
      </Card>
      <Card title="History" icon="history" cls="overflow-x-auto">
        <table class="tbl w-full text-sm"><thead><tr><th>{t('Date')}</th><th>{t('Type')}</th><th>{t('Score')}</th><th>{t('By')}</th></tr></thead><tbody>
          {hist.length ? hist.map((h) => <tr><td>{dmy(h.assessed_on)}</td><td>{t(label(h.kind))}</td><td><Stars n={h.overall} /></td><td>{h.by_name}<div class="text-xs text-slate-500">{h.remarks}</div></td></tr>) : <Empty cols={4} />}
        </tbody></table>
      </Card>
    </div>
  ));
});

r.post('/performance/assess/:id{[0-9]+}', need('staff.approve', 'care'), async (c) => {
  const app = c.get('app');
  const st = await scoped(app, 'staff_members', c.req.param('id'));
  const f = await form(c);
  const kind = f.get('kind') === 'supervisor' ? 'supervisor' : 'skills';
  const scores: Record<string, number> = {};
  SKILLS.forEach((k, i) => { const v = Number(f.get(`s${i}`)); if (v >= 1 && v <= 5) scores[k] = v; });
  const vals = Object.values(scores);
  if (!vals.length) throw new UserError('Give at least one score.');
  const overall = Math.round(vals.reduce((a, b) => a + b, 0) / vals.length);
  await app.insert('staff_assessments', { entity_id: st.entity_id, branch_id: st.branch_id, staff_member_id: st.id, kind, assessed_on: today(), user_id: app.user!.id, scores_json: JSON.stringify(scores), overall,
    remarks: String(f.get('remarks') ?? '').trim().slice(0, 1000) || null, next_due: kind === 'skills' ? addMonths(today(), SKILLS_EVERY_MONTHS) : null });
  return app.back({ ok: 'Assessment saved.' }, `/m/staff/${st.id}`);
});

/* ============================ message outbox ============================ */
r.get('/messages', need('care', 'finance', 'staff.approve'), async (c) => {
  const app = c.get('app');
  const s = app.access.scope('t');
  const status = ['pending', 'sent', 'failed', 'skipped'].includes(c.req.query('status') ?? '') ? c.req.query('status')! : 'pending';
  const rows = await app.db.all<any>(`SELECT t.* FROM messages t WHERE t.status = ? AND ${s.sql} ORDER BY t.created_at DESC LIMIT 300`, status, ...s.params);
  const o = origin(c);
  const full = (m: any) => `${m.body}${m.link ? ` ${m.link.startsWith('/') ? o + m.link : m.link}` : ''}`;
  return page(app, 'Messages', (
    <Card title="Messages to send" icon="send" cls="overflow-x-auto">
      <div class="flex flex-wrap gap-2 px-4 py-2">{['pending', 'sent', 'failed', 'skipped'].map((k) => <a href={`/messages?status=${k}`} class={`rounded-lg px-3 py-1 text-sm ${status === k ? 'bg-teal-700 text-white' : 'ring-1 ring-slate-200'}`}>{t(label(k))}</a>)}</div>
      <p class="px-4 pb-2 text-xs text-slate-500">{t('Payment reminders, feedback requests, interview and joining reminders and duty offers are queued here every morning. Tap WhatsApp or Email to send from this phone or computer, then mark it Sent — or Failed with the reason (wrong number, not on WhatsApp). Automatic sending and delivery reports need the WhatsApp Business API (Tecnavis Connect).')}</p>
      <table class="tbl w-full"><thead><tr><th>{t('Created')}</th><th>{t('Type')}</th><th>{t('To')}</th><th>{t('Message')}</th><th></th></tr></thead><tbody>
        {rows.length ? rows.map((m) => <tr>
          <td class="text-sm">{dmy(m.created_at)}</td><td><Badge v={label(m.kind)} /></td><td class="text-sm">{m.to_name}<div class="text-xs text-slate-500">{m.to_phone ?? ''} {m.to_email ?? ''}</div></td>
          <td class="max-w-md text-sm">{full(m)}{m.error ? <div class="text-xs text-rose-600">{m.error}</div> : null}{m.sent_at ? <div class="text-xs text-slate-500">{label(m.channel ?? '')} · {dmy(m.sent_at, true)}</div> : null}</td>
          <td class="whitespace-nowrap">{status === 'pending' ? <div class="flex flex-col gap-1">
            {m.to_phone ? <a target="_blank" rel="noopener" class="btn !bg-[#25D366] !py-1 text-xs text-white" href={`https://wa.me/${waNumber(m.to_phone)}?text=${encodeURIComponent(full(m))}`}>WhatsApp</a> : null}
            {m.to_email ? <a class="btn btn-g !py-1 text-xs" href={`mailto:${encodeURIComponent(m.to_email)}?subject=${encodeURIComponent(label(m.kind))}&body=${encodeURIComponent(full(m))}`}>Email</a> : null}
            <form method="post" action={`/messages/${m.id}`} class="flex gap-1"><input type="hidden" name="channel" value={m.to_phone ? 'whatsapp' : 'email'} />
              <button name="status" value="sent" class="rounded bg-emerald-600 px-2 py-0.5 text-xs text-white">{t('Sent')}</button>
              <button name="status" value="failed" class="rounded bg-rose-600 px-2 py-0.5 text-xs text-white" onclick="this.form.error.value=prompt('Why did it fail?')||'';">{t('Failed')}</button>
              <button name="status" value="skipped" class="rounded px-2 py-0.5 text-xs ring-1 ring-slate-300">{t('Skip')}</button><input type="hidden" name="error" /></form>
          </div> : <PostButton action={`/messages/${m.id}`} fields={{ status: 'pending' }} text={t('Back to send')} />}</td></tr>) : <Empty cols={5} text="Nothing to send." />}
      </tbody></table>
    </Card>
  ));
});

r.post('/messages/:id{[0-9]+}', need('care', 'finance', 'staff.approve'), async (c) => {
  const app = c.get('app');
  const m = await scoped(app, 'messages', c.req.param('id'));
  const f = await form(c);
  const status = String(f.get('status') ?? '');
  if (!['sent', 'failed', 'skipped', 'pending'].includes(status)) throw new UserError('Choose sent, failed or skip.');
  await app.patch('messages', m.id, { status, channel: status === 'pending' ? null : String(f.get('channel') ?? '') || null, sent_at: status === 'pending' ? null : app.now(), sent_by: app.user!.id, error: status === 'failed' ? String(f.get('error') ?? '').slice(0, 300) || 'Not delivered' : null }, m);
  return app.back({ ok: `Marked ${status}.` });
});

export default r;
