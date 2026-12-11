// Owner / manager home: greeting + quick actions, one card per entity, KPIs, today's progress, charts and attention lists.
import { raw } from 'hono/html';
import { router, auth } from './_shared';
import { page } from '../lib/render';
import { homePath } from '../lib/auth';
import { addDays, ago, dmy, inr, istHour, monthStart, today } from '../lib/util';
import { Badge, Card, Stat } from '../views/ui';
import * as Reports from '../services/reports';
import { accountBalance } from '../services/ledger';
import { liveStatus } from '../services/field';
import { t } from '../i18n';

const r = router();

const ENTITY_ICON: Record<string, string> = { home_nursing: 'heart-pulse', services: 'hand-heart', academy: 'graduation-cap' };

r.get('/', auth, async (c) => {
  const app = c.get('app');
  const u = app.user!;
  if (!['owner', 'entity_admin', 'branch_manager', 'finance', 'reception', 'care_coordinator'].includes(u.role)) return c.redirect(homePath(u.role));
  const td = today();
  const ms = monthStart();
  const sc = (alias: string, opts: any = {}) => app.access.scope(alias, opts);
  const fromSql = (from: string) => (from.includes(' ') ? from : `${from} t`);
  const count = async (from: string, where: string, ...params: any[]) => {
    const s = sc('t');
    return Number(await app.db.value(`SELECT COUNT(*) FROM ${fromSql(from)} WHERE ${where} AND ${s.sql}`, ...params, ...s.params));
  };
  const sum = async (from: string, expr: string, where: string, opts: any, ...params: any[]) => {
    const s = sc('t', opts);
    return Number(await app.db.value(`SELECT COALESCE(SUM(${expr}),0) FROM ${fromSql(from)} WHERE ${where} AND ${s.sql}`, ...params, ...s.params));
  };
  const fin = app.can('finance');

  const k = {
    duties: await count('assignments', `t.status = 'active'`),
    checkedIn: await count('attendances x JOIN assignments t ON t.id = x.assignment_id', `t.status = 'active' AND x.date = ? AND x.check_in_at IS NOT NULL`, td),
    marked: await count('attendances x JOIN assignments t ON t.id = x.assignment_id', `t.status = 'active' AND x.date = ?`, td),
    available: await count('staff_members', `t.status = 'available'`),
    staff: await count('staff_members', `t.status != 'inactive'`),
    clients: await count('clients', `t.status = 'active'`),
    enqToday: await count('enquiries', `t.is_test = 0 AND date(t.created_at) = ?`, td),
    enqMonth: await count('enquiries', `t.is_test = 0 AND date(t.created_at) >= ?`, ms),
    won: await count('enquiries', `t.is_test = 0 AND date(t.created_at) >= ? AND t.status = 'converted'`, ms),
    followups: await count('enquiries', `t.is_test = 0 AND t.follow_up_on <= ? AND t.status NOT IN ('converted','lost')`, td),
    calls: await count('call_logs', `date(t.called_at) = ?`, td),
    missed: await count('call_logs', `date(t.called_at) = ? AND t.direction = 'missed'`, td),
    complaints: await count('client_reviews', `t.status = 'open'`),
    outstanding: fin ? await sum('invoices', 't.amount - t.paid_amount', `t.status IN ('issued','partly_paid')`, {}) : 0,
    salaryDue: fin ? await sum('salaries', 't.net', `t.status IN ('draft','approved') AND t.due_on <= ?`, { headOffice: true }, addDays(td, 7)) : 0,
    drafts: fin ? await count('transactions', `t.status = 'draft'`) : 0,
    receiptsToday: fin ? await sum('transactions', 't.amount', `t.status = 'approved' AND t.direction = 'in' AND t.date = ?`, { headOffice: true }, td) : 0,
    claims: await count('field_visits', `t.status = 'submitted'`),
    students: await count('admissions', `t.status = 'active'`),
    feesOverdue: await sum('fee_installments i JOIN admissions t ON t.id = i.admission_id', 'i.amount - i.paid', `i.status IN ('due','partly_paid') AND i.due_on < ?`, {}, td),
    certs: Number(await (async () => { const s = sc('t', { hasBranch: false }); return app.db.value(`SELECT COUNT(*) FROM certificates t WHERE t.status = 'draft' AND ${s.sql}`, ...s.params); })()),
  };

  const pl = app.can('reports') ? await Reports.pl(app, ms, td) : null;
  const monthly = app.can('reports') ? await Reports.monthly(app, 6) : null;
  const branchRows = app.can('reports') ? await Reports.branches(app, ms, td) : [];
  const cash: { a: any; bal: number }[] = [];
  if (fin) {
    const s = sc('t', { hasBranch: false });
    for (const a of await app.db.all(`SELECT t.*, e.code AS entity_code FROM accounts t JOIN entities e ON e.id = t.entity_id WHERE t.active = 1 AND ${s.sql} ORDER BY t.entity_id, t.name`, ...s.params)) cash.push({ a, bal: await accountBalance(app, a.id) });
  }
  const as = app.alertScope();
  const alerts = await app.db.all(`SELECT * FROM alerts a WHERE a.read_at IS NULL AND ${as.sql} ORDER BY a.id DESC LIMIT 7`, ...as.params);
  // owner checklist: things that need a decision, each linking to its tool
  const todo: [string, string, string, string][] = []; // [icon, text, href, tone]
  if (app.access.can('care')) {
    const ss = app.access.scope('s');
    const docs = Number(await app.db.value(`SELECT COUNT(DISTINCT d.staff_member_id) FROM staff_documents d JOIN staff_members s ON s.id = d.staff_member_id WHERE d.status = 'valid' AND d.expires_on <= ? AND s.status != 'inactive' AND ${ss.sql}
      AND NOT EXISTS (SELECT 1 FROM staff_documents n WHERE n.staff_member_id = d.staff_member_id AND n.doc_type = d.doc_type AND n.status = 'valid' AND COALESCE(n.expires_on,'9999') > d.expires_on)`, addDays(td, 30), ...ss.params) ?? 0);
    if (docs) todo.push(['file-badge', t('{n} staff with documents expired or expiring', { n: docs }), '/staff-documents', 'amber']);
    const ds = app.access.scope('d');
    const stopping = Number(await app.db.value(`SELECT COUNT(*) FROM assignments d WHERE d.status = 'active' AND d.auto_renew = 0 AND d.end_date BETWEEN ? AND ? AND ${ds.sql}`, td, addDays(td, 7), ...ds.params) ?? 0);
    if (stopping) todo.push(['calendar-x', t('{n} plans end this week', { n: stopping }), '/m/duties?status=active&auto_renew=0', 'amber']);
  }
  if (app.access.isOwner) {
    const last = (await app.env.FILES.list({ prefix: 'backups/', limit: 1000 })).objects.map((o) => o.uploaded.getTime()).sort((x, y) => y - x)[0];
    if (!last || Date.now() - last > 2 * 86400_000) todo.push(['database-backup', last ? t('Last backup is more than 2 days old') : t('No backup yet'), '/backups', 'red']);
  }
  const ds = sc('a');
  const noAtt = await app.db.all(
    `SELECT a.id, s.name AS staff_name, c.name AS client_name FROM assignments a JOIN staff_members s ON s.id = a.staff_member_id JOIN clients c ON c.id = a.client_id
     WHERE a.status = 'active' AND a.start_date <= ? AND NOT EXISTS (SELECT 1 FROM attendances x WHERE x.assignment_id = a.id AND x.date = ?) AND ${ds.sql} LIMIT 8`, td, td, ...ds.params,
  );
  const es = sc('e');
  const fups = await app.db.all(`SELECT * FROM enquiries e WHERE e.is_test = 0 AND e.follow_up_on <= ? AND e.status NOT IN ('converted','lost') AND ${es.sql} ORDER BY e.follow_up_on LIMIT 8`, td, ...es.params);
  const fb = app.access.fieldBranchIds();
  const field = fb.length ? await app.db.all(`SELECT last_seen_at FROM users WHERE role IN ('nurse','field_coordinator') AND is_active = 1 AND branch_id IN (SELECT value FROM json_each(?))`, JSON.stringify(fb)) : [];
  const live = field.filter((x) => liveStatus(x.last_seen_at) === 'live').length;

  // per-entity counts for the entity cards
  const entityStats = new Map<number, { duties: number; students: number }>();
  for (const e of app.access.entities) {
    entityStats.set(e.id, {
      duties: Number(await app.db.value(`SELECT COUNT(*) FROM assignments WHERE entity_id = ? AND status = 'active'`, e.id)),
      students: Number(await app.db.value(`SELECT COUNT(*) FROM admissions WHERE entity_id = ? AND status = 'active'`, e.id)),
    });
  }

  const a = app.access;
  const scopeName = a.scopeBranchId ? `${a.branchById(a.scopeBranchId)?.entity_code} · ${a.branchById(a.scopeBranchId)?.name}` : a.scopeEntityId ? a.entities.find((e) => e.id === a.scopeEntityId)?.name : t('All entities & branches');
  const h = istHour();
  const greet = h < 12 ? t('Good morning') : h < 17 ? t('Good afternoon') : t('Good evening');
  const coverage = k.duties ? Math.round((k.marked / k.duties) * 100) : 100;

  const quick: [string, string, string, boolean][] = [
    ['/m/enquiries/new', 'inbox', 'New enquiry', a.can('care') || a.can('reception')],
    ['/m/duties/new', 'calendar-plus', 'Assign duty', a.can('care')],
    ['/m/transactions/new', 'receipt-indian-rupee', 'Record entry', fin],
    ['/m/students/new', 'graduation-cap', 'Add student', a.can('academy')],
    ['/attendance-board', 'clipboard-check', 'Attendance board', a.can('care')],
  ];

  return page(app, t('Dashboard'), (
    <>
      <section class="relative mb-5 overflow-hidden rounded-2xl p-5 text-white shadow-lg sm:p-6" style="background:radial-gradient(600px 300px at 90% -20%,rgba(45,212,191,.35),transparent 60%),linear-gradient(120deg,#0b2a4a,#0f4c75)">
        <div class="relative flex flex-wrap items-center gap-4">
          <div class="min-w-0">
            <p class="text-sm text-sky-100/90">{dmy(td)} · {scopeName}</p>
            <h1 class="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">{greet}, {u.name.split(' ')[0]}</h1>
          </div>
          {app.can('live') ? (
            <a href="/live" class="ml-auto inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-sm ring-1 ring-white/20 backdrop-blur hover:bg-white/20">
              <span class="relative flex h-2.5 w-2.5"><span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300 opacity-75"></span><span class="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400"></span></span>
              {t('{live} of {all} field staff live', { live, all: field.length })}
            </a>
          ) : null}
        </div>
        <div class="relative mt-5 flex gap-2 overflow-x-auto pb-1">
          {quick.filter((q) => q[3]).map(([href, icon, text]) => (
            <a href={href} class="inline-flex shrink-0 items-center gap-2 rounded-xl bg-white/10 px-3.5 py-2 text-sm font-medium ring-1 ring-white/15 transition hover:bg-white hover:text-[#0b2a4a]"><i data-lucide={icon} class="h-4 w-4"></i>{t(text)}</a>
          ))}
        </div>
      </section>

      {pl && pl.entities.length > 1 ? (
        <div class="mb-5 grid gap-3 md:grid-cols-3">
          {pl.entities.map((e) => {
            const st = entityStats.get(e.entity.id) ?? { duties: 0, students: 0 };
            return (
              <form method="post" action="/scope" class="contents">
                <input type="hidden" name="entity_id" value={e.entity.id} /><input type="hidden" name="branch_id" value="" />
                <button class="card group relative overflow-hidden p-4 text-left transition hover:-translate-y-0.5 hover:shadow-md" title={t('Show only this entity')}>
                  <span class="absolute inset-y-0 left-0 w-1" style={`background:${e.entity.color}`}></span>
                  <div class="flex items-center gap-2.5">
                    <span class="grid h-9 w-9 place-items-center rounded-xl text-white" style={`background:${e.entity.color}`}><i data-lucide={ENTITY_ICON[e.entity.kind] ?? 'building-2'} class="h-4 w-4"></i></span>
                    <div class="min-w-0"><div class="truncate font-semibold text-slate-800">{e.entity.name}</div><div class="text-xs text-slate-500">{e.entity.kind === 'academy' ? t('{n} students in training', { n: st.students }) : t('{n} active duties', { n: st.duties })}</div></div>
                    <i data-lucide="arrow-up-right" class="ml-auto h-4 w-4 text-slate-300 transition group-hover:text-slate-500"></i>
                  </div>
                  <div class="mt-3 grid grid-cols-3 gap-2 text-xs text-slate-500">
                    <div>{t('Money in')}<b class="block text-sm text-emerald-700">{inr(e.incomeTotal)}</b></div>
                    <div>{t('Money out')}<b class="block text-sm text-rose-700">{inr(e.expenseTotal)}</b></div>
                    <div>{t('Net')}<b class={`block text-sm ${e.net < 0 ? 'text-rose-700' : 'text-slate-800'}`}>{inr(e.net)}</b></div>
                  </div>
                </button>
              </form>
            );
          })}
        </div>
      ) : null}

      <div class="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat icon="calendar-check" label="Active duties" value={k.duties} sub={t('{n} checked in today', { n: k.checkedIn })} href="/m/duties?status=active" tone="teal" />
        <Stat icon="user-check" label="Staff available" value={k.available} sub={t('of {n} active staff', { n: k.staff })} href="/m/staff?status=available" tone="blue" />
        <Stat icon="inbox" label="Enquiries today" value={k.enqToday} sub={t('{m} this month · {w} converted', { m: k.enqMonth, w: k.won })} href="/m/enquiries" />
        <Stat icon="alarm-clock" label="Follow-ups due" value={k.followups} sub={t('overdue or today')} href="/m/enquiries?due=1" tone={k.followups ? 'amber' : 'slate'} />
        <Stat icon="phone" label="Calls today" value={k.calls} sub={t('{n} missed', { n: k.missed })} href="/m/calls" />
        <Stat icon="message-square-warning" label="Open complaints" value={k.complaints} href="/m/reviews?status=open" tone={k.complaints ? 'red' : 'slate'} />
        {fin ? <>
          <Stat icon="indian-rupee" label="Received today" value={inr(k.receiptsToday)} href="/m/transactions" tone="green" />
          <Stat icon="file-warning" label="Client outstanding" value={inr(k.outstanding)} href="/m/invoices?outstanding=1" tone="red" />
          <Stat icon="wallet" label="Salaries due ≤ 7 days" value={inr(k.salaryDue)} href="/payroll" tone="amber" />
          <Stat icon="badge-check" label="Awaiting approval" value={k.drafts} sub={t('{n} field claims', { n: k.claims })} href="/finance/approvals" tone={k.drafts ? 'amber' : 'slate'} />
        </> : null}
        {a.can('academy') ? <>
          <Stat icon="graduation-cap" label="Students in training" value={k.students} href="/m/admissions?status=active" tone="blue" />
          <Stat icon="hourglass" label="Fees overdue" value={inr(k.feesOverdue)} href="/academy/fees" tone={k.feesOverdue ? 'red' : 'slate'} />
        </> : null}
      </div>
      {todo.length ? (
        <div class="mt-4 flex flex-wrap gap-2">
          {todo.map(([icon, text, href, tone]) => (
            <a href={href} class={`inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium ring-1 ${tone === 'red' ? 'bg-rose-50 text-rose-700 ring-rose-200' : 'bg-amber-50 text-amber-800 ring-amber-200'}`}><i data-lucide={icon} class="h-4 w-4"></i>{text}<i data-lucide="chevron-right" class="h-3.5 w-3.5 opacity-60"></i></a>
          ))}
        </div>
      ) : null}

      {a.can('care') ? (
        <div class="card mt-5 p-4">
          <div class="flex flex-wrap items-center gap-3">
            <i data-lucide="clipboard-check" class="h-5 w-5 text-teal-600"></i>
            <div><b class="text-slate-800">{t("Today's attendance")}</b><div class="text-xs text-slate-500">{t('{a} of {b} active duties marked', { a: k.marked, b: k.duties })}</div></div>
            <div class="ml-auto text-2xl font-bold text-slate-800">{coverage}%</div>
          </div>
          <div class="mt-3 h-2.5 overflow-hidden rounded-full bg-slate-100"><div class={`h-full rounded-full ${coverage >= 90 ? 'bg-emerald-500' : coverage >= 60 ? 'bg-amber-500' : 'bg-rose-500'}`} style={`width:${coverage}%`}></div></div>
        </div>
      ) : null}

      {pl && monthly ? (
        <div class="mt-5 grid gap-4 xl:grid-cols-3">
          <Card title="Income vs expense — last 6 months" icon="chart-column" cls="xl:col-span-2" right={<a href="/reports/profit-loss" class="text-teal-700">{t('Full P&L')} →</a>}>
            <div class="p-4"><canvas id="chartMonthly" height={110}></canvas></div>
          </Card>
          <Card title="This month's income by entity" icon="chart-pie">
            <div class="p-4">
              <div class="relative mx-auto h-[230px] max-w-[300px]"><canvas id="chartEntity"></canvas></div>
              <div class="mt-3 flex justify-between border-t border-slate-100 pt-2 text-sm"><span class="font-medium">{t('All combined')} · {t('Net')}</span><b class={pl.total.net < 0 ? 'text-rose-700' : ''}>{inr(pl.total.net)}</b></div>
            </div>
          </Card>
        </div>
      ) : null}

      <div class="mt-5 grid gap-4 xl:grid-cols-3">
        {branchRows.length ? (
          <Card title="Branches this month" icon="network" cls="overflow-hidden xl:col-span-2" right={<a href="/reports/branches" class="text-teal-700">{t('Compare')} →</a>}>
            <div class="overflow-x-auto">
              <table class="tbl tbl-cards w-full"><thead><tr><th>{t('Branch')}</th><th>{t('Duties')}</th><th>{t('Enquiries')}</th><th>{t('Income')}</th><th>{t('Expense')}</th><th>{t('Net')}</th><th>{t('Outstanding')}</th></tr></thead><tbody>
                {branchRows.map((b) => (
                  <tr><td><span class="text-xs text-slate-500">{b.branch.entity_code}</span> {b.branch.name}</td><td data-label={t('Duties')}>{b.activeDuties}</td><td data-label={t('Enquiries')}>{b.enquiries} <span class="text-xs text-slate-500">({t('{n} won', { n: b.converted })})</span></td>
                    <td data-label={t('Income')} class="text-emerald-700">{inr(b.income)}</td><td data-label={t('Expense')} class="text-rose-700">{inr(b.expense)}</td><td data-label={t('Net')} class="font-semibold">{inr(b.net)}</td><td data-label={t('Outstanding')}>{inr(b.outstanding)}</td></tr>
                ))}
              </tbody></table>
            </div>
          </Card>
        ) : null}
        <Card title="Alerts" icon="bell" right={<a href="/alerts" class="text-teal-700">{t('All')} →</a>}>
          <div class="divide-y divide-slate-100">
            {alerts.length ? alerts.map((x) => (
              <a href={`/alerts/${x.id}/open`} class="flex items-start gap-2.5 px-4 py-2.5 text-sm hover:bg-slate-50">
                <span class={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${x.level === 'critical' ? 'bg-rose-500' : x.level === 'warning' ? 'bg-amber-500' : 'bg-sky-500'}`}></span>
                <span class="min-w-0"><span class="block truncate text-slate-800">{x.title}</span><span class="text-xs text-slate-500">{ago(x.created_at)}</span></span>
              </a>
            )) : <p class="flex items-center gap-2 px-4 py-6 text-sm text-slate-500"><i data-lucide="circle-check" class="h-4 w-4 text-emerald-500"></i>{t('Nothing needs attention.')}</p>}
          </div>
        </Card>
      </div>

      <div class="mt-5 grid gap-4 lg:grid-cols-3">
        {cash.length ? (
          <Card title="Cash & bank (approved)" icon="landmark" right={<a href="/m/accounts" class="text-teal-700">{t('All')} →</a>}>
            <div class="divide-y divide-slate-100">
              {cash.slice(0, 10).map((x) => <a href={`/m/accounts/${x.a.id}`} class="flex justify-between gap-2 px-4 py-2 text-sm hover:bg-slate-50"><span class="min-w-0 truncate"><span class="text-xs text-slate-500">{x.a.entity_code}</span> {x.a.name}</span><b class={x.bal < 0 ? 'text-rose-700' : ''}>{inr(x.bal)}</b></a>)}
            </div>
          </Card>
        ) : null}
        {a.can('care') ? (
          <Card title="No attendance yet today" icon="user-x" right={<a href="/attendance-board" class="text-teal-700">{t('Board')} →</a>}>
            <div class="divide-y divide-slate-100">
              {noAtt.length ? noAtt.map((d) => <a href={`/m/duties/${d.id}`} class="block px-4 py-2 text-sm hover:bg-slate-50">{d.staff_name} <span class="text-slate-500">· {d.client_name}</span></a>) : <p class="flex items-center gap-2 px-4 py-6 text-sm text-slate-500"><i data-lucide="circle-check" class="h-4 w-4 text-emerald-500"></i>{t('All active duties have attendance for today.')}</p>}
            </div>
          </Card>
        ) : null}
        <Card title="Follow-ups due" icon="alarm-clock" right={<a href="/m/enquiries?due=1" class="text-teal-700">{t('All')} →</a>}>
          <div class="divide-y divide-slate-100">
            {fups.length ? fups.map((e) => <a href={`/m/enquiries/${e.id}`} class="flex items-center justify-between gap-2 px-4 py-2 text-sm hover:bg-slate-50"><span class="min-w-0 truncate">{e.name} <span class="text-slate-500">· {e.phone}</span></span><Badge v={e.follow_up_on < td ? 'overdue' : 'due'} /></a>) : <p class="flex items-center gap-2 px-4 py-6 text-sm text-slate-500"><i data-lucide="circle-check" class="h-4 w-4 text-emerald-500"></i>{t('No follow-ups pending.')}</p>}
          </div>
        </Card>
      </div>
    </>
  ), {
    head: monthly ? <script src="/vendor/chart.umd.min.js"></script> : undefined,
    scripts: monthly && pl ? raw(`<script>(function(){var dark=document.documentElement.classList.contains('dark');Chart.defaults.color=dark?'#8a9bb4':'#64748b';Chart.defaults.borderColor=dark?'#1f2b42':'#eef2f6';Chart.defaults.font.family=getComputedStyle(document.body).fontFamily;
var inr=function(v){return '₹'+Number(v).toLocaleString('en-IN')};
new Chart(document.getElementById('chartMonthly'),{type:'bar',data:{labels:${JSON.stringify(monthly.labels)},datasets:[{label:${JSON.stringify(t('Income'))},data:${JSON.stringify(monthly.inc)},backgroundColor:'#14b8a6',borderRadius:6,maxBarThickness:28},{label:${JSON.stringify(t('Expense'))},data:${JSON.stringify(monthly.exp)},backgroundColor:'#fb7185',borderRadius:6,maxBarThickness:28}]},options:{interaction:{mode:'index',intersect:false},plugins:{legend:{position:'bottom'},tooltip:{callbacks:{label:function(c){return c.dataset.label+': '+inr(c.raw)}}}},scales:{y:{ticks:{callback:inr}},x:{grid:{display:false}}}}});
new Chart(document.getElementById('chartEntity'),{type:'doughnut',data:{labels:${JSON.stringify(pl.entities.map((e) => e.entity.name))},datasets:[{data:${JSON.stringify(pl.entities.map((e) => Math.round(e.incomeTotal)))},backgroundColor:${JSON.stringify(pl.entities.map((e) => e.entity.color))},borderWidth:0}]},options:{maintainAspectRatio:false,cutout:'70%',plugins:{legend:{position:'bottom'},tooltip:{callbacks:{label:function(c){return c.label+': '+inr(c.raw)}}}}}});})();</script>`) : undefined,
  });
});

export default r;
