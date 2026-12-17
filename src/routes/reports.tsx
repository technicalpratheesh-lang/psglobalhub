// Profit & loss and branch comparison.
import { router, need } from './_shared';
import { page } from '../lib/render';
import { EXPENSE_CATEGORIES, INCOME_CATEGORIES } from '../lib/config';
import { inr, label, monthStart, today } from '../lib/util';
import * as Reports from '../services/reports';

const r = router();

const range = (c: any): [string, string] => {
  const ok = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
  return [ok(c.req.query('from')) ?? monthStart(), ok(c.req.query('to')) ?? today()];
};

const RangeForm = ({ from, to, print }: { from: string; to: string; print?: boolean }) => (
  <form class="flex flex-wrap items-end gap-2 sm:ml-auto">
    <div><label class="text-xs text-slate-500">From</label><input type="date" name="from" value={from} class="inp" /></div>
    <div><label class="text-xs text-slate-500">To</label><input type="date" name="to" value={to} class="inp" /></div>
    <button class="btn btn-g">Show</button>
    {print ? <button type="button" onclick="window.print()" class="btn btn-g"><i data-lucide="printer"></i></button> : null}
  </form>
);

r.get('/reports/profit-loss', need('reports'), async (c) => {
  const app = c.get('app');
  const [from, to] = range(c);
  const pl = await Reports.pl(app, from, to);
  const s = app.access.scope('t');
  const batches = await app.db.all(
    `SELECT t.*, c.name AS course_name, (SELECT COUNT(*) FROM admissions a WHERE a.batch_id = t.id) AS students FROM batches t JOIN courses c ON c.id = t.course_id
     WHERE t.start_date <= ? AND (t.end_date IS NULL OR t.end_date >= ?) AND ${s.sql} ORDER BY t.start_date DESC`, to, from, ...s.params,
  );
  const bpl = new Map<number, any>();
  for (const b of batches) bpl.set(b.id, await Reports.batchPl(app, b.id));
  return page(app, 'Profit & loss', (
    <>
      <div class="mb-5 flex flex-wrap items-end gap-3">
        <div><h1 class="text-xl font-semibold">Profit &amp; loss</h1><p class="text-sm text-slate-500">Cash basis · approved entries only · transfers, contra, loans and advances excluded</p></div>
        <RangeForm from={from} to={to} print />
      </div>
      <div class="grid gap-3 sm:grid-cols-3">
        <div class="card p-4"><div class="text-xs text-slate-500">Total income</div><div class="text-2xl font-semibold text-emerald-700">{inr(pl.total.income)}</div></div>
        <div class="card p-4"><div class="text-xs text-slate-500">Total expense</div><div class="text-2xl font-semibold text-rose-700">{inr(pl.total.expense)}</div></div>
        <div class="card p-4"><div class="text-xs text-slate-500">Net profit</div><div class={`text-2xl font-semibold ${pl.total.net < 0 ? 'text-rose-700' : ''}`}>{inr(pl.total.net)}</div>
          <div class="text-xs text-slate-500">Not yet in P&amp;L: salaries due {inr(pl.pendingSalaries)} · client outstanding {inr(pl.outstanding)}</div></div>
      </div>
      <div class="mt-5 grid gap-4 xl:grid-cols-3">
        {pl.entities.map((e) => (
          <div class="card p-4" style={`border-top:4px solid ${e.entity.color}`}>
            <h2 class="font-semibold">{e.entity.name}</h2>
            <div class="mt-3 text-xs font-semibold uppercase text-emerald-700">Income</div>
            {e.income.length ? e.income.map(([k, v]) => <div class="flex justify-between border-t py-1 text-sm"><span>{INCOME_CATEGORIES[k] ?? label(k)}</span><span>{inr(v)}</span></div>) : <div class="text-sm text-slate-400">—</div>}
            <div class="flex justify-between border-t py-1 text-sm font-semibold"><span>Total income</span><span>{inr(e.incomeTotal)}</span></div>
            <div class="mt-3 text-xs font-semibold uppercase text-rose-700">Expense</div>
            {e.expense.length ? e.expense.map(([k, v]) => <div class="flex justify-between border-t py-1 text-sm"><span>{EXPENSE_CATEGORIES[k] ?? label(k)}</span><span>{inr(v)}</span></div>) : <div class="text-sm text-slate-400">—</div>}
            <div class="flex justify-between border-t py-1 text-sm font-semibold"><span>Total expense</span><span>{inr(e.expenseTotal)}</span></div>
            <div class="mt-2 flex justify-between rounded-lg bg-slate-50 px-3 py-2 font-semibold"><span>Net</span><span class={e.net < 0 ? 'text-rose-700' : 'text-emerald-700'}>{inr(e.net)}</span></div>
          </div>
        ))}
      </div>
      {batches.length ? (
        <div class="card mt-6 overflow-x-auto">
          <div class="p-4"><h2 class="font-semibold">DearCare Academy — profit by batch (after faculty payroll &amp; batch costs)</h2></div>
          <table class="tbl w-full"><thead><tr><th>Batch</th><th>Students</th><th class="text-right">Fees billed</th><th class="text-right">Collected</th><th class="text-right">Faculty cost</th><th class="text-right">Other costs</th><th class="text-right">Profit</th></tr></thead><tbody>
            {batches.map((b) => { const x = bpl.get(b.id); return (
              <tr><td><a class="text-teal-700" href={`/m/batches/${b.id}`}>{b.batch_code} · {b.course_name}</a></td><td>{b.students}</td>
                <td class="text-right">{inr(x.billed)}</td><td class="text-right">{inr(x.fees)}</td><td class="text-right">{inr(x.faculty)}</td><td class="text-right">{inr(x.expenses)}</td>
                <td class={`text-right font-semibold ${x.net < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{inr(x.net)}</td></tr>
            ); })}
          </tbody></table>
        </div>
      ) : null}
    </>
  ));
});

r.get('/reports/branches', need('reports'), async (c) => {
  const app = c.get('app');
  const [from, to] = range(c);
  const rows = await Reports.branches(app, from, to);
  const tot = (k: string) => rows.reduce((s, x) => s + Number(x[k]), 0);
  return page(app, 'Branch comparison', (
    <>
      <div class="mb-5 flex flex-wrap items-end gap-3"><h1 class="text-xl font-semibold">Branch comparison</h1><RangeForm from={from} to={to} /></div>
      <div class="card overflow-x-auto">
        <table class="tbl w-full">
          <thead><tr><th>Entity</th><th>Branch</th><th>Zone</th><th>Active duties</th><th>Enquiries</th><th>Conversion</th><th>Admissions</th><th class="text-right">Income</th><th class="text-right">Expense</th><th class="text-right">Net</th><th class="text-right">Outstanding</th></tr></thead>
          <tbody>
            {rows.map((x) => (
              <tr><td>{x.branch.entity_code}</td><td class="font-medium">{x.branch.name}</td><td>{x.branch.zone}</td><td>{x.activeDuties}</td><td>{x.enquiries}</td>
                <td>{x.enquiries ? `${Math.round((x.converted * 100) / x.enquiries)}%` : '—'}</td><td>{x.admissions}</td>
                <td class="text-right text-emerald-700">{inr(x.income)}</td><td class="text-right text-rose-700">{inr(x.expense)}</td>
                <td class={`text-right font-semibold ${x.net < 0 ? 'text-rose-700' : ''}`}>{inr(x.net)}</td><td class="text-right">{inr(x.outstanding)}</td></tr>
            ))}
          </tbody>
          <tfoot><tr class="font-semibold"><td colspan={3}>Total</td><td>{tot('activeDuties')}</td><td>{tot('enquiries')}</td><td></td><td>{tot('admissions')}</td>
            <td class="text-right">{inr(tot('income'))}</td><td class="text-right">{inr(tot('expense'))}</td><td class="text-right">{inr(tot('net'))}</td><td class="text-right">{inr(tot('outstanding'))}</td></tr></tfoot>
        </table>
      </div>
      <p class="mt-2 text-xs text-slate-500">Entries without a branch (head-office items) appear only in the entity P&amp;L.</p>
    </>
  ));
});

export default r;
