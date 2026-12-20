// Commission per service (per business): the company's share and an optional staff incentive.
//  - company_pct: staff pay = client charge − company_pct % (used when a duty's staff pay is left empty)
//  - staff_incentive_pct: % of the client amount for the staff member's days, added to the salary as "Incentive"
import type { App } from '../lib/app';
import { round2 } from '../lib/util';

export type Rule = { company_pct: number; staff_incentive_pct: number };

export async function rulesFor(app: App, entityId: number): Promise<Record<string, Rule>> {
  const rows = await app.db.all<any>('SELECT service_type, company_pct, staff_incentive_pct FROM service_commissions WHERE entity_id = ?', entityId);
  return Object.fromEntries(rows.map((r) => [r.service_type, { company_pct: Number(r.company_pct), staff_incentive_pct: Number(r.staff_incentive_pct) }]));
}

export async function ruleFor(app: App, entityId: number, service: string | null | undefined): Promise<Rule | null> {
  if (!service) return null;
  const r = await app.db.first<any>('SELECT company_pct, staff_incentive_pct FROM service_commissions WHERE entity_id = ? AND service_type = ?', entityId, service);
  return r ? { company_pct: Number(r.company_pct), staff_incentive_pct: Number(r.staff_incentive_pct) } : null;
}

/** Staff pay per day from the client charge and the company's commission. */
export const staffRateFrom = (clientRate: number, pct: number) => Math.round(clientRate * (1 - pct / 100));

/** Incentive for a salary: % of what the client is charged for the days worked. */
export function incentiveFor(d: any, days: number): number {
  const pct = Number(d.incentive_pct) || 0;
  if (pct <= 0 || days <= 0) return 0;
  return round2((days * Number(d.client_rate) * pct) / 100);
}

export async function saveRules(app: App, entityId: number, rules: Record<string, Rule>) {
  const stmts = Object.entries(rules).map(([svc, r]) => app.db.stmt(
    `INSERT INTO service_commissions (entity_id, service_type, company_pct, staff_incentive_pct, updated_at) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(entity_id, service_type) DO UPDATE SET company_pct = excluded.company_pct, staff_incentive_pct = excluded.staff_incentive_pct, updated_at = CURRENT_TIMESTAMP`,
    entityId, svc, r.company_pct, r.staff_incentive_pct));
  if (stmts.length) await app.db.batch(stmts);
  await app.audit('commission_rules', 'service_commissions', entityId, null, rules, entityId);
}
