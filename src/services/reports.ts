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
  const pendingSalaries = Number(await app.db.value(`SELECT COALESCE(SUM(t.net),0) FROM salaries t WHERE t.status IN ('draft','approved') AND ${ps.sql}`, ...ps.params));
  const is = app.access.scope('t');
  const outstanding = Number(await app.db.value(`SELECT COALESCE(SUM(t.amount - t.paid_amount),0) FROM invoices t WHERE t.status IN ('issued','partly_paid') AND ${is.sql}`, ...is.params));
  return { entities: out, total, pendingSalaries, outstanding };
}

export async function monthly(app: App, months = 6) {
  const start = addMonths(monthStart(), -(months - 1));
  const s = scoped(app);
  const rows = await app.db.all<{ m: string; direction: string; total: number }>(
    `SELECT substr(t.date,1,7) AS m, t.direction, SUM(t.amount) AS total FROM transactions t
     WHERE t.status = 'approved' AND t.date >= ? AND t.category NOT IN (${NON_PL}) AND ${s.sql} GROUP BY m, t.direction`, start, ...s.params,
  );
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
  const out: any[] = [];
  for (const b of list) {
    const m = await app.db.first<{ i: number; o: number }>(
      `SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount END),0) AS i, COALESCE(SUM(CASE WHEN direction='out' THEN amount END),0) AS o
       FROM transactions WHERE branch_id = ? AND status='approved' AND date BETWEEN ? AND ? AND category NOT IN (${NON_PL})`, b.id, from, to,
    );
    const e = await app.db.first<{ n: number; won: number }>(
      `SELECT COUNT(*) AS n, COALESCE(SUM(status='converted'),0) AS won FROM enquiries WHERE branch_id = ? AND is_test = 0 AND date(created_at) BETWEEN ? AND ?`, b.id, from, to,
    );
    out.push({
      branch: b, income: Number(m?.i ?? 0), expense: Number(m?.o ?? 0), net: Number(m?.i ?? 0) - Number(m?.o ?? 0),
      activeDuties: Number(await app.db.value(`SELECT COUNT(*) FROM assignments WHERE branch_id = ? AND status = 'active'`, b.id)),
      enquiries: Number(e?.n ?? 0), converted: Number(e?.won ?? 0),
      admissions: Number(await app.db.value('SELECT COUNT(*) FROM admissions WHERE branch_id = ? AND admitted_on BETWEEN ? AND ?', b.id, from, to)),
      outstanding: Number(await app.db.value(`SELECT COALESCE(SUM(amount - paid_amount),0) FROM invoices WHERE branch_id = ? AND status IN ('issued','partly_paid')`, b.id)),
    });
  }
  return out;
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
