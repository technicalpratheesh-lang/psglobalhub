// Profit by duty (earned basis): what each duty earned and cost in a period from attendance and the agreed rates,
// grouped by client, nurse, branch and service, with flags for duties that lose money or leak revenue.
import type { App } from '../lib/app';
import { addDays, diffDays, maxDate, minDate, round2, today } from '../lib/util';

export type DutyProfit = {
  duty: any; worked: number; unpaid: number; unmarked: number; revenue: number; cost: number; margin: number; pct: number | null; flags: [string, string][];
};

export async function dutyProfit(app: App, from: string, to: string): Promise<DutyProfit[]> {
  const s = app.access.scope('a');
  const upto = minDate(to, today());
  const duties = await app.db.all(
    `SELECT a.*, c.name AS client_name, st.name AS staff_name, b.name AS branch_name, e.code AS entity_code FROM assignments a
     JOIN clients c ON c.id = a.client_id JOIN staff_members st ON st.id = a.staff_member_id JOIN entities e ON e.id = a.entity_id LEFT JOIN branches b ON b.id = a.branch_id
     WHERE a.status != 'cancelled' AND a.start_date <= ? AND COALESCE(a.end_date, '9999-12-31') >= ? AND ${s.sql}`, upto, from, ...s.params,
  );
  if (!duties.length) return [];
  const att = new Map<number, { w: number; u: number; n: number }>(
    (await app.db.all(
      `SELECT assignment_id AS id, SUM(CASE status WHEN 'present' THEN 1 WHEN 'half_day' THEN 0.5 ELSE 0 END) AS w,
       SUM(CASE WHEN status IN ('absent','leave') THEN 1 WHEN status = 'half_day' THEN 0.5 ELSE 0 END) AS u, COUNT(*) AS n
       FROM attendances WHERE date BETWEEN ? AND ? AND assignment_id IN (SELECT value FROM json_each(?)) GROUP BY assignment_id`,
      from, upto, JSON.stringify(duties.map((d) => d.id)),
    )).map((r) => [r.id, { w: Number(r.w), u: Number(r.u), n: Number(r.n) }]),
  );
  const overdue = new Map<number, number>(
    (await app.db.all(
      `SELECT assignment_id AS id, SUM(amount - paid_amount) AS due FROM invoices WHERE status IN ('issued','partly_paid') AND due_on < ? AND assignment_id IN (SELECT value FROM json_each(?)) GROUP BY assignment_id`,
      addDays(today(), -30), JSON.stringify(duties.map((d) => d.id)),
    )).map((r) => [r.id, Number(r.due)]),
  );
  return duties.map((d) => {
    const a = att.get(d.id) ?? { w: 0, u: 0, n: 0 };
    const span = Math.max(0, diffDays(maxDate(from, d.start_date), minDate(upto, d.end_date ?? upto)) + 1);
    const fixed = d.billing_mode === 'fixed' && Number(d.plan_amount) > 0;
    const perDay = fixed ? Number(d.plan_amount) / d.cycle_days : Number(d.client_rate);
    const revenue = round2(fixed ? span * perDay : a.w * perDay);
    const cost = round2(a.w * Number(d.staff_rate));
    const margin = round2(revenue - cost);
    const pct = revenue > 0 ? Math.round((margin / revenue) * 1000) / 10 : null;
    const unmarked = Math.max(0, span - a.n);
    const flags: [string, string][] = [];
    if (perDay - Number(d.staff_rate) <= 0) flags.push(['red', 'Loses money every day']);
    else if (pct !== null && pct < 15) flags.push(['amber', `Thin margin ${pct}%`]);
    if (!fixed && a.u >= 3) flags.push(['amber', `${a.u} unpaid day(s)`]);
    if (unmarked >= 3 && d.status === 'active') flags.push(['amber', `${unmarked} day(s) not marked`]);
    if (overdue.has(d.id)) flags.push(['red', `Overdue invoices`]);
    return { duty: d, worked: a.w, unpaid: a.u, unmarked, revenue, cost, margin, pct, flags };
  });
}

export function groupBy(rows: DutyProfit[], key: (r: DutyProfit) => string, labelOf: (r: DutyProfit) => string) {
  const m = new Map<string, { label: string; duties: number; worked: number; revenue: number; cost: number; margin: number; flagged: number }>();
  for (const r of rows) {
    const k = key(r);
    const g = m.get(k) ?? { label: labelOf(r), duties: 0, worked: 0, revenue: 0, cost: 0, margin: 0, flagged: 0 };
    g.duties++; g.worked += r.worked; g.revenue += r.revenue; g.cost += r.cost; g.margin += r.margin; g.flagged += r.flags.length ? 1 : 0;
    m.set(k, g);
  }
  return [...m.values()].map((g) => ({ ...g, revenue: round2(g.revenue), cost: round2(g.cost), margin: round2(g.margin), pct: g.revenue > 0 ? Math.round((g.margin / g.revenue) * 1000) / 10 : null }))
    .sort((a, b) => b.margin - a.margin);
}
