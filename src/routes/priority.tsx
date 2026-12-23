import { ROLES } from '../lib/config';
import { APPROVERS_KEY, EDITABLE_ROLES, roleHasByDefault } from '../lib/permissions';
// Engineer priority checklist (20/12/2026): approval controls, bank reconciliation, commission & GST, duty hold →
// activate, client & staff agreements (sent online, accepted, signed copy kept), shareable staff biodata, management
// dashboard. Public pages (/a/, /bio/) use unguessable links, no-store and noindex.
import { router, auth, need, role, form, notFound, forbid } from './_shared';
import { page } from '../lib/render';
import { UserError } from '../lib/app';
import { STAFF_DOC_TYPES } from '../lib/config';
import { addDays, dmy, inr, label, monthEnd, monthStart, phone10, randomToken, round2, today } from '../lib/util';
import { Badge, Card, Empty, PostButton, Stat } from '../views/ui';
import { BarePage } from '../views/layout';
import { ShareBox } from '../views/sharebox';
import { brandOf } from '../views/docs';
import { waNumber } from '../services/bills';
import * as Ledger from '../services/ledger';
import { autoPresent } from '../services/autopresent';
import { queueMessage } from '../services/people';
import * as Pause from '../services/pause';
import { bumpLedger } from '../lib/cache';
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
const age = (dob: string | null) => { if (!dob) return null; const d = new Date(dob), n = new Date(today()); let a = n.getFullYear() - d.getFullYear(); if (n < new Date(n.getFullYear(), d.getMonth(), d.getDate())) a--; return a > 0 && a < 100 ? a : null; };

/* ============================ 5. approval controls ============================ */
r.get('/finance/controls', role('owner'), async (c) => {
  const app = c.get('app');
  const people = await app.db.all<any>(`SELECT id, name, role FROM users WHERE is_active = 1 AND role IN (${EDITABLE_ROLES.map(() => '?').join(',')}) ORDER BY name`, ...EDITABLE_ROLES);
  const may = (role: string, module: string) => app.access.overrides[role]?.[`m:${module}`] ?? roleHasByDefault(role, module);
  const Pick = ({ kind, title, help, module }: { kind: 'money' | 'staff'; title: string; help: string; module: string }) => {
    const chosen = app.access.approvers[kind];
    const list = people.filter((u) => may(u.role, module));
    return (
      <fieldset class="rounded-xl border border-slate-200 p-3">
        <legend class="px-1 font-medium">{t(title)}</legend>
        <p class="mb-2 text-xs text-slate-500">{t(help)}</p>
        {chosen ? null : <p class="mb-2 rounded-lg bg-amber-50 px-2 py-1 text-xs text-amber-800">{t('Not assigned yet: everyone listed here can approve. Untick and save to limit it.')}</p>}
        <div class="grid gap-2 sm:grid-cols-2">{list.map((u) => <label class="flex items-center gap-2"><input type="checkbox" name={kind} value={String(u.id)} class="h-4 w-4" checked={chosen ? chosen.includes(u.id) : true} /><span>{u.name} <span class="text-xs text-slate-500">({t(ROLES[u.role])})</span></span></label>)}</div>
      </fieldset>
    );
  };
  const ents = await app.db.all<any>(`SELECT * FROM entities WHERE active = 1 ORDER BY id`);
  const on = await Promise.all(ents.map((e) => Ledger.twoStep(app, e.id)));
  return page(app, 'Approval controls', (
    <div class="mx-auto max-w-3xl space-y-4">
      <Card title="Staff assigned for approval" icon="user-round-check">
        <form method="post" action="/finance/approvers" class="space-y-3 p-4 text-sm">
          <p class="text-slate-600">{t('Only the people ticked here can approve. The owner can always approve.')}</p>
          <Pick kind="money" module="finance.approve" title="Money approvals" help="Receipts, payments, salaries and field claims." />
          <Pick kind="staff" module="staff.approve" title="Staff and certificate approvals" help="Sign-ups, duty applications, work entries, incentives and certificates." />
          <button class="btn btn-p">{t('Save approvers')}</button>
        </form>
      </Card>
      <Card title="Who must approve a money entry" icon="shield-check">
        <div class="space-y-3 p-4 text-sm">
          <p class="text-slate-600">{t('Every entry starts as a draft and counts in balances only after approval. With two-step approval a second person in the office must first cross-check the entry (Office check), then the MD / owner gives the final approval. The same person can never do both.')}</p>
          {ents.map((e, i) => (
            <form method="post" class="flex items-center gap-3 rounded-xl border border-slate-200 p-3">
              <input type="hidden" name="entity_id" value={e.id} />
              <span class="h-3 w-3 rounded-full" style={`background:${e.color}`}></span>
              <div class="flex-1"><div class="font-medium">{e.name}</div><div class="text-xs text-slate-500">{on[i] ? t('Entry → office check → MD approval') : t('Entry → approval by another person')}</div></div>
              <button name="on" value={on[i] ? '0' : '1'} class={`btn ${on[i] ? 'btn-g' : 'btn-p'}`}>{on[i] ? t('Switch off') : t('Switch on two-step')}</button>
            </form>
          ))}
          <p class="text-xs text-slate-500">{t('Contra (cash ↔ bank) and transfers between the businesses follow the same rule: both halves stay drafts until approved together.')}</p>
        </div>
      </Card>
    </div>
  ));
});
r.post('/finance/approvers', role('owner'), async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const data = { money: f.getAll('money').map(Number), staff: f.getAll('staff').map(Number) };
  await app.db.run(`INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`, APPROVERS_KEY, JSON.stringify(data), app.now());
  await app.audit('approvers', 'users', app.user!.id, app.access.approvers, data);
  return app.back({ ok: 'Approvers saved.' }, '/finance/controls');
});
r.post('/finance/controls', role('owner'), async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const e = Number(f.get('entity_id'));
  if (!app.access.entityIds().includes(e)) throw forbid();
  await Ledger.setTwoStep(app, e, f.get('on') === '1');
  return app.back({ ok: f.get('on') === '1' ? 'Two-step approval switched on.' : 'Two-step approval switched off.' }, '/finance/controls');
});

/* ============================ 3. bank / cash reconciliation ============================ */
r.get('/reconcile', need('finance'), async (c) => {
  const app = c.get('app');
  const ids = app.access.entityIds();
  const accs = await app.db.all<any>(`SELECT a.*, e.name AS entity_name, e.color FROM accounts a JOIN entities e ON e.id = a.entity_id WHERE a.active = 1 AND a.entity_id IN (${ids.map(() => '?').join(',') || 'NULL'}) ORDER BY a.entity_id, a.type, a.name`, ...ids);
  const bal = await Ledger.accountBalances(app, accs.map((a) => a.id));
  const last = new Map((await app.db.all<any>(`SELECT r1.* FROM account_reconciliations r1 WHERE r1.id = (SELECT MAX(id) FROM account_reconciliations r2 WHERE r2.account_id = r1.account_id)`)).map((x) => [x.account_id, x]));
  const drafts = new Map((await app.db.all<any>(`SELECT account_id, COUNT(*) n, SUM(CASE WHEN direction='in' THEN amount ELSE -amount END) v FROM transactions WHERE status = 'draft' GROUP BY account_id`)).map((x) => [x.account_id, x]));
  return page(app, 'Bank & cash reconciliation', (
    <Card title="Book balance against the actual bank statement / cash count" icon="scale" cls="overflow-x-auto">
      <p class="px-4 pt-3 text-xs text-slate-500">{t('Book balance = opening balance + approved entries. Count the cash or read the bank statement for the same date, enter the actual balance and save. A difference means an entry is missing, still a draft, or wrong.')}</p>
      <table class="tbl w-full"><thead><tr><th>{t('Account')}</th><th class="text-right">{t('Book balance now')}</th><th>{t('Drafts not counted')}</th><th>{t('Last reconciled')}</th><th>{t('Reconcile')}</th></tr></thead><tbody>
        {accs.length ? accs.map((a) => { const l = last.get(a.id), d = drafts.get(a.id); return <tr>
          <td><span class="mr-1 inline-block h-2 w-2 rounded-full" style={`background:${a.color}`}></span>{a.name}<div class="text-xs text-slate-500">{a.entity_name} · {label(a.type)}</div></td>
          <td class={`text-right font-semibold ${Number(bal.get(a.id) ?? 0) < 0 ? 'text-rose-600' : ''}`}>{inr(bal.get(a.id) ?? 0)}</td>
          <td class="text-sm">{d ? <a class="text-amber-700" href={`/m/transactions?account_id=${a.id}&status=draft`}>{d.n} · {inr(d.v)}</a> : '—'}</td>
          <td class="text-sm">{l ? <>{dmy(l.as_of)}: {inr(l.actual_balance)}<div class={Math.abs(l.difference) < 1 ? 'text-emerald-700' : 'font-medium text-rose-600'}>{Math.abs(l.difference) < 1 ? '✓ matches' : `difference ${inr(l.difference)}`}</div></> : <span class="text-amber-700">{t('never')}</span>}</td>
          <td><form method="post" action={`/reconcile/${a.id}`} class="flex flex-wrap gap-1">
            <input type="date" name="as_of" value={today()} max={today()} class="inp !w-36 !py-1 text-sm" />
            <input type="number" step="0.01" name="actual" required placeholder={t('Actual ₹')} class="inp !w-28 !py-1 text-sm" />
            <input name="evidence" placeholder={t('Statement / count ref.')} maxlength={120} class="inp !w-36 !py-1 text-sm" />
            <button class="btn btn-g !py-1 text-sm">{t('Save')}</button></form></td></tr>; }) : <Empty cols={5} />}
      </tbody></table>
    </Card>
  ));
});
r.post('/reconcile/:id{[0-9]+}', need('finance'), async (c) => {
  const app = c.get('app');
  const a = await app.db.find('accounts', Number(c.req.param('id')));
  if (!a || !app.access.entityIds().includes(a.entity_id)) throw notFound();
  const f = await form(c);
  const asOf = String(f.get('as_of') ?? today()), actual = Number(f.get('actual'));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asOf) || asOf > today()) throw new UserError('Choose a date up to today.');
  if (!Number.isFinite(actual)) throw new UserError('Enter the actual balance.');
  const book = await Ledger.accountBalance(app, a.id, asOf);
  const diff = round2(actual - book);
  await app.insert('account_reconciliations', { entity_id: a.entity_id, account_id: a.id, as_of: asOf, book_balance: book, actual_balance: actual, difference: diff, evidence: String(f.get('evidence') ?? '').slice(0, 120) || null, user_id: app.user!.id });
  if (Math.abs(diff) >= 1) await app.alert('reconcile', `${a.name}: actual ${inr(actual)} vs book ${inr(book)} on ${dmy(asOf)} — difference ${inr(diff)}`, { level: 'warning', entity_id: a.entity_id, url: '/reconcile', dedupe_key: `recon-${a.id}-${asOf}` });
  return app.back({ ok: Math.abs(diff) < 1 ? 'Balance matches the books.' : `Saved — difference of ${inr(diff)} against the books. Find the missing or draft entries.` }, '/reconcile');
});

/* ============================ 4. commission & GST ============================ */
r.get('/reports/commission', need('reports'), async (c) => {
  const app = c.get('app');
  const from = c.req.query('from') || monthStart(), to = c.req.query('to') || today();
  const s = app.access.scope('t');
  const rows = await app.db.all<any>(`SELECT t.id, t.duty_code, c.name AS client_name, st.name AS staff_name, e.gst_rate, e.code AS entity_code,
      (SELECT COALESCE(SUM(amount), 0) FROM invoices i WHERE i.assignment_id = t.id AND i.status != 'cancelled' AND i.period_end BETWEEN ? AND ?) AS billed,
      (SELECT COALESCE(SUM(x.amount), 0) FROM transactions x JOIN invoices i ON i.id = x.link_id WHERE x.link_type = 'invoice' AND i.assignment_id = t.id AND x.status = 'approved' AND x.date BETWEEN ? AND ?) AS collected,
      (SELECT COALESCE(SUM(net + advance_deduction), 0) FROM salaries sa WHERE sa.assignment_id = t.id AND sa.status != 'cancelled' AND sa.period_end BETWEEN ? AND ?) AS staff_payable,
      (SELECT COALESCE(SUM(net), 0) FROM salaries sa WHERE sa.assignment_id = t.id AND sa.status = 'paid' AND sa.period_end BETWEEN ? AND ?) AS staff_paid
    FROM assignments t JOIN clients c ON c.id = t.client_id JOIN staff_members st ON st.id = t.staff_member_id JOIN entities e ON e.id = t.entity_id
    WHERE ${s.sql} AND t.start_date <= ? AND (t.end_date IS NULL OR t.end_date >= ?) ORDER BY t.duty_code`, from, to, from, to, from, to, from, to, ...s.params, to, from);
  const list = rows.filter((x) => x.billed || x.collected || x.staff_payable);
  const sum = (k: string) => round2(list.reduce((a, x) => a + Number(x[k]), 0));
  const tot = { billed: sum('billed'), collected: sum('collected'), payable: sum('staff_payable'), paid: sum('staff_paid') };
  const comm = round2(tot.billed - tot.payable);
  const gst = (rate: number, base: number) => round2(base * rate / 100);
  const rate = Number(list[0]?.gst_rate ?? 0);
  return page(app, 'Commission & GST', (
    <div class="space-y-4">
      <form class="flex flex-wrap items-end gap-2"><label class="text-sm">{t('From')}<input type="date" name="from" value={from} class="inp" /></label><label class="text-sm">{t('To')}<input type="date" name="to" value={to} class="inp" /></label><button class="btn btn-g">{t('Show')}</button></form>
      <div class="grid gap-3 sm:grid-cols-4">
        <Stat label="Billed to clients" value={inr(tot.billed)} icon="file-text" tone="blue" />
        <Stat label="Collected from clients" value={inr(tot.collected)} icon="wallet" tone="green" />
        <Stat label="Staff payable (gross)" value={inr(tot.payable)} sub={`${inr(tot.paid)} paid`} icon="users" tone="amber" />
        <Stat label="Commission (billed − staff)" value={inr(comm)} icon="percent" tone="teal" />
      </div>
      <Card title="Client collections, staff payable and commission by duty" icon="percent" cls="overflow-x-auto">
        <table class="tbl w-full text-sm"><thead><tr><th>{t('Duty')}</th><th class="text-right">{t('Billed')}</th><th class="text-right">{t('Collected')}</th><th class="text-right">{t('Staff payable')}</th><th class="text-right">{t('Commission')}</th><th class="text-right">{t('GST on commission')}</th><th class="text-right">{t('GST on billing')}</th></tr></thead><tbody>
          {list.length ? list.map((x) => { const cm = round2(Number(x.billed) - Number(x.staff_payable)); return <tr>
            <td><a class="text-teal-700" href={`/m/duties/${x.id}`}>{x.duty_code}</a><div class="text-xs text-slate-500">{x.client_name} · {x.staff_name}</div></td>
            <td class="text-right">{inr(x.billed)}</td><td class="text-right">{inr(x.collected)}</td><td class="text-right">{inr(x.staff_payable)}</td>
            <td class="text-right font-semibold">{inr(cm)}</td><td class="text-right text-slate-500">{inr(gst(Number(x.gst_rate), cm))}</td><td class="text-right text-slate-500">{inr(gst(Number(x.gst_rate), Number(x.billed)))}</td></tr>; }) : <Empty cols={7} text="Nothing billed or payable in this period." />}
        </tbody></table>
      </Card>
      <p class="text-xs text-slate-500">{t('Billed and staff payable count cycles ending in the period; collected counts approved receipts in the period. Commission = billed − staff payable (before office costs). GST uses each business\'s GST rate (Organisation → Entities)')}: {rate}%. {t('Whether GST applies on the commission or the whole bill depends on how the service is registered — confirm with the accountant; both are shown.')} <a class="text-teal-700" href="/exports">{t('Tally / GST export')} →</a></p>
    </div>
  ));
});

/* ============================ 2. duty on hold → verified & active ============================ */
r.post('/duties/:id{[0-9]+}/activate', need('care'), async (c) => {
  const app = c.get('app');
  const d = await scoped(app, 'assignments', c.req.param('id'));
  if (d.status !== 'hold') throw new UserError('Only a duty on hold can be activated.');
  if (d.paused_from_id) {  // a duty on a break starts today with a fresh cycle
    return app.back({ ok: await Pause.setResumeDate(app, d, d.start_date > today() ? today() : d.start_date) }, `/m/duties/${d.id}`);
  }
  await Pause.activateDuty(app, d, `Verified and activated by ${app.user!.name}`);
  return app.back({ ok: 'Duty verified and active. Attendance is marked present from its start date.' }, `/m/duties/${d.id}`);
});

/* ============================ duty break (family takes care for a while) ============================ */
r.post('/duties/:id{[0-9]+}/pause', need('care'), async (c) => {
  const app = c.get('app');
  const d = await scoped(app, 'assignments', c.req.param('id'));
  const cl = await app.db.find('clients', d.client_id);
  const f = await form(c);
  const r = await Pause.pauseDuty(app, { ...d, client_name: cl?.name }, String(f.get('from') ?? ''), Number(f.get('days') ?? 0), String(f.get('reason') ?? '').trim() || null, !!f.get('staff_leave'));
  return app.back({ ok: `Break saved. ${d.duty_code} stops after ${dmy(r.last)}; ${r.code} starts again on ${dmy(r.resume)} with a new cycle. Nothing is billed or paid for the break.` }, `/m/duties/${r.id}`);
});
r.post('/duties/:id{[0-9]+}/resume-date', need('care'), async (c) => {
  const app = c.get('app');
  const d = await scoped(app, 'assignments', c.req.param('id'));
  const f = await form(c);
  return app.back({ ok: await Pause.setResumeDate(app, d, String(f.get('date') ?? '')) }, `/m/duties/${d.id}`);
});
r.post('/duties/:id{[0-9]+}/cancel-pause', need('care'), async (c) => {
  const app = c.get('app');
  const d = await scoped(app, 'assignments', c.req.param('id'));
  const oldId = await Pause.cancelPause(app, d);
  return app.back({ ok: 'Break cancelled. The duty carries on as before.' }, `/m/duties/${oldId}`);
});

/* ============================ 10. client & staff agreements ============================ */
function clientTerms(ent: any, d: any, cl: any, st: any) {
  const perCycle = d.billing_mode === 'fixed' && Number(d.plan_amount) > 0 ? `${inr(d.plan_amount)} per ${d.cycle_days}-day cycle` : `${inr(d.client_rate)} per day worked`;
  return [
    `${ent.legal_name ?? ent.name} ("the agency") will provide ${label(d.service_type ?? 'home care')} (${label(d.shift)}) for ${cl.patient_name || cl.name} at ${cl.location ?? cl.address ?? 'the client\'s home'}, from ${dmy(d.start_date)}, through ${st.name} (staff ID ${st.staff_code}) or a replacement chosen by the agency.`,
    `Charge: ${perCycle}. Billing runs in ${d.cycle_days}-day cycles${d.bill_start_date ? ` starting ${dmy(d.bill_start_date)}` : ''}; each bill is payable on day ${d.cycle_days + 1}, in advance where agreed. Payments are made only to the agency's bank account, UPI or office against a receipt — never to the staff member.`,
    'The staff member will follow the agreed care plan. The client provides food, a safe place to rest and respectful treatment; extra work outside the care plan is agreed with the office first.',
    'Leave and replacement: the agency arranges a replacement where possible; days without service are not charged on per-day billing.',
    'The client will not employ the staff member directly or through another agency during the service and for six months after it.',
    'Either side may end the service with 3 days\' notice to the office; charges are due up to the last day of service. Complaints go to the office, which will respond within 48 hours.',
    'The agency keeps the client\'s and patient\'s information confidential and uses it only to provide the service.',
  ];
}
function staffTerms(ent: any, d: any, cl: any, st: any) {
  return [
    `${st.name} (staff ID ${st.staff_code}) is placed by ${ent.legal_name ?? ent.name} for ${label(d.service_type ?? 'home care')} (${label(d.shift)}) at the home of ${cl.name}${cl.location ? `, ${cl.location}` : ''}, from ${dmy(d.start_date)}.`,
    `Pay: ${inr(d.staff_rate)} per day worked, calculated over ${d.cycle_days}-day cycles and paid on day ${d.cycle_days + 1}. Advances are recovered from salary. Half days count as half.`,
    'I will mark attendance and visit reports truthfully in the app, follow the care plan and the office\'s instructions, and keep the family\'s information private.',
    'I will not take money, gifts or loans from the family, and will not accept work from this client privately or through another agency during the placement and for six months after it.',
    'Leave needs 24 hours\' notice to the office except in an emergency; the office arranges the replacement.',
    'The agency may end the placement for misconduct, negligence or repeated complaints.',
  ];
}

r.post('/duties/:id{[0-9]+}/agreement', need('care'), async (c) => {
  const app = c.get('app');
  const d = await scoped(app, 'assignments', c.req.param('id'));
  const kind = (await form(c)).get('kind') === 'staff' ? 'staff' : 'client';
  const [ent, cl, st] = await Promise.all([app.db.find('entities', d.entity_id), app.db.find('clients', d.client_id), app.db.find('staff_members', d.staff_member_id)]);
  const body = (kind === 'client' ? clientTerms : staffTerms)(ent, d, cl, st).join('\n');
  const title = kind === 'client' ? `Service agreement — ${cl.name} (${d.duty_code})` : `Staff placement agreement — ${st.name} (${d.duty_code})`;
  // an unsigned one for the same duty and side is replaced
  await app.db.run(`UPDATE agreements SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP WHERE assignment_id = ? AND kind = ? AND status = 'sent'`, d.id, kind);
  const token = randomToken(18);
  const id = await app.insert('agreements', { entity_id: d.entity_id, branch_id: d.branch_id, kind, client_id: cl.id, staff_member_id: st.id, assignment_id: d.id, token, title, body, status: 'sent', sent_by: app.user!.id });
  const to = kind === 'client' ? cl : st;
  // queued in Messages as well, so it is sent even if nobody shares it from this page
  await queueMessage(app, { entity_id: d.entity_id, branch_id: d.branch_id, kind: 'agreement', to_name: to.name, to_phone: to.phone, to_email: to.email ?? null, ref_type: 'agreement', ref_id: id, dedupe_key: `agr-${id}`,
    body: `${ent.name}: please read and accept your ${kind === 'client' ? 'service' : 'placement'} agreement (${d.duty_code}):`, link: `/a/${token}` });
  return app.back({ ok: 'Agreement ready — send the link below.' }, `/agreements/${id}`);
});

async function agreementView(app: any, a: any) {
  const [ent, cl, st] = await Promise.all([app.db.find('entities', a.entity_id), a.client_id ? app.db.find('clients', a.client_id) : null, a.staff_member_id ? app.db.find('staff_members', a.staff_member_id) : null]);
  return { ent, cl, st };
}
function AgreementDoc({ a, ent, signForm }: { a: any; ent: any; signForm?: any }) {
  const B = brandOf(ent);
  return (
    <div class="card overflow-hidden">
      <div class="flex items-center gap-3 p-4 text-white" style={`background:${B.navy}`}><img src={B.logo} alt={ent.name} class={`h-12 ${B.onWhite ? 'rounded-lg bg-white px-2 py-1' : ''}`} /><div class="text-xs opacity-90">{ent.address}<br />{ent.phone}</div></div>
      <div class="p-5">
        <h1 class="text-lg font-bold">{a.title}</h1>
        <ol class="mt-3 list-decimal space-y-2 pl-5 text-sm leading-relaxed">{String(a.body).split('\n').map((x) => <li>{x}</li>)}</ol>
        {a.status === 'accepted' ? (
          <div class="mt-5 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-900">
            <b>✓ Accepted online</b> by <b>{a.signed_name}</b> on {dmy(a.signed_at, true)} (IP {a.signed_ip ?? '—'}). Ref. AGR-{a.id}
          </div>) : a.status === 'cancelled' ? <div class="mt-5 rounded-xl bg-slate-100 p-3 text-sm">This agreement was replaced by a newer one.</div> : signForm}
      </div>
    </div>
  );
}

r.get('/agreements', need('care'), async (c) => {
  const app = c.get('app');
  const s = app.access.scope('t');
  const rows = await app.db.all<any>(`SELECT t.*, c.name AS client_name, st.name AS staff_name, a.duty_code FROM agreements t LEFT JOIN clients c ON c.id = t.client_id LEFT JOIN staff_members st ON st.id = t.staff_member_id LEFT JOIN assignments a ON a.id = t.assignment_id WHERE ${s.sql} ORDER BY t.id DESC LIMIT 300`, ...s.params);
  return page(app, 'Agreements', (
    <Card title="Client and staff agreements" icon="file-signature" cls="overflow-x-auto">
      <p class="px-4 pt-3 text-xs text-slate-500">{t('Send from a duty page: Send client agreement / Send staff agreement. The person opens the link, reads and accepts by typing their name; the accepted copy is kept here and can be printed or saved as PDF.')}</p>
      <table class="tbl w-full"><thead><tr><th>{t('Agreement')}</th><th>{t('Duty')}</th><th>{t('Sent')}</th><th>{t('Status')}</th></tr></thead><tbody>
        {rows.length ? rows.map((x) => <tr><td><a class="text-teal-700" href={`/agreements/${x.id}`}>{x.title}</a></td><td>{x.duty_code ?? '—'}</td><td>{dmy(x.created_at)}</td>
          <td><Badge v={x.status} tone={x.status === 'accepted' ? 'green' : x.status === 'sent' ? 'amber' : 'slate'} />{x.signed_at ? <div class="text-xs text-slate-500">{dmy(x.signed_at)}</div> : null}</td></tr>) : <Empty cols={4} text="No agreements sent yet." />}
      </tbody></table>
    </Card>
  ));
});

r.get('/agreements/:id{[0-9]+}', need('care'), async (c) => {
  const app = c.get('app');
  const a = await scoped(app, 'agreements', c.req.param('id'));
  const { ent, cl, st } = await agreementView(app, a);
  const to = a.kind === 'client' ? cl : st;
  const link = `${origin(c)}/a/${a.token}`;
  return page(app, a.title, (
    <div class="mx-auto max-w-3xl space-y-4">
      {a.status === 'sent' ? <ShareBox url={link} wa={waNumber(to?.phone)} email={to?.email} title={a.title} text={`${ent.name}: please read and accept your ${a.kind === 'client' ? 'service' : 'placement'} agreement here:`} /> : null}
      <AgreementDoc a={a} ent={ent} />
      <div class="flex gap-2"><a href={`/agreements/${a.id}/print`} target="_blank" class="btn btn-g"><i data-lucide="printer"></i>{t('Print / Save PDF')}</a>{a.assignment_id ? <a href={`/m/duties/${a.assignment_id}`} class="btn btn-g">{t('Duty')}</a> : null}</div>
    </div>
  ));
});

r.get('/agreements/:id{[0-9]+}/print', need('care'), async (c) => {
  const app = c.get('app');
  const a = await scoped(app, 'agreements', c.req.param('id'));
  const { ent } = await agreementView(app, a);
  return c.html(<BarePage title={a.title} appName={ent.name} lang={app.lang}><div class="mx-auto max-w-3xl p-4"><AgreementDoc a={a} ent={ent} /><script>{'setTimeout(()=>print(),400)'}</script></div></BarePage>);
});

async function publicAgreement(app: any, tk: string) {
  if (!tokenOk(tk)) throw notFound();
  const a = await app.db.first('SELECT * FROM agreements WHERE token = ?', tk);
  if (!a) throw notFound();
  return a;
}
const SignForm = ({ err }: { err?: string }) => (
  <form method="post" class="mt-5 space-y-3 rounded-xl border border-slate-200 p-4">
    {err ? <div class="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{err}</div> : null}
    <label class="flex items-start gap-2 text-sm"><input type="checkbox" name="agree" value="1" required class="mt-1 h-4 w-4" />I have read this agreement and I accept it. · ഈ കരാർ വായിച്ചു, സമ്മതിക്കുന്നു.</label>
    <input name="name" required maxlength={100} class="inp" placeholder="Type your full name as signature · പേര് ടൈപ്പ് ചെയ്യുക" />
    <button class="btn btn-p w-full !py-3">Accept agreement</button>
  </form>
);
r.get('/a/:token', async (c) => {
  const app = c.get('app');
  const a = await publicAgreement(app, c.req.param('token'));
  const ent = await app.db.find('entities', a.entity_id);
  noIndex(c);
  return c.html(<BarePage title={a.title} appName={ent.name} lang={app.lang}><div class="mx-auto max-w-2xl p-4"><AgreementDoc a={a} ent={ent} signForm={<SignForm />} />
    {a.status === 'accepted' ? <p class="mt-3 text-center"><button onclick="print()" class="btn btn-g">Print / Save PDF</button></p> : null}</div></BarePage>);
});
r.post('/a/:token', async (c) => {
  const app = c.get('app');
  const a = await publicAgreement(app, c.req.param('token'));
  const ent = await app.db.find('entities', a.entity_id);
  noIndex(c);
  const f = await form(c);
  const name = String(f.get('name') ?? '').replace(/\s+/g, ' ').trim().slice(0, 100);
  const again = (err: string) => c.html(<BarePage title={a.title} appName={ent.name} lang={app.lang}><div class="mx-auto max-w-2xl p-4"><AgreementDoc a={a} ent={ent} signForm={<SignForm err={err} />} /></div></BarePage>, 422);
  if (a.status !== 'sent') return c.redirect(`/a/${a.token}`);
  if (!f.get('agree') || name.length < 3) return again('Tick the box and type your full name.');
  await app.db.run(`UPDATE agreements SET status = 'accepted', signed_name = ?, signed_at = ?, signed_ip = ?, signed_ua = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'sent'`,
    name, app.now(), c.req.header('cf-connecting-ip') ?? null, (c.req.header('user-agent') ?? '').slice(0, 200), a.id);
  await app.audit('agreement_accepted', 'agreements', a.id, null, { name }, a.entity_id);
  await app.alert('agreement', `Agreement accepted: ${a.title}`, { entity_id: a.entity_id, branch_id: a.branch_id, url: `/agreements/${a.id}`, dedupe_key: `agr-${a.id}` });
  return c.redirect(`/a/${a.token}`);
});

/* ============================ 11. staff biodata ============================ */
async function biodata(app: any, st: any) {
  const [docs, rev, asm] = await Promise.all([
    app.db.all(`SELECT doc_type, status, expires_on FROM staff_documents WHERE staff_member_id = ? AND status = 'valid' ORDER BY doc_type`, st.id).catch(() => []),
    app.db.first(`SELECT COUNT(*) n, ROUND(AVG(client_score) / 16.0, 1) avg FROM client_reviews WHERE staff_member_id = ? AND client_score IS NOT NULL`, st.id),
    app.db.first(`SELECT overall, assessed_on FROM staff_assessments WHERE staff_member_id = ? ORDER BY assessed_on DESC LIMIT 1`, st.id),
  ]);
  return { docs, rev, asm, photo: await app.fileUrl(st.photo_key), ent: await app.db.find('entities', st.entity_id) };
}
function BioDoc({ st, b }: { st: any; b: Awaited<ReturnType<typeof biodata>> }) {
  const B = brandOf(b.ent);
  const scr = JSON.parse(st.screening_json || '{}');
  const rows: [string, any][] = [
    ['Staff ID', st.staff_code], ['Age', age(st.dob) ? `${age(st.dob)} years` : null], ['Gender', st.gender ? label(st.gender) : null],
    ['Designation', st.designation], ['Qualification', st.qualification || scr.qualification || null], ['Experience', st.experience_years ? `${st.experience_years} years` : scr.experience || null],
    ['Skills', st.skills], ['Languages', st.languages], ['Home area', [st.home_area, st.district].filter(Boolean).join(', ') || null],
    ['ID proof', st.id_proof_type ? `${label(st.id_proof_type)} verified (••••${st.id_proof_last4 ?? ''})` : null],
  ];
  return (
    <div class="card overflow-hidden">
      <div class="flex items-center justify-between gap-3 p-4 text-white" style={`background:${B.navy}`}><img src={B.logo} alt={b.ent.name} class={`h-11 ${B.onWhite ? 'rounded-lg bg-white px-2 py-1' : ''}`} /><div class="text-right text-xs opacity-90">Staff biodata<br />{b.ent.phone}</div></div>
      <div class="p-5">
        <div class="flex items-center gap-4">
          {b.photo ? <img src={b.photo} alt="" class="h-28 w-24 rounded-xl object-cover" /> : <div class="grid h-28 w-24 place-items-center rounded-xl bg-slate-100 text-3xl text-slate-400">👤</div>}
          <div><h1 class="text-xl font-bold">{st.name}</h1><div class="text-sm text-slate-600">{st.designation}</div>
            {b.rev?.n ? <div class="mt-1 text-amber-500">{'★'.repeat(Math.round(b.rev.avg))}<span class="text-slate-300">{'★'.repeat(5 - Math.round(b.rev.avg))}</span> <span class="text-xs text-slate-600">{b.rev.avg} · {b.rev.n} client reviews</span></div> : null}
            <div class="mt-1 text-xs text-emerald-700">{st.verification === 'verified' ? '✓ Profile verified by the agency' : ''}</div></div>
        </div>
        <table class="mt-4 w-full text-sm">{rows.filter(([, v]) => v).map(([k, v]) => <tr class="border-b border-slate-100"><td class="w-36 py-1.5 text-slate-500">{k}</td><td class="py-1.5">{v}</td></tr>)}</table>
        {b.docs.length ? <div class="mt-3 text-sm"><div class="font-medium">Documents checked</div><div class="mt-1 flex flex-wrap gap-1">{b.docs.map((d: any) => <span class="rounded-full bg-emerald-50 px-2 py-0.5 text-xs text-emerald-800">✓ {STAFF_DOC_TYPES[d.doc_type]?.[0] ?? label(d.doc_type)}</span>)}</div></div> : null}
        {b.asm ? <div class="mt-2 text-xs text-slate-500">Last skills assessment: {dmy(b.asm.assessed_on)} · {b.asm.overall}/5</div> : null}
        <p class="mt-4 text-[11px] text-slate-400">Shared by {b.ent.name} for the client's information. Contact details and document numbers are kept by the agency.</p>
      </div>
    </div>
  );
}
r.get('/staff/:id{[0-9]+}/biodata', need('care'), async (c) => {
  const app = c.get('app');
  const st = await scoped(app, 'staff_members', c.req.param('id'));
  if (!st.bio_token) { st.bio_token = randomToken(18); await app.db.run('UPDATE staff_members SET bio_token = ? WHERE id = ?', st.bio_token, st.id); }
  const b = await biodata(app, st);
  const link = `${origin(c)}/bio/${st.bio_token}`;
  const duty = await app.db.first<any>(`SELECT c.phone, c.email, c.name FROM assignments a JOIN clients c ON c.id = a.client_id WHERE a.staff_member_id = ? AND a.status IN ('active','hold') ORDER BY a.start_date DESC LIMIT 1`, st.id);
  return page(app, `Biodata · ${st.name}`, (
    <div class="mx-auto max-w-2xl space-y-4">
      <ShareBox url={link} wa={waNumber(duty?.phone)} email={duty?.email} title={`${b.ent.name} — biodata of ${st.name}`} text={`${b.ent.name}: biodata of ${st.name}, your ${st.designation}:`} />
      <BioDoc st={st} b={b} />
      <div class="flex gap-2"><a class="btn btn-g" target="_blank" href={`/bio/${st.bio_token}?print=1`}><i data-lucide="printer"></i>{t('Print / Save PDF')}</a><PostButton action={`/staff/${st.id}/biodata/new-link`} text={t('Stop old link, make a new one')} confirm="The link already sent stops working. Continue?" /></div>
    </div>
  ));
});
r.post('/staff/:id{[0-9]+}/biodata/new-link', need('care'), async (c) => {
  const app = c.get('app');
  const st = await scoped(app, 'staff_members', c.req.param('id'));
  await app.db.run('UPDATE staff_members SET bio_token = ? WHERE id = ?', randomToken(18), st.id);
  return app.back({ ok: 'New biodata link made; the old one no longer opens.' }, `/staff/${st.id}/biodata`);
});
r.get('/bio/:token', async (c) => {
  const app = c.get('app');
  const tk = c.req.param('token');
  if (!tokenOk(tk)) throw notFound();
  const st = await app.db.first<any>('SELECT * FROM staff_members WHERE bio_token = ?', tk);
  if (!st || st.status === 'inactive') throw notFound();
  const b = await biodata(app, st);
  noIndex(c);
  return c.html(<BarePage title={`Biodata · ${st.name}`} appName={b.ent.name} lang={app.lang}><div class="mx-auto max-w-2xl p-4"><BioDoc st={st} b={b} />{c.req.query('print') ? <script>{'setTimeout(()=>print(),500)'}</script> : null}</div></BarePage>);
});

/* ============================ 20. management dashboard ============================ */
r.get('/management', role('owner', 'entity_admin'), async (c) => {
  const app = c.get('app');
  const m0 = c.req.query('month') && /^\d{4}-\d{2}$/.test(c.req.query('month')!) ? `${c.req.query('month')}-01` : monthStart();
  const m1 = monthEnd(m0);
  const ids = app.access.entityIds();
  const IN = ids.map(() => '?').join(',') || 'NULL';
  const [ents, money, pend, staff, rec, cats] = await Promise.all([
    app.db.all<any>(`SELECT id, name, color FROM entities WHERE id IN (${IN}) ORDER BY id`, ...ids),
    app.db.all<any>(`SELECT entity_id, SUM(CASE WHEN direction='in' AND category='client_receipt' THEN amount ELSE 0 END) AS collected,
        SUM(CASE WHEN direction='in' AND category NOT IN ('contra_in','inter_entity_in','loan_received') THEN amount ELSE 0 END) AS income,
        SUM(CASE WHEN direction='out' AND category IN ('staff_salary') THEN amount ELSE 0 END) AS salaries,
        SUM(CASE WHEN direction='out' AND category NOT IN ('staff_salary','staff_advance','contra_out','inter_entity_out','loan_repayment') THEN amount ELSE 0 END) AS expenses
      FROM transactions WHERE status = 'approved' AND date BETWEEN ? AND ? AND entity_id IN (${IN}) GROUP BY entity_id`, m0, m1, ...ids),
    app.db.all<any>(`SELECT entity_id, SUM(amount - paid_amount) AS client_due,
        (SELECT COALESCE(SUM(net),0) FROM salaries s WHERE s.entity_id = i.entity_id AND s.status IN ('draft','approved')) AS salary_due,
        (SELECT COUNT(*) FROM transactions x WHERE x.entity_id = i.entity_id AND x.status = 'draft') AS drafts
      FROM invoices i WHERE status IN ('issued','partly_paid') AND entity_id IN (${IN}) GROUP BY entity_id`, ...ids),
    app.db.all<any>(`SELECT entity_id, SUM(status='available' AND approval='approved') AS available, SUM(status='on_duty') AS on_duty, SUM(status='leave') AS on_leave,
        (SELECT COUNT(*) FROM assignments a WHERE a.entity_id = s.entity_id AND a.status = 'active') AS duties, (SELECT COUNT(*) FROM assignments a WHERE a.entity_id = s.entity_id AND a.status = 'hold') AS held
      FROM staff_members s WHERE entity_id IN (${IN}) GROUP BY entity_id`, ...ids),
    app.db.all<any>(`SELECT COALESCE(source,'office') AS source, COUNT(*) AS applied, SUM(approval='approved') AS approved, SUM(recruit_stage='rejected') AS rejected, SUM(recruit_stage='training') AS training
      FROM staff_members WHERE COALESCE(signup_at, created_at) BETWEEN ? AND ? AND entity_id IN (${IN}) AND (recruit_stage IS NOT NULL OR signup_at IS NOT NULL) GROUP BY COALESCE(source,'office') ORDER BY applied DESC`, m0, m1 + ' 23:59:59', ...ids),
    app.db.all<any>(`SELECT category, SUM(amount) v FROM transactions WHERE status='approved' AND direction='out' AND date BETWEEN ? AND ? AND entity_id IN (${IN}) AND category NOT IN ('staff_salary','staff_advance','contra_out','inter_entity_out','loan_repayment') GROUP BY category ORDER BY v DESC LIMIT 8`, m0, m1, ...ids),
  ]);
  const by = (rows: any[], e: number) => rows.find((x) => x.entity_id === e) ?? {};
  const T = (rows: any[], k: string) => rows.reduce((a, x) => a + Number(x[k] ?? 0), 0);
  const comm = T(money, 'collected') - T(money, 'salaries');
  const recTot = { applied: T(rec, 'applied'), approved: T(rec, 'approved') };
  return page(app, 'Management dashboard', (
    <div class="space-y-4">
      <form class="flex items-end gap-2"><label class="text-sm">{t('Month')}<input type="month" name="month" value={m0.slice(0, 7)} class="inp" /></label><button class="btn btn-g">{t('Show')}</button></form>
      <div class="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <Stat label="Revenue (income received)" value={inr(T(money, 'income'))} icon="trending-up" tone="green" />
        <Stat label="Client collections" value={inr(T(money, 'collected'))} icon="wallet" tone="teal" />
        <Stat label="Commission (collections − salaries)" value={inr(comm)} icon="percent" tone="blue" href="/reports/commission" />
        <Stat label="Office expenses" value={inr(T(money, 'expenses'))} icon="receipt" tone="amber" />
        <Stat label="Client payments pending" value={inr(T(pend, 'client_due'))} icon="hourglass" tone="red" href="/m/invoices?outstanding=1" />
        <Stat label="Salaries pending" value={inr(T(pend, 'salary_due'))} icon="users" tone="amber" href="/m/salaries?status=approved" />
      </div>
      <Card title="By business" icon="building-2" cls="overflow-x-auto">
        <table class="tbl w-full text-sm"><thead><tr><th>{t('Business')}</th><th class="text-right">{t('Collections')}</th><th class="text-right">{t('Salaries paid')}</th><th class="text-right">{t('Expenses')}</th><th class="text-right">{t('Client due')}</th><th class="text-right">{t('Drafts')}</th><th>{t('Staff')}</th><th>{t('Duties')}</th></tr></thead><tbody>
          {ents.map((e) => { const m = by(money, e.id), p = by(pend, e.id), s = by(staff, e.id); return <tr>
            <td><span class="mr-1 inline-block h-2 w-2 rounded-full" style={`background:${e.color}`}></span>{e.name}</td>
            <td class="text-right">{inr(m.collected ?? 0)}</td><td class="text-right">{inr(m.salaries ?? 0)}</td><td class="text-right">{inr(m.expenses ?? 0)}</td>
            <td class="text-right">{inr(p.client_due ?? 0)}</td><td class="text-right">{p.drafts ?? 0}</td>
            <td class="text-xs">{s.available ?? 0} {t('available')} · {s.on_duty ?? 0} {t('on duty')} · {s.on_leave ?? 0} {t('leave')}</td>
            <td class="text-xs">{s.duties ?? 0} {t('active')}{s.held ? <span class="text-amber-700"> · {s.held} {t('on hold')}</span> : null}</td></tr>; })}
        </tbody></table>
      </Card>
      <div class="grid gap-4 lg:grid-cols-2">
        <Card title={`Recruitment — ${recTot.applied} applied, ${recTot.approved} approved`} icon="user-plus" cls="overflow-x-auto">
          <table class="tbl w-full text-sm"><thead><tr><th>{t('Source')}</th><th class="text-right">{t('Applied')}</th><th class="text-right">{t('Approved')}</th><th class="text-right">{t('Training')}</th><th class="text-right">{t('Rejected')}</th><th class="text-right">{t('Conversion')}</th></tr></thead><tbody>
            {rec.length ? rec.map((x) => <tr><td>{label(x.source)}</td><td class="text-right">{x.applied}</td><td class="text-right">{x.approved}</td><td class="text-right">{x.training}</td><td class="text-right">{x.rejected}</td><td class="text-right">{x.applied ? Math.round((x.approved / x.applied) * 100) : 0}%</td></tr>) : <Empty cols={6} text="No applications this month." />}
          </tbody></table>
        </Card>
        <Card title="Where the office money went" icon="receipt" cls="overflow-x-auto">
          <table class="tbl w-full text-sm"><tbody>{cats.length ? cats.map((x) => <tr><td>{label(x.category)}</td><td class="text-right">{inr(x.v)}</td></tr>) : <Empty cols={2} />}</tbody></table>
        </Card>
      </div>
    </div>
  ));
});

void addDays; void phone10; void bumpLedger;
export default r;
