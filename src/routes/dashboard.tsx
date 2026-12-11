// Owner / manager dashboard.
import { raw } from 'hono/html';
import { router, auth } from './_shared';
import { page } from '../lib/render';
import { homePath } from '../lib/auth';
import { addDays, ago, dmy, inr, istHour, monthStart, today } from '../lib/util';
import { Badge, Stat } from '../views/ui';
import * as Reports from '../services/reports';
import { accountBalance } from '../services/ledger';
import { liveStatus } from '../services/field';

const r = router();

r.get('/', auth, async (c) => {
  const app = c.get('app');
  const u = app.user!;
  if (!['owner', 'entity_admin', 'branch_manager', 'finance', 'reception', 'care_coordinator'].includes(u.role)) return c.redirect(homePath(u.role));
  const t = today();
  const ms = monthStart();
  const sc = (alias: string, opts: any = {}) => app.access.scope(alias, opts);
  // `from` is "table" (aliased t) or a join that already names the scoped table "t"
  const fromSql = (from: string) => (from.includes(' ') ? from : `${from} t`);
  const count = async (from: string, where: string, ...params: any[]) => {
    const s = sc('t');
    return Number(await app.db.value(`SELECT COUNT(*) FROM ${fromSql(from)} WHERE ${where} AND ${s.sql}`, ...params, ...s.params));
  };
  const sum = async (from: string, expr: string, where: string, opts: any, ...params: any[]) => {
    const s = sc('t', opts);
    return Number(await app.db.value(`SELECT COALESCE(SUM(${expr}),0) FROM ${fromSql(from)} WHERE ${where} AND ${s.sql}`, ...params, ...s.params));
  };

  const k = {
    duties: await count('assignments', `t.status = 'active'`),
    checkedIn: await count('attendances x JOIN assignments t ON t.id = x.assignment_id', `t.status = 'active' AND x.date = ? AND x.check_in_at IS NOT NULL`, t),
    available: await count('staff_members', `t.status = 'available'`),
    staff: await count('staff_members', `t.status != 'inactive'`),
    enqToday: await count('enquiries', `t.is_test = 0 AND date(t.created_at) = ?`, t),
    enqMonth: await count('enquiries', `t.is_test = 0 AND date(t.created_at) >= ?`, ms),
    won: await count('enquiries', `t.is_test = 0 AND date(t.created_at) >= ? AND t.status = 'converted'`, ms),
    followups: await count('enquiries', `t.is_test = 0 AND t.follow_up_on <= ? AND t.status NOT IN ('converted','lost')`, t),
    calls: await count('call_logs', `date(t.called_at) = ?`, t),
    missed: await count('call_logs', `date(t.called_at) = ? AND t.direction = 'missed'`, t),
    complaints: await count('client_reviews', `t.status = 'open'`),
    outstanding: await sum('invoices', 't.amount - t.paid_amount', `t.status IN ('issued','partly_paid')`, {}),
    salaryDue: await sum('salaries', 't.net', `t.status IN ('draft','approved') AND t.due_on <= ?`, { headOffice: true }, addDays(t, 7)),
    drafts: await count('transactions', `t.status = 'draft'`),
    claims: await count('field_visits', `t.status = 'submitted'`),
    students: await count('admissions', `t.status = 'active'`),
    feesOverdue: await sum('fee_installments i JOIN admissions t ON t.id = i.admission_id', 'i.amount - i.paid', `i.status IN ('due','partly_paid') AND i.due_on < ?`, {}, t),
    certs: Number(await (async () => { const s = sc('t', { hasBranch: false }); return app.db.value(`SELECT COUNT(*) FROM certificates t WHERE t.status = 'draft' AND ${s.sql}`, ...s.params); })()),
  };

  const pl = app.can('reports') ? await Reports.pl(app, ms, t) : null;
  const monthly = app.can('reports') ? await Reports.monthly(app, 6) : null;
  const branchRows = app.can('reports') ? await Reports.branches(app, ms, t) : [];
  const cash: { a: any; bal: number }[] = [];
  if (app.can('finance')) {
    const s = sc('t', { hasBranch: false });
    for (const a of await app.db.all(`SELECT t.*, e.code AS entity_code FROM accounts t JOIN entities e ON e.id = t.entity_id WHERE t.active = 1 AND ${s.sql} ORDER BY t.entity_id`, ...s.params)) cash.push({ a, bal: await accountBalance(app, a.id) });
  }
  const as = app.alertScope();
  const alerts = await app.db.all(`SELECT * FROM alerts a WHERE a.read_at IS NULL AND ${as.sql} ORDER BY a.id DESC LIMIT 8`, ...as.params);
  const ds = sc('a');
  const noAtt = await app.db.all(
    `SELECT a.id, s.name AS staff_name, c.name AS client_name FROM assignments a JOIN staff_members s ON s.id = a.staff_member_id JOIN clients c ON c.id = a.client_id
     WHERE a.status = 'active' AND a.start_date <= ? AND NOT EXISTS (SELECT 1 FROM attendances x WHERE x.assignment_id = a.id AND x.date = ?) AND ${ds.sql} LIMIT 10`, t, t, ...ds.params,
  );
  const es = sc('e');
  const fups = await app.db.all(`SELECT * FROM enquiries e WHERE e.is_test = 0 AND e.follow_up_on <= ? AND e.status NOT IN ('converted','lost') AND ${es.sql} ORDER BY e.follow_up_on LIMIT 8`, t, ...es.params);
  const fb = app.access.fieldBranchIds();
  const field = fb.length ? await app.db.all(`SELECT last_seen_at FROM users WHERE role IN ('nurse','field_coordinator') AND is_active = 1 AND branch_id IN (${fb.map(() => '?').join(',')})`, ...fb) : [];
  const live = field.filter((x) => liveStatus(x.last_seen_at) === 'live').length;

  const a = app.access;
  const scopeName = a.scopeBranchId ? `${a.branchById(a.scopeBranchId)?.entity_code} · ${a.branchById(a.scopeBranchId)?.name}` : a.scopeEntityId ? a.entities.find((e) => e.id === a.scopeEntityId)?.name : 'All entities & branches';
  const h = istHour();

  return page(app, 'Dashboard', (
    <>
      <div class="mb-5 flex flex-wrap items-end gap-3">
        <div>
          <h1 class="text-xl font-semibold text-slate-800">Good {h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'}, {u.name.split(' ')[0]}</h1>
          <p class="text-sm text-slate-500">{scopeName} · {dmy(t)}</p>
        </div>
        {app.can('live') ? <a href="/live" class="btn btn-g ml-auto"><span class="relative flex h-2.5 w-2.5"><span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span><span class="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500"></span></span>{live} of {field.length} field staff live</a> : null}
      </div>

      <div class="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6">
        <Stat label="Active duties" value={k.duties} sub={`${k.checkedIn} checked in today`} href="/m/duties?status=active" tone="teal" />
        <Stat label="Staff available" value={k.available} sub={`of ${k.staff} active staff`} href="/m/staff?status=available" />
        <Stat label="Enquiries today" value={k.enqToday} sub={`${k.enqMonth} this month · ${k.won} converted`} href="/m/enquiries" />
        <Stat label="Follow-ups due" value={k.followups} sub="overdue or today" href="/m/enquiries?due=1" tone={k.followups ? 'amber' : 'slate'} />
        <Stat label="Calls today" value={k.calls} sub={`${k.missed} missed`} href="/m/calls" />
        <Stat label="Open complaints" value={k.complaints} href="/m/reviews?status=open" tone={k.complaints ? 'red' : 'slate'} />
        {app.can('finance') ? <>
          <Stat label="Client outstanding" value={inr(k.outstanding)} href="/m/invoices?outstanding=1" tone="red" />
          <Stat label="Salaries due ≤ 7 days" value={inr(k.salaryDue)} href="/payroll" tone="amber" />
          <Stat label="Awaiting approval" value={k.drafts} sub={`${k.claims} field claims`} href="/finance/approvals" tone={k.drafts ? 'amber' : 'slate'} />
        </> : null}
        {app.can('academy') ? <>
          <Stat label="Students in training" value={k.students} href="/m/admissions?status=active" />
          <Stat label="Fees overdue" value={inr(k.feesOverdue)} href="/m/admissions" tone={k.feesOverdue ? 'red' : 'slate'} />
          <Stat label="Certificates to issue" value={k.certs} href="/m/certificates?status=draft" />
        </> : null}
      </div>

      {pl && monthly ? (
        <div class="mt-6 grid gap-4 xl:grid-cols-3">
          <div class="card p-5 xl:col-span-2">
            <div class="mb-3 flex items-center"><h2 class="font-semibold">Income vs expense — last 6 months</h2><a href="/reports/profit-loss" class="ml-auto text-sm text-teal-700">Full P&amp;L →</a></div>
            <canvas id="chartMonthly" height={110}></canvas>
          </div>
          <div class="card p-5">
            <h2 class="mb-3 font-semibold">This month by entity</h2>
            <div class="space-y-3">
              {pl.entities.map((e) => (
                <div class="rounded-lg border p-3" style={`border-left:4px solid ${e.entity.color}`}>
                  <div class="text-sm font-medium">{e.entity.name}</div>
                  <div class="mt-1 grid grid-cols-3 text-xs text-slate-500">
                    <span>In<br /><b class="text-sm text-emerald-700">{inr(e.incomeTotal)}</b></span>
                    <span>Out<br /><b class="text-sm text-rose-700">{inr(e.expenseTotal)}</b></span>
                    <span>Net<br /><b class={`text-sm ${e.net < 0 ? 'text-rose-700' : 'text-slate-800'}`}>{inr(e.net)}</b></span>
                  </div>
                </div>
              ))}
              <div class="flex justify-between border-t pt-2 text-sm"><span class="font-medium">All combined</span><b>{inr(pl.total.net)}</b></div>
            </div>
          </div>
        </div>
      ) : null}

      <div class="mt-6 grid gap-4 xl:grid-cols-3">
        {branchRows.length ? (
          <div class="card overflow-x-auto xl:col-span-2">
            <div class="flex items-center p-4"><h2 class="font-semibold">Branches this month</h2><a href="/reports/branches" class="ml-auto text-sm text-teal-700">Compare →</a></div>
            <table class="tbl w-full"><thead><tr><th>Branch</th><th>Duties</th><th>Enquiries</th><th>Income</th><th>Expense</th><th>Net</th><th>Outstanding</th></tr></thead><tbody>
              {branchRows.map((b) => (
                <tr><td><span class="text-xs text-slate-500">{b.branch.entity_code}</span> {b.branch.name}</td><td>{b.activeDuties}</td><td>{b.enquiries} <span class="text-xs text-slate-500">({b.converted} won)</span></td>
                  <td class="text-emerald-700">{inr(b.income)}</td><td class="text-rose-700">{inr(b.expense)}</td><td class="font-medium">{inr(b.net)}</td><td>{inr(b.outstanding)}</td></tr>
              ))}
            </tbody></table>
          </div>
        ) : null}
        <div class="card p-4">
          <div class="mb-2 flex items-center"><h2 class="font-semibold">Alerts</h2><a href="/alerts" class="ml-auto text-sm text-teal-700">All →</a></div>
          {alerts.length ? alerts.map((x) => (
            <a href={`/alerts/${x.id}/open`} class="block border-t py-2 text-sm hover:bg-slate-50">
              <Badge v={x.level} tone={({ critical: 'red', warning: 'amber', info: 'blue' } as any)[x.level]} /> {x.title}
              <div class="text-xs text-slate-500">{ago(x.created_at)}</div>
            </a>
          )) : <p class="text-sm text-slate-500">Nothing needs attention.</p>}
        </div>
      </div>

      <div class="mt-6 grid gap-4 lg:grid-cols-3">
        {cash.length ? (
          <div class="card p-4">
            <h2 class="mb-2 font-semibold">Cash &amp; bank (approved)</h2>
            {cash.map((x) => <div class="flex justify-between border-t py-1.5 text-sm"><span><span class="text-xs text-slate-500">{x.a.entity_code}</span> {x.a.name}</span><b>{inr(x.bal)}</b></div>)}
          </div>
        ) : null}
        <div class="card p-4">
          <h2 class="mb-2 font-semibold">No attendance yet today</h2>
          {noAtt.length ? noAtt.map((d) => <a href={`/m/duties/${d.id}`} class="block border-t py-1.5 text-sm hover:bg-slate-50">{d.staff_name} <span class="text-slate-500">at {d.client_name}</span></a>) : <p class="text-sm text-slate-500">All active duties have attendance for today.</p>}
          <a href="/attendance-board" class="mt-2 inline-block text-sm text-teal-700">Attendance board →</a>
        </div>
        <div class="card p-4">
          <h2 class="mb-2 font-semibold">Follow-ups due</h2>
          {fups.length ? fups.map((e) => <a href={`/m/enquiries/${e.id}`} class="block border-t py-1.5 text-sm hover:bg-slate-50">{e.name} <span class="text-slate-500">· {e.phone} · {dmy(e.follow_up_on)}</span></a>) : <p class="text-sm text-slate-500">No follow-ups pending.</p>}
        </div>
      </div>
    </>
  ), {
    head: monthly ? <script src="/vendor/chart.umd.min.js"></script> : undefined,
    scripts: monthly ? raw(`<script>new Chart(document.getElementById('chartMonthly'),{type:'bar',data:{labels:${JSON.stringify(monthly.labels)},datasets:[{label:'Income',data:${JSON.stringify(monthly.inc)},backgroundColor:'#14b8a6',borderRadius:4},{label:'Expense',data:${JSON.stringify(monthly.exp)},backgroundColor:'#fb7185',borderRadius:4}]},options:{plugins:{legend:{position:'bottom'}},scales:{y:{ticks:{callback:v=>'₹'+v.toLocaleString('en-IN')}}}}});</script>`) : undefined,
  });
});

export default r;
