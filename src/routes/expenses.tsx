// Finance → Expenses: daily expenses by group (office, staff food, travel, donations, other, staff payments) with
// other-entity / external payments and bank transfers shown separately (not counted as expense). Filters, day-by-day
// summary, CSV / print, and a one-time Reclassify screen for old entries filed under "Office expense".
import { router, need, form } from './_shared';
import { page } from '../lib/render';
import { UserError } from '../lib/app';
import { ALL_CATEGORIES, EXPENSE_GROUPS } from '../lib/config';
import { addDays, dmy, inr, label, monthStart, round2, today } from '../lib/util';
import { Badge, Card, Empty } from '../views/ui';
import { bumpLedger } from '../lib/cache';
import { t } from '../i18n';

const r = router();
const ALL_OUT = EXPENSE_GROUPS.flatMap((g) => g.cats);
const groupOf = (cat: string) => EXPENSE_GROUPS.find((g) => g.cats.includes(cat)) ?? EXPENSE_GROUPS.find((g) => g.key === 'other')!;

function range(q: (k: string) => string | undefined): [string, string, string] {
  const t0 = today(), p = q('p') ?? '';
  if (p === 'yesterday') return [addDays(t0, -1), addDays(t0, -1), p];
  if (p === 'week') return [addDays(t0, -6), t0, p];
  if (p === 'month') return [monthStart(t0), t0, p];
  const from = /^\d{4}-\d{2}-\d{2}$/.test(q('from') ?? '') ? q('from')! : t0, to = /^\d{4}-\d{2}-\d{2}$/.test(q('to') ?? '') ? q('to')! : from;
  return from <= to ? [from, to, q('from') ? 'custom' : 'today'] : [to, from, 'custom'];
}

r.get('/expenses', need('finance'), async (c) => {
  const app = c.get('app');
  const q = (k: string) => c.req.query(k);
  const [from, to, preset] = range(q);
  const group = EXPENSE_GROUPS.find((g) => g.key === q('g'))?.key ?? '';
  const staffOn = q('staff') === '1' || group === 'staff';
  const status = ['approved', 'draft', 'all'].includes(q('status') ?? '') ? q('status')! : 'all';
  const s = app.access.scope('t', { headOffice: true });
  const where: string[] = [`t.direction = 'out'`, `t.date BETWEEN ? AND ?`, s.sql, status === 'all' ? `t.status IN ('approved','draft')` : `t.status = '${status}'`];
  const params: any[] = [from, to, ...s.params];
  if (q('account')) { where.push('t.account_id = ?'); params.push(Number(q('account'))); }
  if (q('mode')) { where.push('t.mode = ?'); params.push(q('mode')); }
  if (q('q')) { where.push(`(t.party_name LIKE ? OR t.description LIKE ? OR t.voucher_no LIKE ? OR t.paid_for LIKE ?)`); const like = `%${q('q')}%`; params.push(like, like, like, like); }
  const [rows, byDay, accounts, prev] = await Promise.all([
    app.db.all<any>(`SELECT t.*, a.name AS account_name, a.type AS account_type, u.name AS creator_name FROM transactions t JOIN accounts a ON a.id = t.account_id LEFT JOIN users u ON u.id = t.created_by
      WHERE ${where.join(' AND ')} ORDER BY t.date DESC, t.id DESC LIMIT 1000`, ...params),
    app.db.all<any>(`SELECT t.date, t.category, SUM(t.amount) AS v FROM transactions t WHERE ${where.join(' AND ')} GROUP BY t.date, t.category`, ...params),
    app.db.all<any>(`SELECT id, name FROM accounts WHERE active = 1 AND entity_id IN (${app.access.entityIds().map(() => '?').join(',') || 'NULL'}) ORDER BY name`, ...app.access.entityIds()),
    // the previous period of the same length, for comparison
    app.db.value<number>(`SELECT COALESCE(SUM(t.amount), 0) FROM transactions t WHERE t.direction = 'out' AND t.status IN ('approved','draft') AND t.date BETWEEN ? AND ? AND ${s.sql}
      AND t.category IN (${EXPENSE_GROUPS.filter((g) => g.counted && !g.staff).flatMap((g) => g.cats).map((x) => `'${x}'`).join(',')})`,
      addDays(from, -(Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1)), addDays(from, -1), ...s.params),
  ]);
  const inGroup = (x: any, g: string) => groupOf(x.category).key === g;
  const counts = (g: (typeof EXPENSE_GROUPS)[number]) => g.counted && (!g.staff || staffOn);
  const tot = Object.fromEntries(EXPENSE_GROUPS.map((g) => [g.key, round2(rows.filter((x) => inGroup(x, g.key)).reduce((a, x) => a + Number(x.amount), 0))]));
  const expenseRows = rows.filter((x) => counts(groupOf(x.category)));
  const total = round2(expenseRows.reduce((a, x) => a + Number(x.amount), 0));
  const proofs = new Map<number, string | null>();
  for (const x of expenseRows) if (x.attachment_key) proofs.set(x.id, await app.fileUrl(x.attachment_key));
  const cash = round2(expenseRows.filter((x) => x.account_type === 'cash' || x.mode === 'cash').reduce((a, x) => a + Number(x.amount), 0));
  const drafts = rows.filter((x) => x.status === 'draft');
  const list = rows.filter((x) => (group ? inGroup(x, group) : groupOf(x.category).key !== 'staff' || staffOn));
  const qs = (over: Record<string, string | null>) => { const u = new URLSearchParams(c.req.query() as any); for (const [k, v] of Object.entries(over)) { if (v === null) u.delete(k); else u.set(k, v); } return `?${u}`; };

  if (q('format') === 'csv') {
    const esc = (v: any) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = [['Date', 'Voucher', 'Group', 'Category', 'Paid to', 'Paid for', 'Amount', 'Account', 'Mode', 'Reference', 'Status', 'Narration', 'Entered by'].join(','),
      ...list.map((x) => [x.date, x.voucher_no, groupOf(x.category).label, ALL_CATEGORIES[x.category] ?? x.category, x.party_name, x.paid_for, Number(x.amount).toFixed(2), x.account_name, x.mode, x.reference, x.status, x.description, x.creator_name].map(esc).join(','))].join('\n');
    return c.body('\uFEFF' + csv, 200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="expenses-${from}-to-${to}.csv"` });
  }
  const days = [...new Set(byDay.map((x) => x.date))].sort().reverse();
  const dayGroup = (d: string, g: string) => round2(byDay.filter((x) => x.date === d && groupOf(x.category).key === g).reduce((a, x) => a + Number(x.v), 0));
  const showGroups = EXPENSE_GROUPS.filter((g) => !g.staff || staffOn);
  const multi = from !== to;
  return page(app, 'Expenses', (
    <div class="space-y-4">
      <div class="flex flex-wrap items-end gap-2 print:hidden">
        {[['today', 'Today'], ['yesterday', 'Yesterday'], ['week', 'Last 7 days'], ['month', 'This month']].map(([k, l]) =>
          <a href={qs({ p: k, from: null, to: null })} class={`rounded-lg px-3 py-1.5 text-sm ${preset === k ? 'bg-teal-700 text-white' : 'bg-white ring-1 ring-slate-200'}`}>{t(l)}</a>)}
        <form class="flex flex-wrap items-end gap-2">
          {group ? <input type="hidden" name="g" value={group} /> : null}{staffOn ? <input type="hidden" name="staff" value="1" /> : null}
          <input type="date" name="from" value={from} class="inp !w-auto !py-1" /><input type="date" name="to" value={to} class="inp !w-auto !py-1" />
          <select name="account" class="inp !w-auto !py-1"><option value="">{t('All accounts')}</option>{accounts.map((a) => <option value={a.id} selected={String(a.id) === q('account')}>{a.name}</option>)}</select>
          <select name="mode" class="inp !w-auto !py-1"><option value="">{t('Any mode')}</option>{['cash', 'upi', 'neft', 'cheque', 'card'].map((m) => <option value={m} selected={m === q('mode')}>{label(m)}</option>)}</select>
          <select name="status" class="inp !w-auto !py-1">{[['all', 'Approved + drafts'], ['approved', 'Approved only'], ['draft', 'Drafts only']].map(([k, l]) => <option value={k} selected={k === status}>{t(l)}</option>)}</select>
          <input name="q" value={q('q') ?? ''} placeholder={t('Search paid to, note…')} class="inp !w-44 !py-1" />
          <button class="btn btn-g !py-1">{t('Show')}</button>
        </form>
        <div class="ml-auto flex gap-2">
          <a href="/m/transactions/new?direction=out&category=office_expense" class="btn btn-p"><i data-lucide="plus"></i>{t('Add expense')}</a>
          <a href={qs({ format: 'csv' })} class="btn btn-g"><i data-lucide="download"></i>CSV</a>
          <button onclick="print()" class="btn btn-g"><i data-lucide="printer"></i></button>
        </div>
      </div>

      <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div class="card p-4"><div class="text-xs text-slate-500">{multi ? `${t('Expenses')} ${dmy(from)} – ${dmy(to)}` : `${t('Expenses on')} ${dmy(from)}`}</div><div class="text-2xl font-bold">{inr(total)}</div>
          <div class={`text-xs ${total > Number(prev) ? 'text-rose-600' : 'text-emerald-700'}`}>{t('previous period')} {inr(prev ?? 0)}{staffOn ? '' : ` · ${t('without staff payments')}`}</div></div>
        <div class="card p-4"><div class="text-xs text-slate-500">{t('Cash / bank & UPI')}</div><div class="text-lg font-bold">{inr(cash)} <span class="text-sm font-normal text-slate-500">/ {inr(total - cash)}</span></div></div>
        <div class="card p-4"><div class="text-xs text-slate-500">{t('Paid for other businesses / people')}</div><div class="text-lg font-bold text-amber-700">{inr(tot.external)}</div><div class="text-xs text-slate-500">{t('not counted as expense')}</div></div>
        <a href="/finance/approvals" class="card block p-4"><div class="text-xs text-slate-500">{t('Waiting for approval')}</div><div class="text-lg font-bold">{drafts.length} · {inr(drafts.reduce((a, x) => a + Number(x.amount), 0))}</div></a>
      </div>

      <div class="flex flex-wrap gap-2 print:hidden">
        <a href={qs({ g: null })} class={`rounded-xl px-3 py-2 text-sm ${!group ? 'bg-slate-800 text-white' : 'bg-white ring-1 ring-slate-200'}`}>{t('All')} <b>{inr(total)}</b></a>
        {showGroups.map((g) => <a href={qs({ g: g.key })} class={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm ${group === g.key ? 'text-white' : 'bg-white ring-1 ring-slate-200'}`} style={group === g.key ? `background:${g.color}` : ''}>
          <i data-lucide={g.icon} class="h-4 w-4" style={group === g.key ? '' : `color:${g.color}`}></i>{t(g.label)} <b>{inr(tot[g.key])}</b>{g.counted ? null : <span class="text-[10px] opacity-70">({t('separate')})</span>}</a>)}
        <a href={qs({ staff: staffOn ? null : '1', g: group === 'staff' ? null : group || null })} class="rounded-xl px-3 py-2 text-sm text-teal-700 underline">{staffOn ? t('Hide staff payments') : t('Show staff payments')}</a>
      </div>

      {multi && days.length ? (
        <Card title="Day by day" icon="calendar-days" cls="overflow-x-auto">
          <table class="tbl w-full text-sm"><thead><tr><th>{t('Date')}</th>{showGroups.map((g) => <th class="text-right">{t(g.label)}</th>)}<th class="text-right">{t('Expense total')}</th></tr></thead><tbody>
            {days.map((d) => <tr><td><a class="text-teal-700" href={qs({ from: d, to: d, p: null })}>{dmy(d)}</a></td>{showGroups.map((g) => <td class={`text-right ${g.counted ? '' : 'text-slate-400'}`}>{dayGroup(d, g.key) ? inr(dayGroup(d, g.key)) : '—'}</td>)}
              <td class="text-right font-semibold">{inr(showGroups.filter((g) => counts(g)).reduce((a, g) => a + dayGroup(d, g.key), 0))}</td></tr>)}
          </tbody></table>
        </Card>) : null}

      <Card title={group ? EXPENSE_GROUPS.find((g) => g.key === group)!.label : 'All payments out'} icon="receipt" right={<span class="text-sm text-slate-500">{list.length} {t('entries')}</span>} cls="overflow-x-auto">
        <table class="tbl w-full text-sm"><thead><tr><th>{t('Date')}</th><th>{t('Category')}</th><th>{t('Paid to')}</th><th class="text-right">{t('Amount')}</th><th>{t('Account')}</th><th>{t('Status')}</th><th>{t('By')}</th></tr></thead><tbody>
          {list.length ? list.map((x) => { const g = groupOf(x.category); return <tr>
            <td class="whitespace-nowrap"><a class="text-teal-700" href={`/m/transactions/${x.id}`}>{dmy(x.date)}</a><div class="font-mono text-[11px] text-slate-500">{x.voucher_no}</div></td>
            <td><span class="mr-1 inline-block h-2 w-2 rounded-full" style={`background:${g.color}`}></span>{t(ALL_CATEGORIES[x.category] ?? label(x.category))}{x.paid_for ? <div class="text-xs text-amber-700">{t('for')} {x.paid_for}</div> : null}</td>
            <td>{x.party_name ?? '—'}<div class="max-w-xs truncate text-xs text-slate-500">{x.description}</div></td>
            <td class="text-right font-semibold">{inr(x.amount)}</td>
            <td class="text-xs">{x.account_name}<div class="text-slate-500">{label(x.mode ?? '')}{proofs.get(x.id) ? <> · <a class="text-teal-700 underline" target="_blank" data-preview={/\.pdf$/i.test(x.attachment_key) ? 'pdf' : 'image'} href={proofs.get(x.id)!}>📎 {t('Preview')}</a></> : null}</div></td>
            <td><Badge v={x.status} tone={x.status === 'approved' ? 'green' : 'amber'} /></td><td class="text-xs">{x.creator_name}</td></tr>; }) : <Empty cols={7} text="No expenses in this period." />}
        </tbody></table>
      </Card>
      {app.can('finance.approve') ? <p class="text-xs text-slate-500 print:hidden">{t('Older entries filed as “Office expense” that are really food, stationery or donations?')} <a class="text-teal-700" href="/expenses/reclassify">{t('Reclassify old entries')} →</a></p> : null}
    </div>
  ));
});

/* ---------- one-time reclassify: suggest a better category from the payee / note ---------- */
const RULES: [RegExp, string][] = [
  [/donation|charity|temple|church|mosque|masjid|sponsor|സംഭാവന/i, 'donation'],
  [/\bfood\b|room food|meals?\b|\btea\b|snacks?|breakfast|lunch|dinner|ഭക്ഷണം/i, 'staff_food'],
  [/stationery|printing|print ?out|xerox|photocopy|\bpen\b|paper/i, 'stationery'],
  [/bank charge|sms charge|service charge/i, 'bank_charges'],
  [/\bbus\b|auto|taxi|fuel|petrol|diesel|travel/i, 'travel'],
  [/kseb|electric|internet|recharge|phone bill|bsnl/i, 'utilities'],
  [/\brent\b/i, 'rent'],
];
const suggest = (x: any) => RULES.find(([re]) => re.test(`${x.party_name ?? ''} ${x.description ?? ''}`))?.[1] ?? null;

r.get('/expenses/reclassify', need('finance.approve'), async (c) => {
  const app = c.get('app');
  const s = app.access.scope('t', { headOffice: true });
  const rows = (await app.db.all<any>(`SELECT t.* FROM transactions t WHERE t.direction = 'out' AND t.category IN ('office_expense','other_expense') AND t.status IN ('approved','draft') AND ${s.sql} ORDER BY t.date DESC LIMIT 1000`, ...s.params))
    .map((x) => ({ ...x, to: suggest(x) })).filter((x) => x.to && x.to !== x.category);
  return page(app, 'Reclassify expenses', (
    <Card title="Suggested categories for older entries" icon="tags" cls="overflow-x-auto">
      <p class="px-4 pt-3 text-xs text-slate-500">{t('Suggested from the payee and note. Untick anything that is wrong, choose another category if needed, then save. Only the category changes; amounts and approvals stay as they are, and every change is in the Audit log.')}</p>
      <form method="post">
        <table class="tbl w-full text-sm"><thead><tr><th></th><th>{t('Date')}</th><th>{t('Paid to / note')}</th><th class="text-right">{t('Amount')}</th><th>{t('Now')}</th><th>{t('Change to')}</th></tr></thead><tbody>
          {rows.length ? rows.map((x) => <tr>
            <td><input type="checkbox" name="id" value={x.id} checked class="h-4 w-4" /></td><td>{dmy(x.date)}</td>
            <td>{x.party_name}<div class="max-w-sm truncate text-xs text-slate-500">{x.description}</div></td><td class="text-right">{inr(x.amount)}</td>
            <td class="text-xs">{ALL_CATEGORIES[x.category]}</td>
            <td><select name={`to_${x.id}`} class="inp !py-1 text-sm">{EXPENSE_GROUPS.filter((g) => g.counted && !g.staff).flatMap((g) => g.cats).map((cat) => <option value={cat} selected={cat === x.to}>{ALL_CATEGORIES[cat] ?? cat}</option>)}</select></td></tr>) : <Empty cols={6} text="Nothing to reclassify — older entries already look right." />}
        </tbody></table>
        {rows.length ? <div class="p-4"><button class="btn btn-p">{t('Save the ticked changes')}</button></div> : null}
      </form>
    </Card>
  ));
});

r.post('/expenses/reclassify', need('finance.approve'), async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const ids = f.getAll('id').map(Number).filter(Boolean);
  if (!ids.length) throw new UserError('Tick at least one entry.');
  const s = app.access.scope('t', { headOffice: true });
  const allowed = new Set(EXPENSE_GROUPS.filter((g) => g.counted && !g.staff).flatMap((g) => g.cats));
  const rows = await app.db.all<any>(`SELECT t.* FROM transactions t WHERE t.id IN (${ids.map(() => '?').join(',')}) AND t.direction = 'out' AND t.category IN ('office_expense','other_expense') AND ${s.sql}`, ...ids, ...s.params);
  let n = 0;
  for (const x of rows) {
    const to = String(f.get(`to_${x.id}`) ?? '');
    if (!allowed.has(to) || to === x.category) continue;
    await app.db.run('UPDATE transactions SET category = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', to, x.id);
    await app.audit('updated', 'transactions', x.id, { category: x.category, note: 'reclassify' }, { category: to }, x.entity_id);
    n++;
  }
  await bumpLedger(app);
  return app.back({ ok: `${n} entr${n === 1 ? 'y' : 'ies'} moved to the new categories.` }, '/expenses');
});

export default r;
