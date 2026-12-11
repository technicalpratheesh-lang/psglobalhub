// Finance: approvals, contra & inter-entity transfers, daily closing, payroll runs, salaries.
import { router, need, form, num, str, notFound } from './_shared';
import { page } from '../lib/render';
import { UserError } from '../lib/app';
import { REGISTRY } from '../crud/registry';
import { findScoped } from '../crud/engine';
import { ALL_CATEGORIES, FIELD_ALLOWANCE } from '../lib/config';
import { addDays, diffDays, dmy, inr, label, minDate, today } from '../lib/util';
import { PrintLayout } from '../views/layout';
import { Empty } from '../views/ui';
import * as Ledger from '../services/ledger';
import * as Payroll from '../services/payroll';
import { Opt } from '../crud/options';

const r = router();
const get = async (c: any, slug: string, id: string) => {
  const row = await findScoped(c.get('app'), REGISTRY[slug], id);
  if (!row) throw notFound();
  return row;
};

r.get('/finance/approvals', need('finance'), async (c) => {
  const app = c.get('app');
  const s = app.access.scope('t', { headOffice: true });
  const rows = await app.db.all(
    `SELECT t.*, a.name AS account_name, u.name AS creator_name, e.code AS entity_code, b.name AS branch_name FROM transactions t JOIN accounts a ON a.id = t.account_id
     JOIN entities e ON e.id = t.entity_id LEFT JOIN branches b ON b.id = t.branch_id LEFT JOIN users u ON u.id = t.created_by
     WHERE t.status = 'draft' AND ${s.sql} ORDER BY t.date, t.id LIMIT 200`, ...s.params,
  );
  const fs = app.access.scope('t');
  const claims = await app.db.all(`SELECT t.*, u.name AS user_name, c.name AS client_name FROM field_visits t JOIN users u ON u.id = t.user_id LEFT JOIN clients c ON c.id = t.client_id WHERE t.status = 'submitted' AND ${fs.sql} ORDER BY t.started_at DESC LIMIT 50`, ...fs.params);
  const sal = await app.db.all(`SELECT t.* FROM salaries t WHERE t.status = 'draft' AND ${s.sql} ORDER BY t.due_on LIMIT 50`, ...s.params);
  const urls = new Map<number, string | null>();
  for (const t of rows) urls.set(t.id, await app.fileUrl(t.attachment_key));
  const canApprove = app.can('finance.approve');
  return page(app, 'Approvals', (
    <>
      <h1 class="mb-1 text-xl font-semibold">Approvals</h1>
      <p class="mb-5 text-sm text-slate-500">Maker–checker: an entry counts in balances and reports only after someone other than its maker approves it (the owner may approve anything).</p>
      <form method="post" action="/transactions/approve-many" class="card overflow-x-auto" onsubmit="return confirm('Approve all ticked entries?')">
        <div class="flex items-center p-4"><h2 class="font-semibold">Draft receipts &amp; payments ({rows.length})</h2>
          {canApprove ? <button class="btn btn-p ml-auto"><i data-lucide="check-check"></i>Approve ticked</button> : null}</div>
        <table class="tbl w-full">
          <thead><tr><th><input type="checkbox" onchange="document.querySelectorAll('.tick').forEach(x=>x.checked=this.checked)" /></th><th>Date</th><th>Voucher</th><th>Entity · branch</th><th>Category / party</th><th>Account</th><th class="text-right">Amount</th><th>Made by</th><th></th></tr></thead>
          <tbody>
            {rows.length ? rows.map((t) => (
              <tr>
                <td>{canApprove && (t.created_by !== app.user!.id || app.access.isOwner) ? <input type="checkbox" class="tick" name="ids" value={t.id} /> : null}</td>
                <td>{dmy(t.date)}</td><td><a class="text-teal-700" href={`/m/transactions/${t.id}`}>{t.voucher_no}</a></td>
                <td>{t.entity_code}{t.branch_name ? ` · ${t.branch_name}` : ''}</td>
                <td>{ALL_CATEGORIES[t.category] ?? label(t.category)}<div class="text-xs text-slate-500">{t.party_name} {t.reference ? `· ${t.reference}` : ''}</div></td>
                <td>{t.account_name}</td>
                <td class={`text-right font-medium ${t.direction === 'in' ? 'text-emerald-700' : 'text-rose-700'}`}>{t.direction === 'in' ? '+' : '−'}{inr(t.amount)}</td>
                <td>{t.creator_name}</td>
                <td>{urls.get(t.id) ? <a target="_blank" href={urls.get(t.id)!} class="text-xs underline">proof</a> : null}</td>
              </tr>
            )) : <Empty cols={9} text="Nothing waiting. 🎉" />}
          </tbody>
        </table>
      </form>
      <div class="mt-6 grid gap-4 xl:grid-cols-2">
        <div class="card overflow-x-auto"><div class="p-4"><h2 class="font-semibold">Field claims to approve</h2></div>
          <table class="tbl w-full"><tbody>
            {claims.length ? claims.map((v) => <tr><td>{dmy(v.started_at)}</td><td>{v.user_name}</td><td>{label(v.work_type)}<div class="text-xs text-slate-500">{v.client_name ?? v.institution}</div></td><td>{inr(v.claim_amount)}</td><td class="whitespace-nowrap"><a class="text-teal-700" href={`/m/field-visits/${v.id}`}>Review →</a></td></tr>) : <Empty text="No claims waiting." />}
          </tbody></table></div>
        <div class="card overflow-x-auto"><div class="p-4"><h2 class="font-semibold">Draft salaries</h2></div>
          <table class="tbl w-full"><tbody>
            {sal.length ? sal.map((s2) => <tr><td><a class="text-teal-700" href={`/m/salaries/${s2.id}`}>{s2.payee_name}</a></td><td>{dmy(s2.period_start)} – {dmy(s2.period_end)}</td><td>{inr(s2.net)}</td><td>due {dmy(s2.due_on)}</td></tr>) : <Empty text="No draft salaries." />}
          </tbody></table></div>
      </div>
    </>
  ));
});

r.post('/transactions/:id/approve', need('finance.approve'), async (c) => {
  const app = c.get('app');
  const t = await get(c, 'transactions', c.req.param('id'));
  await Ledger.approve(app, t.id);
  return app.back({ ok: `${t.voucher_no} approved.` });
});

r.post('/transactions/approve-many', need('finance.approve'), async (c) => {
  const app = c.get('app');
  const ids = (await form(c)).getAll('ids').map(Number);
  let done = 0;
  const skipped: string[] = [];
  for (const id of ids) {
    const t = await findScoped(app, REGISTRY.transactions, id);
    if (!t || t.status !== 'draft') continue;
    try {
      await Ledger.approve(app, t.id);
      done++;
    } catch (e) {
      if (e instanceof UserError) skipped.push(t.voucher_no); else throw e;
    }
  }
  return app.back({ ok: `${done} entr${done === 1 ? 'y' : 'ies'} approved.${skipped.length ? ' Skipped: ' + skipped.join(', ') : ''}` });
});

r.post('/transactions/:id/reject', need('finance.approve'), async (c) => {
  const app = c.get('app');
  const t = await get(c, 'transactions', c.req.param('id'));
  const reason = str((await form(c)).get('reason')) ?? `Rejected by ${app.user!.name}`;
  const st = await Ledger.reject(app, t.id, reason);
  return app.back({ ok: `${t.voucher_no} ${st === 'void' ? 'voided' : 'rejected'}.` });
});

r.get('/finance/transfer', need('finance'), async (c) => {
  const app = c.get('app');
  const s = app.access.scope('t', { hasBranch: false });
  const accounts = await app.db.all(`SELECT t.*, e.code AS entity_code FROM accounts t JOIN entities e ON e.id = t.entity_id WHERE t.active = 1 AND ${s.sql} ORDER BY t.entity_id, t.name`, ...s.params);
  const bal = new Map<number, number>();
  for (const a of accounts) bal.set(a.id, await Ledger.accountBalance(app, a.id));
  return page(app, 'Contra / inter-entity transfer', (
    <>
      <h1 class="mb-1 text-xl font-semibold">Contra &amp; inter-entity transfer</h1>
      <p class="mb-5 max-w-2xl text-sm text-slate-500">Same entity (e.g. cash deposited to bank) is a <b>contra</b>. Between Tata, DearCare Services and DearCare Academy it is an <b>inter-entity transfer</b>: each entity's books get their own entry, balances are never merged, and neither entry counts as profit or loss.</p>
      <form method="post" action="/finance/transfer" class="card grid max-w-2xl gap-4 p-5 sm:grid-cols-2">
        <div><label class="mb-1 block text-sm font-medium">From account</label><select name="from_account_id" class="inp" required>{accounts.map((a) => <option value={a.id}>{a.entity_code} · {a.name} ({inr(bal.get(a.id))})</option>)}</select></div>
        <div><label class="mb-1 block text-sm font-medium">To account</label><select name="to_account_id" class="inp" required>{accounts.map((a) => <option value={a.id}>{a.entity_code} · {a.name}</option>)}</select></div>
        <div><label class="mb-1 block text-sm font-medium">Amount (₹)</label><input type="number" step="0.01" min="1" name="amount" class="inp" required /></div>
        <div><label class="mb-1 block text-sm font-medium">Date</label><input type="date" name="date" value={today()} class="inp" required /></div>
        <div><label class="mb-1 block text-sm font-medium">Reference / UTR</label><input name="reference" class="inp" /></div>
        <div><label class="mb-1 block text-sm font-medium">Purpose</label><input name="note" class="inp" placeholder="e.g. Academy rent shared by Tata" /></div>
        <div class="sm:col-span-2"><button class="btn btn-p">Record transfer</button></div>
      </form>
    </>
  ));
});

r.post('/finance/transfer', need('finance'), async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const amount = num(f.get('amount')) ?? 0;
  const date = String(f.get('date') ?? today());
  if (amount <= 0) throw new UserError('Enter an amount.');
  if (date > today()) throw new UserError('Date cannot be in the future.');
  const out = await Ledger.transfer(app, Number(f.get('from_account_id')), Number(f.get('to_account_id')), amount, date, str(f.get('note')), str(f.get('reference')));
  return app.back({ ok: 'Transfer recorded as a linked pair of drafts. Approving one approves both.' }, `/m/transactions/${out}`);
});

r.post('/accounts/:id/close-day', need('finance.approve'), async (c) => {
  const app = c.get('app');
  const acc = await get(c, 'accounts', c.req.param('id'));
  const f = await form(c);
  const date = String(f.get('date') ?? today());
  const actual = num(f.get('actual_balance'));
  if (actual === null || date > today()) throw new UserError('Enter the actual balance for a past or current date.');
  const ledger = await Ledger.accountBalance(app, acc.id, date);
  const diff = Math.round((actual - ledger) * 100) / 100;
  const key = await app.upload('closings', f.get('evidence'));
  const row = { ledger_balance: ledger, actual_balance: actual, difference: diff, notes: str(f.get('notes')), closed_by: app.user!.id, ...(key ? { evidence_key: key } : {}) };
  const ex = await app.db.first('SELECT * FROM daily_closings WHERE account_id = ? AND date = ?', acc.id, date);
  if (ex) await app.patch('daily_closings', ex.id, row, ex); else await app.insert('daily_closings', { account_id: acc.id, date, ...row });
  if (Math.abs(diff) >= 1) {
    await app.alert('closing_difference', `${acc.name}: closing differs by ${inr(diff)} on ${dmy(date)}`, { level: 'critical', entity_id: acc.entity_id, url: `/m/accounts/${acc.id}`, dedupe_key: `close-${acc.id}-${date}-${diff}` });
    return app.back({ warn: `Closing saved with a difference of ${inr(diff)}. The owner has been alerted.` });
  }
  return app.back({ ok: 'Day closed — matches the ledger.' });
});

/* ---------- Payroll ---------- */
r.get('/payroll', need('payroll'), async (c) => {
  const app = c.get('app');
  const t = today();
  const s = app.access.scope('a');
  const duties = await app.db.all(
    `SELECT a.*, st.name AS staff_name, c.name AS client_name, b.name AS branch_name FROM assignments a JOIN staff_members st ON st.id = a.staff_member_id JOIN clients c ON c.id = a.client_id LEFT JOIN branches b ON b.id = a.branch_id
     WHERE a.status IN ('active','completed') AND (a.end_date IS NULL OR a.end_date >= ?) AND ${s.sql}`, addDays(t, -60), ...s.params,
  );
  const due: any[] = [];
  for (const a of duties) {
    const ref = minDate(t, a.end_date ?? t);
    const [cs, ce, n] = cycleOf(a, ref);
    for (const [st, en, num2] of [[cs, ce, n], [addDays(cs, -a.cycle_days), addDays(cs, -1), n - 1]] as [string, string, number][]) {
      if (num2 < 1 || st < a.start_date) continue;
      if (!(await app.db.value(`SELECT id FROM salaries WHERE assignment_id = ? AND period_start = ? AND status != 'cancelled'`, a.id, st))) {
        due.push({ a, start: st, end: en, n: num2, left: diffDays(t, en), worked: await Payroll.daysWorked(app, a.id, st, en) });
      }
    }
  }
  due.sort((x, y) => (x.end < y.end ? -1 : 1));
  const fsc = app.access.scope('t');
  const fac = await app.db.all(`SELECT t.* FROM faculties t WHERE t.status = 'active' AND ${fsc.sql}`, ...fsc.params);
  const claims = await app.db.all(
    `SELECT t.*, u.name AS user_name FROM field_visits t JOIN users u ON u.id = t.user_id WHERE t.status = 'approved' AND ${fsc.sql}
     AND NOT EXISTS (SELECT 1 FROM transactions x WHERE x.link_type = 'field_visit' AND x.link_id = t.id AND x.status NOT IN ('rejected','void'))`, ...fsc.params,
  );
  const byUser = new Map<number, any[]>();
  for (const v of claims) byUser.set(v.user_id, [...(byUser.get(v.user_id) ?? []), v]);
  const acc = await Opt.accounts(app);
  const lastMonth = addDays(t.slice(0, 8) + '01', -1).slice(0, 7);
  return page(app, 'Payroll', (
    <>
      <h1 class="mb-5 text-xl font-semibold">Payroll</h1>
      <form method="post" action="/payroll/staff" class="card overflow-x-auto">
        <div class="flex flex-wrap items-center gap-3 p-4">
          <div><h2 class="font-semibold">Nurse / staff salaries by duty cycle</h2><p class="text-xs text-slate-500">Salary = days present (half day = ½) × staff rate, due the day after the cycle ends. Advances are deducted automatically and can be edited before approval.</p></div>
          <label class="ml-auto flex items-center gap-2 text-sm"><input type="checkbox" name="with_invoice" value="1" checked /> Also create client invoices</label>
          <button class="btn btn-p">Prepare selected</button>
        </div>
        <table class="tbl w-full">
          <thead><tr><th><input type="checkbox" onchange="document.querySelectorAll('.cyc').forEach(x=>x.checked=this.checked)" /></th><th>Staff</th><th>Client</th><th>Cycle</th><th>Ends</th><th>Days worked</th><th>Est. salary</th></tr></thead>
          <tbody>
            {due.length ? due.map((d) => (
              <tr class={d.left < 0 ? 'bg-rose-50/50' : ''}>
                <td><input type="checkbox" class="cyc" name="cycles" value={`${d.a.id}|${d.start}`} checked={d.left <= 0} /></td>
                <td>{d.a.staff_name}<div class="text-xs text-slate-500">{d.a.branch_name}</div></td>
                <td><a class="text-teal-700" href={`/m/duties/${d.a.id}`}>{d.a.client_name}</a></td>
                <td>#{d.n} · {dmy(d.start)} – {dmy(d.end)}</td>
                <td>{d.left < 0 ? <span class="font-medium text-rose-600">ended {-d.left} d ago</span> : d.left === 0 ? <b>today</b> : `in ${d.left} d`}</td>
                <td>{d.worked}</td><td>{inr(d.worked * d.a.staff_rate)}</td>
              </tr>
            )) : <Empty cols={7} text="No unpaid cycles." />}
          </tbody>
        </table>
      </form>
      <div class="mt-6 grid gap-4 xl:grid-cols-2">
        <form method="post" action="/payroll/faculty" class="card p-4">
          <h2 class="font-semibold">DearCare Academy — faculty payroll</h2>
          <p class="mb-3 text-xs text-slate-500">Monthly faculty get their fixed rate; per-session / per-hour faculty are paid from that month's teaching log.</p>
          <div class="flex items-end gap-2"><div><label class="text-xs text-slate-500">Month</label><input type="month" name="month" value={lastMonth} class="inp" /></div><button class="btn btn-p">Prepare faculty salaries</button></div>
          <table class="tbl mt-3 w-full"><tbody>{fac.map((f) => <tr><td>{f.name}</td><td>{label(f.pay_type)}</td><td>{inr(f.rate)}</td></tr>)}</tbody></table>
        </form>
        <div class="card p-4">
          <h2 class="font-semibold">Field coordinator allowances</h2>
          <p class="mb-3 text-xs text-slate-500">Approved visit claims (₹{FIELD_ALLOWANCE.perVisit}/visit) plus the daily allowance (₹{FIELD_ALLOWANCE.perDay}/day). Each visit can be paid once.</p>
          {byUser.size ? [...byUser].map(([uid, list]) => (
            <form method="post" action="/payroll/claims" class="flex flex-wrap items-end gap-2 border-t py-3">
              <input type="hidden" name="user_id" value={uid} />
              <div class="min-w-[140px] flex-1 text-sm"><b>{list[0].user_name}</b><div class="text-xs text-slate-500">{list.length} visit(s) · {inr(list.reduce((s2, v) => s2 + v.claim_amount, 0))}</div></div>
              <div><label class="text-xs text-slate-500">Days</label><input type="number" name="days" min="0" max="31" value={new Set(list.map((v) => v.started_at.slice(0, 10))).size} class="inp !w-20" /></div>
              <select name="account_id" class="inp !w-auto">{Object.entries(acc).map(([k, v]) => <option value={k}>{v}</option>)}</select>
              <button class="btn btn-g">Create payment</button>
            </form>
          )) : <p class="text-sm text-slate-500">No approved, unpaid claims.</p>}
        </div>
      </div>
    </>
  ));
});
const cycleOf = Payroll.cycleFor;

r.post('/payroll/staff', need('payroll'), async (c) => {
  const app = c.get('app');
  const f = await form(c);
  let n = 0;
  for (const v of f.getAll('cycles').map(String)) {
    const [id, start] = v.split('|');
    const d = await findScoped(app, REGISTRY.duties, id);
    if (!d) continue;
    await Payroll.staffCycle(app, d.id, start);
    if (f.get('with_invoice')) await Payroll.clientCycle(app, d.id, start);
    n++;
  }
  return app.back({ ok: `${n} salary record(s) prepared as drafts.` }, '/m/salaries?status=draft');
});

r.post('/payroll/faculty', need('payroll'), async (c) => {
  const app = c.get('app');
  const m = String((await form(c)).get('month') ?? today().slice(0, 7));
  const s = app.access.scope('t');
  let n = 0;
  for (const f of await app.db.all(`SELECT t.id FROM faculties t WHERE t.status = 'active' AND ${s.sql}`, ...s.params)) if (await Payroll.facultyMonth(app, f.id, m + '-01')) n++;
  return app.back({ ok: `${n} faculty salar${n === 1 ? 'y' : 'ies'} prepared for ${m}.` }, '/m/salaries?payee_type=faculty');
});

r.post('/payroll/claims', need('payroll'), async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const uid = Number(f.get('user_id'));
  const acc = await findScoped(app, REGISTRY.accounts, String(f.get('account_id')));
  if (!acc) throw new UserError('Choose an account.');
  const u = await app.db.find('users', uid);
  const s = app.access.scope('t');
  const visits = await app.db.all(
    `SELECT t.* FROM field_visits t WHERE t.user_id = ? AND t.status = 'approved' AND ${s.sql} AND NOT EXISTS (SELECT 1 FROM transactions x WHERE x.link_type = 'field_visit' AND x.link_id = t.id AND x.status NOT IN ('rejected','void'))`, uid, ...s.params,
  );
  const days = Math.max(0, Math.min(31, num(f.get('days')) ?? 0));
  const daily = days * FIELD_ALLOWANCE.perDay;
  let first = true;
  for (const v of visits) {
    await Ledger.record(app, { entity_id: acc.entity_id, branch_id: v.branch_id, account_id: acc.id, date: today(), direction: 'out', category: 'field_allowance',
      amount: v.claim_amount + (first ? daily : 0), party_name: u.name, party_type: 'staff', link_type: 'field_visit', link_id: v.id,
      description: `${label(v.work_type)} ${dmy(v.started_at)}${first && daily ? ` + ${days} day(s) allowance` : ''}`, allow_duplicate: true });
    first = false;
  }
  if (first && daily > 0) await Ledger.record(app, { entity_id: acc.entity_id, account_id: acc.id, date: today(), direction: 'out', category: 'field_allowance', amount: daily, party_name: u.name, party_type: 'staff', description: `${days} day(s) field allowance`, allow_duplicate: true });
  return app.back({ ok: 'Field allowance entries created as drafts for approval.' });
});

r.post('/salaries/:id/approve', need('finance.approve'), async (c) => {
  const app = c.get('app');
  const s = await get(c, 'salaries', c.req.param('id'));
  if (s.status !== 'draft') throw new UserError('Only draft salaries can be approved.');
  await app.patch('salaries', s.id, { status: 'approved', approved_by: app.user!.id }, s);
  return app.back({ ok: 'Salary approved. Record the payment below.' });
});

r.post('/salaries/:id/cancel', need('finance.approve'), async (c) => {
  const app = c.get('app');
  const s = await get(c, 'salaries', c.req.param('id'));
  if (s.status !== 'draft') throw new UserError('Only draft salaries can be cancelled.');
  await app.patch('salaries', s.id, { status: 'cancelled' }, s);
  await app.db.run('UPDATE faculty_sessions SET salary_id = NULL WHERE salary_id = ?', s.id);
  return app.back({ ok: 'Salary cancelled.' });
});

r.post('/salaries/:id/pay', need('finance.approve'), async (c) => {
  const app = c.get('app');
  const s = await get(c, 'salaries', c.req.param('id'));
  if (s.status !== 'approved') throw new UserError('Approve the salary first.');
  const f = await form(c);
  const date = String(f.get('date') ?? today());
  if (date > today()) throw new UserError('Date cannot be in the future.');
  const tx = await Ledger.record(app, {
    entity_id: s.entity_id, branch_id: s.branch_id, account_id: Number(f.get('account_id')), date, direction: 'out',
    category: s.payee_type === 'faculty' ? 'faculty_salary' : 'staff_salary', amount: s.net, mode: str(f.get('mode')), reference: str(f.get('reference')),
    party_name: s.payee_name, party_type: s.payee_type, party_id: s.payee_id, link_type: 'salary', link_id: s.id, description: `Salary ${dmy(s.period_start)} – ${dmy(s.period_end)}`,
  });
  const v = await app.db.value('SELECT voucher_no FROM transactions WHERE id = ?', tx);
  return app.back({ ok: `Payment ${v} recorded as draft. The salary is marked paid when it is approved.` });
});

r.get('/salaries/:id/slip', need('payroll'), async (c) => {
  const app = c.get('app');
  const s = await get(c, 'salaries', c.req.param('id'));
  const e = await app.db.find('entities', s.entity_id);
  const duty = s.assignment_id ? await app.db.first('SELECT a.duty_code, c.name AS client_name FROM assignments a JOIN clients c ON c.id = a.client_id WHERE a.id = ?', s.assignment_id) : null;
  return c.html(
    <PrintLayout title="Payslip">
      <div class="mb-6 flex items-start justify-between border-b-4 pb-4" style={`border-color:${e.color}`}>
        <div><div class="text-2xl font-bold" style={`color:${e.color}`}>{e.name}</div><div class="text-xs text-slate-600">{e.address}</div></div>
        <div class="text-right"><div class="text-xl font-semibold uppercase">Payslip</div><div class="text-sm">{dmy(s.period_start)} – {dmy(s.period_end)}</div></div>
      </div>
      <table class="w-full">
        <tr><th class="w-56">Name</th><td>{s.payee_name} ({label(s.payee_type)})</td></tr>
        {duty ? <tr><th>Duty</th><td>{duty.duty_code} · {duty.client_name}</td></tr> : null}
        <tr><th>Worked</th><td>{Number(s.units)} {s.unit_label} × {inr(s.rate)}</td></tr>
        <tr><th>Gross</th><td>{inr(s.gross)}</td></tr>
        <tr><th>Allowances / incentive</th><td>{inr(s.allowances)}</td></tr>
        <tr><th>Advance recovery</th><td>− {inr(s.advance_deduction)}</td></tr>
        <tr><th>Other deductions</th><td>− {inr(s.other_deduction)}</td></tr>
        <tr><th class="text-lg">Net pay</th><td class="text-lg font-bold">{inr(s.net)}</td></tr>
        <tr><th>Status</th><td>{label(s.status)}</td></tr>
      </table>
      {s.breakdown ? <p class="mt-4 whitespace-pre-line text-sm text-slate-600">{s.breakdown}</p> : null}
    </PrintLayout>,
  );
});

export default r;
