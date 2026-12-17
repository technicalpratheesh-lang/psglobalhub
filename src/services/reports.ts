import { cached } from '../lib/cache';
import { currentLang } from '../i18n';
// Profit & loss (cash basis), monthly trend, branch comparison and academy batch profitability.
import type { App } from '../lib/app';
import { NON_PL_CATEGORIES } from '../lib/config';
import { addMonths, monthStart, round2, today } from '../lib/util';
import { sessionCost } from './payroll';

const NON_PL = NON_PL_CATEGORIES.map((c) => `'${c}'`).join(',');

function scoped(app: App) {
  return app.access.scope('t', { headOffice: true });
}

export type EntityPl = { entity: any; income: [string, number][]; expense: [string, number][]; incomeTotal: number; expenseTotal: number; net: number };

export async function pl(app: App, from: string, to: string) {
  const s = scoped(app);
  const rows = await app.db.all<{ entity_id: number; direction: string; category: string; total: number }>(
    `SELECT t.entity_id, t.direction, t.category, SUM(t.amount) AS total FROM transactions t
     WHERE t.status = 'approved' AND t.date BETWEEN ? AND ? AND t.category NOT IN (${NON_PL}) AND ${s.sql}
     GROUP BY t.entity_id, t.direction, t.category`, from, to, ...s.params,
  );
  const ids = app.access.entityIds();
  const entities = app.access.entities.filter((e) => ids.includes(e.id));
  const out: EntityPl[] = entities.map((e) => {
    const mine = rows.filter((r) => r.entity_id === e.id);
    const pick = (dir: string) => mine.filter((r) => r.direction === dir).map((r) => [r.category, Number(r.total)] as [string, number]).sort((a, b) => b[1] - a[1]);
    const income = pick('in');
    const expense = pick('out');
    const it = income.reduce((x, [, v]) => x + v, 0);
    const et = expense.reduce((x, [, v]) => x + v, 0);
    return { entity: e, income, expense, incomeTotal: it, expenseTotal: et, net: it - et };
  });
  const total = { income: out.reduce((x, e) => x + e.incomeTotal, 0), expense: out.reduce((x, e) => x + e.expenseTotal, 0), net: 0 };
  total.net = total.income - total.expense;
  const ps = app.access.scope('t', { headOffice: true });
  const is = app.access.scope('t');
  const [pendingSalaries, outstanding] = await Promise.all([
    app.db.value(`SELECT COALESCE(SUM(t.net),0) FROM salaries t WHERE t.status IN ('draft','approved') AND ${ps.sql}`, ...ps.params).then(Number),
    app.db.value(`SELECT COALESCE(SUM(t.amount - t.paid_amount),0) FROM invoices t WHERE t.status IN ('issued','partly_paid') AND ${is.sql}`, ...is.params).then(Number),
  ]);
  return { entities: out, total, pendingSalaries, outstanding };
}

export async function monthly(app: App, months = 6) {
  const start = addMonths(monthStart(), -(months - 1));
  const s = scoped(app);
  // cached per ledger version (and 15 min): the chart re-adds months of entries otherwise on every dashboard load
  const rows = await cached(app, `monthly:${start}:${s.sql}:${JSON.stringify(s.params)}`, () => app.db.all<{ m: string; direction: string; total: number }>(
    `SELECT substr(t.date,1,7) AS m, t.direction, SUM(t.amount) AS total FROM transactions t
     WHERE t.status = 'approved' AND t.date >= ? AND t.category NOT IN (${NON_PL}) AND ${s.sql} GROUP BY m, t.direction`, start, ...s.params,
  ));
  const labels: string[] = []; const inc: number[] = []; const exp: number[] = [];
  for (let i = 0; i < months; i++) {
    const m = addMonths(start, i).slice(0, 7);
    labels.push(new Date(m + '-01T00:00:00Z').toLocaleDateString(({ ml: 'ml-IN', ta: 'ta-IN' } as Record<string, string>)[currentLang()] ?? 'en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' }));
    inc.push(Math.round(Number(rows.find((r) => r.m === m && r.direction === 'in')?.total ?? 0)));
    exp.push(Math.round(Number(rows.find((r) => r.m === m && r.direction === 'out')?.total ?? 0)));
  }
  return { labels, inc, exp };
}

export async function branches(app: App, from: string, to: string) {
  const ids = app.access.entityIds();
  const bIds = app.access.branchIds();
  const list = app.access.branches.filter((b) => ids.includes(b.entity_id) && (bIds === null || bIds.includes(b.id)));
  if (!list.length) return [];
  // one grouped query per figure (not one per branch), all sent together
  const inList = JSON.stringify(list.map((b) => b.id));
  const by = async (sql: string, ...p: any[]) => new Map((await app.db.all<any>(sql, ...p)).map((r) => [r.b, r]));
  const [money, enq, duties, adm, out] = await Promise.all([
    by(`SELECT branch_id AS b, COALESCE(SUM(CASE WHEN direction='in' THEN amount END),0) AS i, COALESCE(SUM(CASE WHEN direction='out' THEN amount END),0) AS o
        FROM transactions WHERE branch_id IN (SELECT value FROM json_each(?)) AND status='approved' AND date BETWEEN ? AND ? AND category NOT IN (${NON_PL}) GROUP BY branch_id`, inList, from, to),
    by(`SELECT branch_id AS b, COUNT(*) AS n, COALESCE(SUM(status='converted'),0) AS won FROM enquiries WHERE branch_id IN (SELECT value FROM json_each(?)) AND is_test = 0 AND date(created_at) BETWEEN ? AND ? GROUP BY branch_id`, inList, from, to),
    by(`SELECT branch_id AS b, COUNT(*) AS n FROM assignments WHERE branch_id IN (SELECT value FROM json_each(?)) AND status = 'active' GROUP BY branch_id`, inList),
    by(`SELECT branch_id AS b, COUNT(*) AS n FROM admissions WHERE branch_id IN (SELECT value FROM json_each(?)) AND admitted_on BETWEEN ? AND ? GROUP BY branch_id`, inList, from, to),
    by(`SELECT branch_id AS b, COALESCE(SUM(amount - paid_amount),0) AS n FROM invoices WHERE branch_id IN (SELECT value FROM json_each(?)) AND status IN ('issued','partly_paid') GROUP BY branch_id`, inList),
  ]);
  return list.map((b) => {
    const m = money.get(b.id); const e = enq.get(b.id);
    const i = Number(m?.i ?? 0), o = Number(m?.o ?? 0);
    return { branch: b, income: i, expense: o, net: i - o, activeDuties: Number(duties.get(b.id)?.n ?? 0), enquiries: Number(e?.n ?? 0), converted: Number(e?.won ?? 0),
      admissions: Number(adm.get(b.id)?.n ?? 0), outstanding: Number(out.get(b.id)?.n ?? 0) };
  });
}

/** Fees collected − faculty cost − direct batch expenses */
export async function batchPl(app: App, batchId: number) {
  const m = await app.db.first<{ i: number; o: number }>(
    `SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount END),0) AS i, COALESCE(SUM(CASE WHEN direction='out' AND category != 'faculty_salary' THEN amount END),0) AS o
     FROM transactions WHERE batch_id = ? AND status = 'approved'`, batchId,
  );
  const billed = Number(await app.db.value('SELECT COALESCE(SUM(fee_total - discount),0) FROM admissions WHERE batch_id = ?', batchId));
  let faculty = 0;
  const sessions = await app.db.all('SELECT fs.*, f.pay_type, f.rate FROM faculty_sessions fs JOIN faculties f ON f.id = fs.faculty_id WHERE fs.batch_id = ?', batchId);
  for (const s of sessions) faculty += await sessionCost(app, s);
  faculty = round2(faculty);
  const fees = Number(m?.i ?? 0);
  const expenses = Number(m?.o ?? 0);
  return { billed, fees, receivable: Math.max(0, billed - fees), faculty, expenses, net: round2(fees - faculty - expenses) };
}

export const thisMonth = () => [monthStart(), today()] as const;
