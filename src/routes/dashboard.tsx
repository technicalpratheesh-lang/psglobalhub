// Owner / manager home: greeting + quick actions, one card per entity, KPIs, today's progress, charts and attention lists.
import { OVERLAP } from '../services/dutyrules';
import { LIVE, missingCountSql } from '../lib/completeness';
import { raw } from 'hono/html';
import { router, auth } from './_shared';
import { page } from '../lib/render';
import { homePath } from '../lib/auth';
import { addDays, ago, dmy, inr, istHour, monthStart, today } from '../lib/util';
import { Badge, Card, Stat } from '../views/ui';
import * as Reports from '../services/reports';
import { accountBalances } from '../services/ledger';
import { liveStatus } from '../services/field';
import { t } from '../i18n';
import { ALL_CATEGORIES } from '../lib/config';
import { shows } from '../lib/menu';

const PALETTE = ['#14b8a6', '#3b82f6', '#a855f7', '#f59e0b', '#ef4444', '#10b981', '#6366f1', '#ec4899'];

import { myChecks } from '../services/homecheck';
import { HomeCheckCards } from '../views/homechecks';

const r = router();


r.get('/', auth, async (c) => {
  const app = c.get('app');
  const u = app.user!;
  if (!['owner', 'entity_admin', 'branch_manager', 'finance', 'reception', 'care_coordinator'].includes(u.role)) return c.redirect(homePath(u.role));
  const td = today();
  const ms = monthStart();
  const sc = (alias: string, opts: any = {}) => app.access.scope(alias, opts);
  const fromSql = (from: string) => (from.includes(' ') ? from : `${from} t`);
  // money figures are for the owner, admin, managers and accounts only — never for other staff logins
  const money = ['owner', 'entity_admin', 'branch_manager', 'finance'].includes(u.role) && app.access.sees('money_dashboard');
  const fin = money && app.can('finance');
  const reports = money && app.can('reports');
  const ws = app.access.workspace;
  const care = !ws || ws.kind !== 'academy';   // Tata Home Nursing / DearCare Services
  const acad = !ws || ws.kind === 'academy';   // DearCare Academy

  // Every headline number in ONE query (each with its own scope), then the lists below all requested together.
  // One page = few round trips to the database, so switching business opens fast.
  const parts: [string, string, any[]][] = [];
  const cnt = (key: string, from: string, where: string, opts: any = {}, ...p: any[]) => {
    const s = sc('t', opts);
    parts.push([key, `(SELECT COUNT(*) FROM ${fromSql(from)} WHERE ${where} AND ${s.sql})`, [...p, ...s.params]]);
  };
  const tot = (key: string, from: string, expr: string, where: string, opts: any = {}, ...p: any[]) => {
    const s = sc('t', opts);
    parts.push([key, `(SELECT COALESCE(SUM(${expr}),0) FROM ${fromSql(from)} WHERE ${where} AND ${s.sql})`, [...p, ...s.params]]);
  };
  cnt('enqToday', 'enquiries', `t.is_test = 0 AND t.created_at >= ? AND t.created_at < date(?, '+1 day')`, {}, td, td);
  cnt('enqMonth', 'enquiries', `t.is_test = 0 AND t.created_at >= ?`, {}, ms);
  cnt('won', 'enquiries', `t.is_test = 0 AND t.created_at >= ? AND t.status = 'converted'`, {}, ms);
  cnt('followups', 'enquiries', `t.is_test = 0 AND t.follow_up_on <= ? AND t.status NOT IN ('converted','lost')`, {}, td);
  cnt('calls', 'call_logs', `date(t.called_at) = ?`, {}, td);
  cnt('missed', 'call_logs', `date(t.called_at) = ? AND t.direction = 'missed'`, {}, td);
  cnt('claims', 'field_visits', `t.status = 'submitted'`);
  if (care) {
    cnt('duties', 'assignments', `t.status = 'active'`);
    cnt('checkedIn', 'attendances x JOIN assignments t ON t.id = x.assignment_id', `t.status = 'active' AND x.date = ? AND x.check_in_at IS NOT NULL`, {}, td);
    cnt('marked', 'attendances x JOIN assignments t ON t.id = x.assignment_id', `t.status = 'active' AND x.date = ?`, {}, td);
    cnt('available', 'staff_members', `t.status = 'available'`);
    cnt('staff', 'staff_members', `t.status != 'inactive'`);
    cnt('complaints', 'client_reviews', `t.status = 'open'`);
    if (app.can('care')) {
      cnt('docs', `staff_documents d JOIN staff_members t ON t.id = d.staff_member_id`, `d.status = 'valid' AND d.expires_on <= ? AND t.status != 'inactive'
        AND NOT EXISTS (SELECT 1 FROM staff_documents n WHERE n.staff_member_id = d.staff_member_id AND n.doc_type = d.doc_type AND n.status = 'valid' AND COALESCE(n.expires_on,'9999') > d.expires_on)`, {}, addDays(td, 30));
      cnt('stopping', 'assignments', `t.status = 'active' AND t.auto_renew = 0 AND t.end_date BETWEEN ? AND ?`, {}, td, addDays(td, 7));
      cnt('incClients', 'clients', `${LIVE.clients} AND (${missingCountSql('clients')}) > 0`);
      cnt('incStaff', 'staff_members', `${LIVE.staff} AND (${missingCountSql('staff')}) > 0`);
    }
  }
  if (fin) {
    if (care) tot('outstanding', 'invoices', 't.amount - t.paid_amount', `t.status IN ('issued','partly_paid')`);
    tot('salaryDue', 'salaries', 't.net', `t.status IN ('draft','approved') AND t.due_on <= ?`, { headOffice: true }, addDays(td, 7));
    cnt('drafts', 'transactions', `t.status = 'draft'`);
    tot('receiptsToday', 'transactions', 't.amount', `t.status = 'approved' AND t.direction = 'in' AND t.date = ?`, { headOffice: true }, td);
  }
  if (acad) {
    cnt('students', 'admissions', `t.status = 'active'`);
    cnt('admMonth', 'admissions', `t.created_at >= ?`, {}, ms);
    if (money) tot('feesOverdue', 'fee_installments i JOIN admissions t ON t.id = i.admission_id', 'i.amount - i.paid', `i.status IN ('due','partly_paid') AND i.due_on < ?`, {}, td);
    cnt('certs', 'certificates', `t.status = 'draft'`, { hasBranch: false });
  }
  const kpiQ = app.db.first<Record<string, number>>(`SELECT ${parts.map(([key, sql]) => `${sql} AS ${key}`).join(', ')}`, ...parts.flatMap(([, , p]) => p));

  const acS = sc('t', { hasBranch: false });
  const as = app.alertScope();
  const ds = sc('a');
  const es = sc('e');
  const fb = app.access.fieldBranchIds();
  const bs = sc('b');
  const fs = sc('a');
  const academyLists = acad && app.can('academy');
  // started now, awaited further down: they run alongside the queries below instead of after them
  const cs = app.access.scope('t');
  const xP = care && app.can('care') ? app.db.first<any>(`SELECT
      (SELECT COUNT(*) FROM staff_members t WHERE t.approval = 'pending' AND ${cs.sql}) AS su,
      (SELECT COUNT(*) FROM work_logs t WHERE t.status = 'pending' AND ${cs.sql}) AS wl,
      (SELECT COUNT(*) FROM duty_applications x JOIN open_duties t ON t.id = x.open_duty_id WHERE x.status = 'applied' AND t.status = 'open' AND ${cs.sql}) AS da,
      (SELECT COUNT(*) FROM patient_visits t WHERE t.status = 'submitted' AND ${cs.sql}) + (SELECT COUNT(*) FROM care_assessments t WHERE t.status = 'submitted' AND ${cs.sql}) AS cr,
      (SELECT COUNT(*) FROM staff_bills t WHERE t.status = 'reported' AND ${cs.sql}) AS bv,
      (SELECT COUNT(*) FROM assignments t JOIN assignments b ON b.staff_member_id = t.staff_member_id AND b.status = 'active' AND b.id > t.id
         WHERE t.status = 'active' AND ${cs.sql} AND ${OVERLAP}) + (SELECT COUNT(*) FROM assignments t JOIN assignments b ON b.client_id = t.client_id AND b.status = 'active' AND b.id > t.id
         AND b.staff_member_id != t.staff_member_id AND t.position IS NULL AND b.position IS NULL WHERE t.status = 'active' AND ${cs.sql} AND ${OVERLAP}) AS clash`, ...cs.params, ...cs.params, ...cs.params, ...cs.params, ...cs.params, ...cs.params, ...cs.params, ...cs.params) : Promise.resolve(null);
  const checksP = myChecks(app);
  const [kRow, pl, monthly, branchRows, accounts, alerts, lastBackup, noAtt, fups, field, batches, feesSoon] = await Promise.all([
    kpiQ,
    reports && app.access.sees('pl') ? Reports.pl(app, ms, td) : null,
    reports && app.access.sees('pl') ? Reports.monthly(app, 6) : null,
    reports && app.access.sees('branches_report') ? Reports.branches(app, ms, td) : [],
    fin ? app.db.all(`SELECT t.*, e.code AS entity_code FROM accounts t JOIN entities e ON e.id = t.entity_id WHERE t.active = 1 AND ${acS.sql} ORDER BY t.entity_id, t.name`, ...acS.params) : [],
    app.db.all(`SELECT * FROM alerts a WHERE a.read_at IS NULL AND a.created_at >= datetime('now', '-60 days') AND ${as.sql} ORDER BY a.created_at DESC LIMIT 7`, ...as.params),
    app.access.isOwner ? app.env.FILES.list({ prefix: 'backups/', limit: 1000 }).then((l) => l.objects.map((o) => o.uploaded.getTime()).sort((x, y) => y - x)[0]).catch(() => Date.now()) : Promise.resolve(Date.now()),
    care && app.can('care') ? app.db.all(
      `SELECT a.id, s.name AS staff_name, c.name AS client_name FROM assignments a JOIN staff_members s ON s.id = a.staff_member_id JOIN clients c ON c.id = a.client_id
       WHERE a.status = 'active' AND a.start_date <= ? AND NOT EXISTS (SELECT 1 FROM attendances x WHERE x.assignment_id = a.id AND x.date = ?) AND ${ds.sql} LIMIT 8`, td, td, ...ds.params) : [],
    app.db.all(`SELECT * FROM enquiries e WHERE e.is_test = 0 AND e.follow_up_on <= ? AND e.status NOT IN ('converted','lost') AND ${es.sql} ORDER BY e.follow_up_on LIMIT 8`, td, ...es.params),
    care && fb.length ? app.db.all(`SELECT last_seen_at FROM users WHERE role IN ('nurse','staff','field_coordinator') AND is_active = 1 AND branch_id IN (SELECT value FROM json_each(?))`, JSON.stringify(fb)) : [],
    academyLists ? app.db.all(
      `SELECT b.id, b.batch_code, b.start_date, b.end_date, c.name AS course, (SELECT COUNT(*) FROM admissions x WHERE x.batch_id = b.id AND x.status = 'active') AS n
       FROM batches b JOIN courses c ON c.id = b.course_id WHERE b.status IN ('running','planned') AND ${bs.sql} ORDER BY b.start_date LIMIT 8`, ...bs.params) : [],
    academyLists ? app.db.all(
      `SELECT i.*, s.name AS student, a.id AS adm FROM fee_installments i JOIN admissions a ON a.id = i.admission_id JOIN students s ON s.id = a.student_id
       WHERE i.status IN ('due','partly_paid') AND i.due_on <= ? AND a.status != 'dropped' AND ${fs.sql} ORDER BY i.due_on LIMIT 8`, addDays(td, 7), ...fs.params) : [],
  ]);
  const k: Record<string, number> = new Proxy({ ...(kRow ?? {}) }, { get: (o, key: string) => Number((o as any)[key] ?? 0) });
  const bal = fin ? await accountBalances(app, accounts.map((x: any) => x.id)) : new Map<number, number>();
  const cash = accounts.map((a: any) => ({ a, bal: bal.get(a.id) ?? 0 }));
  const live = field.filter((x: any) => liveStatus(x.last_seen_at) === 'live').length;
  const admMonth = k.admMonth;
  // owner checklist: things that need a decision, each linking to its tool
  const todo: [string, string, string, string][] = []; // [icon, text, href, tone]
  if (k.docs) todo.push(['file-badge', t('Staff documents expired or expiring: {n}', { n: k.docs }), '/staff-documents', 'amber']);
  if (k.incClients || k.incStaff) todo.push(['user-check', t('Profiles with missing details: {c} clients, {s} staff', { c: k.incClients ?? 0, s: k.incStaff ?? 0 }), `/complete-details?type=${k.incClients ? 'clients' : 'staff'}`, 'amber']);
  if (care && app.can('care')) {
    // staff approvals, care reports, staff bills: one query
    const x = (await xP)!;
    if (app.can('staff.approve') && (x.su || x.wl || x.da)) todo.push(['user-round-check', t('Staff approvals: {a} sign-ups, {b} duty applications, {c} work entries', { a: x.su, b: x.da, c: x.wl }), '/staff-approvals', 'amber']);
    if (x.clash) todo.push(['copy-x', t('Clashing duties to sort out: {n}', { n: x.clash }), '/duty-review', 'red']);
    if (x.bv) todo.push(['receipt', t('Staff bills paid — verify the money arrived: {n}', { n: x.bv }), '/staff-bills?status=reported', 'amber']);
    if (x.cr) todo.push(['heart-pulse', t('Care reports to review: {n}', { n: x.cr }), '/care-reports', 'amber']);
  }
  if (k.stopping) todo.push(['calendar-x', t('Plans ending this week: {n}', { n: k.stopping }), '/m/duties?status=active&auto_renew=0', 'amber']);
  if (app.access.isOwner && (!lastBackup || Date.now() - lastBackup > 2 * 86400_000)) todo.push(['database-backup', lastBackup ? t('Last backup is more than 2 days old') : t('No backup yet'), '/backups', 'red']);

  const a = app.access;
  const scopeName = [ws?.name, a.scopeBranchId ? a.branchById(a.scopeBranchId)?.name : a.branches.length > 1 ? t('All branches') : null].filter(Boolean).join(' · ');
  const col = ws?.color ?? '#0f4c75';
  const h = istHour();
  const greet = h < 12 ? t('Good morning') : h < 17 ? t('Good afternoon') : t('Good evening');
  const coverage = k.duties ? Math.round((k.marked / k.duties) * 100) : 100;
  const inc = (pl?.entities[0]?.income ?? []).slice().sort((x, y) => y[1] - x[1]).slice(0, 8);

  const on = (key: string) => shows(a, key);
  const quick: [string, string, string, boolean][] = [
    ['/m/enquiries/new', 'inbox', 'New enquiry', on('enquiries') || on('enquiries_acad')],
    ['/m/duties/new', 'calendar-plus', 'Assign duty', on('duties')],
    ['/match', 'user-search', 'Find a nurse', on('match')],
    ['/m/students/new', 'graduation-cap', 'Add student', on('students')],
    ['/m/admissions/new', 'clipboard-list', 'New admission', on('admissions')],
    ['/m/transactions/new', 'receipt-indian-rupee', 'Record entry', on('daybook')],
    ['/punch', 'map-pin', 'Mark my attendance', on('punch')],
    ['/attendance-board', 'clipboard-check', 'Attendance board', on('attendance')],
    ['/academy/fees', 'indian-rupee', 'Fees due', on('fees_due')],
  ];

  const checks = await checksP;
  return page(app, t('Dashboard'), (
    <>
      <HomeCheckCards checks={checks} />
      <section class="relative mb-5 overflow-hidden rounded-2xl p-5 text-white shadow-lg sm:p-6" style={`background:radial-gradient(600px 300px at 90% -20%,rgba(255,255,255,.18),transparent 60%),linear-gradient(120deg,#0b2a4a,${col})`}>
        <div class="relative flex flex-wrap items-center gap-4">
          <div class="min-w-0">
            <p class="text-sm text-white/80">{dmy(td)} · {greet}, {u.name.split(' ')[0]}</p>
            <h1 class="mt-1 text-2xl font-bold tracking-tight sm:text-3xl">{scopeName || t('Dashboard')}</h1>
          </div>
          {care && shows(app.access, 'live') ? (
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

      <div class="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {care ? <>
          <Stat icon="calendar-check" label="Active duties" value={k.duties} sub={t('{n} checked in today', { n: k.checkedIn })} href="/m/duties?status=active" tone="teal" />
          <Stat icon="user-check" label="Staff available" value={k.available} sub={t('of {n} active staff', { n: k.staff })} href="/m/staff?status=available" tone="blue" />
        </> : null}
        {acad && a.can('academy') ? <>
          <Stat icon="graduation-cap" label="Students in training" value={k.students} sub={t('{n} admissions this month', { n: admMonth })} href="/m/admissions?status=active" tone="blue" />
          {money ? <Stat icon="hourglass" label="Fees overdue" value={inr(k.feesOverdue)} href="/academy/fees" tone={k.feesOverdue ? 'red' : 'slate'} /> : null}
          <Stat icon="award" label="Certificates to issue" value={k.certs} href="/finance/approvals" tone={k.certs ? 'amber' : 'slate'} />
        </> : null}
        <Stat icon="inbox" label="Enquiries today" value={k.enqToday} sub={t('{m} this month · {w} converted', { m: k.enqMonth, w: k.won })} href="/m/enquiries" />
        <Stat icon="alarm-clock" label="Follow-ups due" value={k.followups} sub={t('overdue or today')} href="/m/enquiries?due=1" tone={k.followups ? 'amber' : 'slate'} />
        <Stat icon="phone" label="Calls today" value={k.calls} sub={t('{n} missed', { n: k.missed })} href="/m/calls" />
        {care ? <Stat icon="message-square-warning" label="Open complaints" value={k.complaints} href="/m/reviews?status=open" tone={k.complaints ? 'red' : 'slate'} /> : null}
        {fin ? <>
          <Stat icon="indian-rupee" label="Received today" value={inr(k.receiptsToday)} href="/m/transactions" tone="green" />
          {care ? <Stat icon="file-warning" label="Client outstanding" value={inr(k.outstanding)} href="/m/invoices?outstanding=1" tone="red" /> : null}
          <Stat icon="wallet" label="Salaries due ≤ 7 days" value={inr(k.salaryDue)} href="/payroll" tone="amber" />
          <Stat icon="badge-check" label="Awaiting approval" value={k.drafts} sub={t('{n} field claims', { n: k.claims })} href="/finance/approvals" tone={k.drafts ? 'amber' : 'slate'} />
        </> : null}
      </div>
      {todo.length ? (
        <div class="mt-4 flex flex-wrap gap-2">
          {todo.map(([icon, text, href, tone]) => (
            <a href={href} class={`inline-flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium ring-1 ${tone === 'red' ? 'bg-rose-50 text-rose-700 ring-rose-200' : 'bg-amber-50 text-amber-800 ring-amber-200'}`}><i data-lucide={icon} class="h-4 w-4"></i>{text}<i data-lucide="chevron-right" class="h-3.5 w-3.5 opacity-60"></i></a>
          ))}
        </div>
      ) : null}

      {care && a.can('care') && k.duties ? (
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
          <Card title="This month's income by category" icon="chart-pie">
            <div class="p-4">
              {(pl.entities[0]?.income.length ?? 0) ? <div class="relative mx-auto h-[230px] max-w-[300px]"><canvas id="chartEntity"></canvas></div> : <p class="py-16 text-center text-sm text-slate-500">{t('No income recorded this month yet.')}</p>}
              <div class="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-2 text-xs text-slate-500">
                <div>{t('Money in')}<b class="block text-sm text-emerald-700">{inr(pl.total.income)}</b></div>
                <div>{t('Money out')}<b class="block text-sm text-rose-700">{inr(pl.total.expense)}</b></div>
                <div>{t('Net')}<b class={`block text-sm ${pl.total.net < 0 ? 'text-rose-700' : 'text-slate-800'}`}>{inr(pl.total.net)}</b></div>
              </div>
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
                  <tr><td>{b.branch.name}</td><td data-label={t('Duties')}>{b.activeDuties}</td><td data-label={t('Enquiries')}>{b.enquiries} <span class="text-xs text-slate-500">({t('{n} won', { n: b.converted })})</span></td>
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
              {cash.slice(0, 10).map((x) => <a href={`/m/accounts/${x.a.id}`} class="flex justify-between gap-2 px-4 py-2 text-sm hover:bg-slate-50"><span class="min-w-0 truncate">{x.a.name}</span><b class={x.bal < 0 ? 'text-rose-700' : ''}>{inr(x.bal)}</b></a>)}
            </div>
          </Card>
        ) : null}
        {care && a.can('care') ? (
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

      {acad && app.can('academy') ? (
        <div class="mt-5 grid gap-4 lg:grid-cols-2">
          <Card title="Batches running and upcoming" icon="layers" right={<a href="/m/batches" class="text-teal-700">{t('All')} →</a>}>
            <div class="divide-y divide-slate-100">
              {batches.length ? batches.map((b) => <a href={`/m/batches/${b.id}`} class="flex items-center justify-between gap-2 px-4 py-2 text-sm hover:bg-slate-50"><span class="min-w-0 truncate"><b>{b.batch_code}</b> <span class="text-slate-500">· {b.course}</span></span><span class="whitespace-nowrap text-xs text-slate-500">{t('{n} students', { n: b.n })} · {dmy(b.start_date)}</span></a>)
                : <p class="px-4 py-6 text-sm text-slate-500">{t('No batches running.')}</p>}
            </div>
          </Card>
          <Card title="Fees due this week" icon="indian-rupee" right={<a href="/academy/fees" class="text-teal-700">{t('All')} →</a>}>
            <div class="divide-y divide-slate-100">
              {feesSoon.length ? feesSoon.map((f) => <a href={`/m/admissions/${f.adm}`} class="flex items-center justify-between gap-2 px-4 py-2 text-sm hover:bg-slate-50"><span class="min-w-0 truncate">{f.student}</span><span class="whitespace-nowrap">{money ? <b>{inr(Number(f.amount) - Number(f.paid))}</b> : null} <span class={`text-xs ${f.due_on < td ? 'text-rose-600' : 'text-slate-500'}`}>{dmy(f.due_on)}</span></span></a>)
                : <p class="flex items-center gap-2 px-4 py-6 text-sm text-slate-500"><i data-lucide="circle-check" class="h-4 w-4 text-emerald-500"></i>{t('No fees due this week.')}</p>}
            </div>
          </Card>
        </div>
      ) : null}
    </>
  ), {
    head: monthly ? <script src="/vendor/chart.umd.min.js"></script> : undefined,
    scripts: monthly && pl ? raw(`<script>(function(){var dark=document.documentElement.classList.contains('dark');Chart.defaults.color=dark?'#8a9bb4':'#64748b';Chart.defaults.borderColor=dark?'#1f2b42':'#eef2f6';Chart.defaults.font.family=getComputedStyle(document.body).fontFamily;
var inr=function(v){return '₹'+Number(v).toLocaleString('en-IN')};
new Chart(document.getElementById('chartMonthly'),{type:'bar',data:{labels:${JSON.stringify(monthly.labels)},datasets:[{label:${JSON.stringify(t('Income'))},data:${JSON.stringify(monthly.inc)},backgroundColor:'#14b8a6',borderRadius:6,maxBarThickness:28},{label:${JSON.stringify(t('Expense'))},data:${JSON.stringify(monthly.exp)},backgroundColor:'#fb7185',borderRadius:6,maxBarThickness:28}]},options:{interaction:{mode:'index',intersect:false},plugins:{legend:{position:'bottom'},tooltip:{callbacks:{label:function(c){return c.dataset.label+': '+inr(c.raw)}}}},scales:{y:{ticks:{callback:inr}},x:{grid:{display:false}}}}});
var ce=document.getElementById('chartEntity');if(ce)new Chart(ce,{type:'doughnut',data:{labels:${JSON.stringify(inc.map(([k2]) => t(ALL_CATEGORIES[k2] ?? k2)))},datasets:[{data:${JSON.stringify(inc.map(([, v]) => Math.round(v)))},backgroundColor:${JSON.stringify(PALETTE.slice(0, inc.length))},borderWidth:0}]},options:{maintainAspectRatio:false,cutout:'70%',plugins:{legend:{position:'bottom'},tooltip:{callbacks:{label:function(c){return c.label+': '+inr(c.raw)}}}}}});})();</script>`) : undefined,
  });
});

export default r;
