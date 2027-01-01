// Phone-first home for office staff and admins ("app" home): big tiles for the daily jobs, today's exceptions, and
// what needs a decision. Installed app (PWA / Android) opens here. Field staff, faculty and students go to their own homes.
import { featureForPath } from '../lib/permissions';
import { t } from '../i18n';
import { router, auth } from './_shared';
import { page } from '../lib/render';
import { homePath } from '../lib/auth';
import { addDays, dmy, label, today } from '../lib/util';
import { LIVE, missingCountSql } from '../lib/completeness';
import { autoPresent } from '../services/autopresent';
import { OVERLAP } from '../services/dutyrules';

import { myChecks } from '../services/homecheck';
import { HomeCheckCards } from '../views/homechecks';

const r = router();
const OFFICE = ['owner', 'entity_admin', 'branch_manager', 'finance', 'reception', 'care_coordinator'];

r.get('/app', auth, async (c) => {
  const app = c.get('app');
  const u = app.user!;
  if (!OFFICE.includes(u.role)) return c.redirect(homePath(u.role));
  const a = app.access, td = today();
  const ws = a.workspace;
  const care = !ws || ws.kind !== 'academy', acad = !ws || ws.kind === 'academy';
  const canCare = care && a.can('care'), fin = a.can('finance'), chk = a.can('finance.check');
  if (canCare) for (const e of a.entities) await autoPresent(app, { entityId: e.id });
  const s = a.scope('t'), sh = a.scope('t', { headOffice: true });
  const n = (sql: string, sc: { sql: string; params: any[] }, ...p: any[]) => app.db.value<number>(sql.replace('$S', sc.sql), ...p, ...sc.params).then((x) => Number(x ?? 0)).catch(() => 0);
  const [duties, absentToday, ending, toCheck, drafts, incomplete, away, endingRows] = await Promise.all([
    canCare ? n(`SELECT COUNT(*) FROM assignments t WHERE t.status = 'active' AND $S`, s) : 0,
    canCare ? n(`SELECT COUNT(*) FROM attendances x JOIN assignments t ON t.id = x.assignment_id WHERE x.date = ? AND x.status IN ('absent','leave') AND t.status = 'active' AND $S`, s, td) : 0,
    canCare ? n(`SELECT COUNT(*) FROM assignments t WHERE t.status = 'active' AND t.end_date BETWEEN ? AND ? AND $S`, s, td, addDays(td, 3)) : 0,
    chk ? n(`SELECT COUNT(*) FROM transactions t WHERE t.status IN ('draft','approved') AND t.office_checked_at IS NULL AND t.date >= ? AND $S`, sh, addDays(td, -30)) : 0,
    fin ? n(`SELECT COUNT(*) FROM transactions t WHERE t.status = 'draft' AND $S`, sh) : 0,
    canCare ? Promise.all([n(`SELECT (SELECT COUNT(*) FROM clients t WHERE ${LIVE.clients} AND (${missingCountSql('clients')}) > 0 AND $S)`, s), n(`SELECT COUNT(*) FROM staff_members t WHERE ${LIVE.staff} AND (${missingCountSql('staff')}) > 0 AND $S`, s)]).then(([x, y]) => x + y) : 0,
    canCare ? app.db.all<any>(`SELECT x.status, x.leave_reason, t.id, s.name AS staff_name, c.name AS client_name FROM attendances x JOIN assignments t ON t.id = x.assignment_id
      JOIN staff_members s ON s.id = t.staff_member_id JOIN clients c ON c.id = t.client_id WHERE x.date = ? AND x.status IN ('absent','leave','half_day') AND t.status = 'active' AND ${s.sql} ORDER BY s.name LIMIT 20`, td, ...s.params) : [],
    canCare ? app.db.all<any>(`SELECT t.id, t.end_date, t.auto_renew, s.name AS staff_name, c.name AS client_name FROM assignments t JOIN staff_members s ON s.id = t.staff_member_id JOIN clients c ON c.id = t.client_id
      WHERE t.status = 'active' AND t.end_date BETWEEN ? AND ? AND ${s.sql} ORDER BY t.end_date LIMIT 10`, td, addDays(td, 3), ...s.params) : [],
  ]);
  const apr = a.can('staff.approve') && care;
  const sum = (...xs: Promise<number>[]) => Promise.all(xs).then((v) => v.reduce((p, q) => p + q, 0));
  // every other counter in one more round trip (they used to run one after another)
  const [approvals, reports, mine, billsToVerify, clashes, applicants, msgRow, checks] = await Promise.all([
    apr ? sum(n(`SELECT (SELECT COUNT(*) FROM staff_members t WHERE t.approval = 'pending' AND $S)`, s), n(`SELECT COUNT(*) FROM work_logs t WHERE t.status = 'pending' AND $S`, s),
      n(`SELECT COUNT(*) FROM duty_applications x JOIN open_duties t ON t.id = x.open_duty_id WHERE x.status = 'applied' AND t.status = 'open' AND $S`, s)) : Promise.resolve(0),
    canCare ? sum(n(`SELECT (SELECT COUNT(*) FROM patient_visits t WHERE t.status = 'submitted' AND $S)`, s), n(`SELECT COUNT(*) FROM care_assessments t WHERE t.status = 'submitted' AND $S`, s)) : Promise.resolve(0),
    app.db.first<any>(`SELECT id FROM staff_members WHERE user_id = ? AND staff_type = 'internal' AND approval = 'approved'`, u.id),
    canCare || fin ? n(`SELECT COUNT(*) FROM staff_bills t WHERE t.status = 'reported' AND $S`, s) : Promise.resolve(0),
    canCare ? n(`SELECT (SELECT COUNT(*) FROM assignments t JOIN assignments b ON b.staff_member_id = t.staff_member_id AND b.status = 'active' AND b.id > t.id WHERE t.status = 'active' AND $S AND ${OVERLAP})`, s) : Promise.resolve(0),
    canCare ? n(`SELECT COUNT(*) FROM duty_applications x JOIN open_duties t ON t.id = x.open_duty_id WHERE x.status = 'applied' AND t.status = 'open' AND $S`, s) : Promise.resolve(0),
    canCare || fin ? app.db.first<any>(`SELECT (SELECT COUNT(*) FROM messages t WHERE t.status = 'pending' AND ${s.sql}) AS msgs,
      (SELECT COUNT(*) FROM client_reviews t WHERE t.status = 'open' AND ${s.sql}) AS low`, ...s.params, ...s.params).catch(() => null) : Promise.resolve(null),
    myChecks(app),
  ]);
  type Tile = [string, string, string, number | null, string]; // href, icon, label, badge, tone
  const tiles: Tile[] = [];
  if (canCare) tiles.push(['/attendance-board', 'clipboard-check', 'Attendance today', absentToday || null, 'amber'], ['/m/duties?status=active', 'calendar-check', 'Running duties', duties, 'teal'],
    ['/m/duties/new', 'calendar-plus', 'New duty', null, 'teal'], ['/match', 'user-search', 'Find a nurse', null, 'teal'],
    ['/m/clients', 'users', 'Clients', null, 'slate'], ['/m/staff', 'stethoscope', 'Staff / nurses', null, 'slate'], ['/complete-details', 'user-check', 'Complete details', incomplete || null, 'amber'],
    ['/care-reports', 'heart-pulse', 'Care reports', reports || null, 'amber'], ['/open-duties', 'briefcase-medical', 'Open duties', applicants || null, 'amber']);
  if (canCare && clashes) tiles.unshift(['/duty-review', 'copy-x', 'Duty review', clashes, 'amber']);
  if (canCare || fin) tiles.push(['/staff-bills', 'receipt', 'Staff bills', billsToVerify || null, 'amber']);
  if (apr) tiles.push(['/staff-approvals', 'user-round-check', 'Staff approvals', approvals || null, 'amber']);
  if (canCare || fin) {
    const row = msgRow;
    tiles.push(['/messages', 'send', 'Messages to send', Number(row?.msgs) || null, 'amber']);
    if (canCare) tiles.push(['/feedback', 'message-square-heart', 'Client feedback', Number(row?.low) || null, 'rose']);
  }
  if (apr) tiles.push(['/recruitment', 'user-plus', 'Recruitment', null, 'slate']);
  if (mine) tiles.push(['/worklog', 'clipboard-pen', 'My daily work', null, 'teal']);
  if (fin) tiles.push(['/m/transactions/new?direction=in', 'arrow-down-left', 'New receipt', null, 'emerald'], ['/m/transactions/new?direction=out', 'arrow-up-right', 'New payment', null, 'rose'],
    ['/m/transactions', 'receipt-indian-rupee', 'Day book', null, 'slate'], ['/finance/approvals', 'badge-check', 'Approvals', drafts || null, 'amber']);
  else if (a.can('finance.entry')) tiles.push(['/m/transactions/new?direction=in', 'arrow-down-left', 'New receipt', null, 'emerald'], ['/m/transactions/new?direction=out', 'arrow-up-right', 'New payment', null, 'rose'],
    ['/m/transactions', 'receipt-indian-rupee', 'Day book', null, 'slate']);
  if (chk) tiles.push(['/daybook-check', 'check-check', 'Office check', toCheck || null, 'amber']);
  if (acad && a.can('academy')) tiles.push(['/m/students', 'graduation-cap', 'Students', null, 'slate'], ['/m/admissions', 'clipboard-list', 'Admissions', null, 'slate']);
  tiles.push(['/search', 'search', 'Search', null, 'slate'], ['/alerts', 'bell', 'Alerts', null, 'slate']);
  const open = tiles.filter(([href]) => a.sees(featureForPath(href.split('?')[0]) ?? ''));
  const tone: Record<string, string> = { teal: 'bg-teal-50 text-teal-700', amber: 'bg-amber-50 text-amber-700', emerald: 'bg-emerald-50 text-emerald-700', rose: 'bg-rose-50 text-rose-700', slate: 'bg-slate-100 text-slate-600' };
  const hour = Number(new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(11, 13));
  const hello = hour < 12 ? t('Good morning') : hour < 17 ? t('Good afternoon') : t('Good evening');
  return page(app, 'Quick', (
    <div class="mx-auto max-w-3xl">
      <div class="mb-4">
        <div class="text-sm text-slate-500">{dmy(td)}{ws ? ` · ${ws.name}` : ''}</div>
        <h1 class="text-2xl font-semibold">{hello}, {u.name.split(' ')[0]}</h1>
      </div>
      <form method="get" action="/search" class="relative mb-4" role="search">
        <i data-lucide="search" class="pointer-events-none absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400"></i>
        <input name="q" class="inp !rounded-2xl !py-3 !pl-11 text-base" placeholder={t('Search name, phone, code…')} autocomplete="off" />
      </form>
      <div class="mb-5 grid grid-cols-3 gap-2 sm:grid-cols-4" data-no-qf>
        {open.map(([href, icon, lbl, badge, tn]) => (
          <a href={href} class="card relative flex flex-col items-center justify-center gap-2 px-2 py-4 text-center active:scale-[.98] hover:border-teal-300">
            <span class={`grid h-11 w-11 place-items-center rounded-2xl ${tone[tn]}`}><i data-lucide={icon} class="h-5 w-5"></i></span>
            <span class="text-[13px] font-medium leading-tight">{t(lbl)}</span>
            {badge ? <span class={`absolute right-2 top-2 min-w-[1.25rem] rounded-full px-1.5 text-center text-[11px] font-semibold ${tn === 'amber' ? 'bg-rose-600 text-white' : 'bg-teal-100 text-teal-800'}`}>{badge}</span> : null}
          </a>
        ))}
      </div>
      <HomeCheckCards checks={checks} />
      {canCare ? (
        <div class="space-y-4">
          <div class="card overflow-hidden" data-no-qf>
            <div class="flex items-center justify-between border-b border-slate-100 px-4 py-3"><span class="font-semibold">{t('Not working today')}</span>
              <span class="text-xs text-slate-500">{t('Everyone else is present by default')}</span></div>
            {away.length ? away.map((x) => (
              <a href={`/m/duties/${x.id}#leave`} class="flex items-center gap-3 border-b border-slate-50 px-4 py-2.5 last:border-0 hover:bg-slate-50">
                <span class={`rounded-full px-2 py-0.5 text-xs ${x.status === 'absent' ? 'bg-rose-100 text-rose-800' : x.status === 'leave' ? 'bg-slate-200' : 'bg-amber-100 text-amber-800'}`}>{t(label(x.status))}</span>
                <span class="min-w-0 flex-1"><span class="block truncate text-sm font-medium">{x.staff_name}</span><span class="block truncate text-xs text-slate-500">{x.client_name}{x.leave_reason ? ` · ${x.leave_reason}` : ''}</span></span>
              </a>)) : <div class="px-4 py-4 text-sm text-slate-500">{t('All staff on duty are present today.')}</div>}
            <a href="/attendance-board" class="block border-t border-slate-100 px-4 py-2.5 text-center text-sm font-medium text-teal-700">{t('Mark absent / leave')} →</a>
          </div>
          {endingRows.length ? (
            <div class="card overflow-hidden" data-no-qf>
              <div class="border-b border-slate-100 px-4 py-3 font-semibold">{t('Duties ending in the next 3 days')} · {ending}</div>
              {endingRows.map((x) => (
                <a href={`/m/duties/${x.id}`} class="flex items-center gap-3 border-b border-slate-50 px-4 py-2.5 last:border-0 hover:bg-slate-50">
                  <span class="min-w-0 flex-1"><span class="block truncate text-sm font-medium">{x.client_name}</span><span class="block truncate text-xs text-slate-500">{x.staff_name}</span></span>
                  <span class="whitespace-nowrap text-xs text-slate-500">{dmy(x.end_date)}</span>
                </a>))}
            </div>) : null}
        </div>) : null}
      <p class="mt-6 text-center text-xs text-slate-400"><a href="/" class="underline">{t('Open the full dashboard')}</a></p>
    </div>
  ));
});

export default r;
