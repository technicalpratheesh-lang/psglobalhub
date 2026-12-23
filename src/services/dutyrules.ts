// No duplicate duties. A duty clashes with another running duty when their dates overlap, their shifts overlap
// (24 hours = day + night; hourly visits never clash) and EITHER
//   - it is the same person working both (same staff record, or two staff records with the same mobile number), OR
//   - it is the same client (same record, or two client records with the same phone) and the new duty has no written
//     position ("Second carer — night help"): two carers on one shift are allowed only when that is written down.
// Used by the Duties form (every create/edit), open-duty approval, the duty-sheet import and the Duty review page.
import type { App } from '../lib/app';
import { dmy, phone10 } from '../lib/util';

const SLOTS: Record<string, string[]> = { '24h': ['day', 'night'], day_12h: ['day'], night_12h: ['night'], hourly: [] };
export const shiftsClash = (a: string, b: string) => (SLOTS[a] ?? ['day', 'night']).some((s) => (SLOTS[b] ?? ['day', 'night']).includes(s));
export const datesOverlap = (a: { start_date: string; end_date?: string | null }, b: { start_date: string; end_date?: string | null }) =>
  a.start_date <= (b.end_date || '9999-12-31') && b.start_date <= (a.end_date || '9999-12-31');

export type DutyLike = { id?: number; entity_id: number; client_id: number; staff_member_id: number; shift: string; start_date: string; end_date?: string | null; position?: string | null };

/** Problems that stop this duty being saved as a running duty (empty = fine) */
export async function dutyConflicts(app: App, d: DutyLike, ignore: number[] = []): Promise<string[]> {
  const [st, cl] = await Promise.all([app.db.find('staff_members', d.staff_member_id), app.db.find('clients', d.client_id)]);
  const sPhone = phone10(st?.phone), cPhone = phone10(cl?.phone);
  const rows = await app.db.all<any>(
    `SELECT a.id, a.duty_code, a.client_id, a.staff_member_id, a.shift, a.start_date, a.end_date, a.position, c.name AS client_name, s.name AS staff_name, s.phone AS s_phone, c.phone AS c_phone
     FROM assignments a JOIN clients c ON c.id = a.client_id JOIN staff_members s ON s.id = a.staff_member_id
     WHERE a.status = 'active' AND ((a.entity_id = ? AND (a.staff_member_id = ? OR a.client_id = ?${sPhone ? ' OR s.phone = ?' : ''}${cPhone ? ' OR c.phone = ?' : ''}))
       OR a.staff_member_id = ?)`, // a nurse who also works for another business can't be booked twice
    d.entity_id, d.staff_member_id, d.client_id, ...(sPhone ? [sPhone] : []), ...(cPhone ? [cPhone] : []), d.staff_member_id,
  );
  const out: string[] = [];
  for (const o of rows) {
    if (o.id === d.id || ignore.includes(o.id) || !datesOverlap(d, o)) continue;
    const when = `${dmy(o.start_date)} → ${o.end_date ? dmy(o.end_date) : 'ongoing'}`;
    const samePerson = o.staff_member_id === d.staff_member_id || (sPhone && phone10(o.s_phone) === sPhone);
    const sameClient = o.client_id === d.client_id || (cPhone && phone10(o.c_phone) === cPhone);
    // the same nurse twice at the same home is a duplicate whatever the shifts (day + night = make it one 24-hour duty)
    if (samePerson && sameClient) { out.push(`${st?.name ?? 'This staff member'} already has running duty ${o.duty_code} at ${o.client_name} (${when}). This would be a duplicate — change that duty instead (for day + night, make it one 24-hour duty).`); continue; }
    if (!shiftsClash(d.shift, o.shift)) continue;
    if (samePerson) out.push(`${st?.name ?? 'This staff member'} already has running duty ${o.duty_code} at ${o.client_name} (${when}) on an overlapping shift${o.staff_member_id !== d.staff_member_id ? ' — under another staff record with the same mobile number' : ''}. End or replace that duty first.`);
    else if (sameClient && !d.position) out.push(`${cl?.name ?? 'This client'} already has running duty ${o.duty_code} with ${o.staff_name} (${when}) on the same shift${o.client_id !== d.client_id ? ' — under another client record with the same phone' : ''}. To replace that nurse use "Replace staff"; if the client really needs a second carer, write the position (e.g. "Second carer — night help").`);
  }
  return [...new Set(out)];
}

/** Every running duty in scope that clashes with another, grouped (for the Duty review page and the dashboard count) */
export async function conflictGroups(app: App, withBilling = true, scope?: { sql: string; params: any[] }) {
  const s = scope ?? app.access.scope('a');
  const rows = await app.db.all<any>(
    `SELECT a.*, c.name AS client_name, c.phone AS c_phone, c.client_code, s.name AS staff_name, s.phone AS s_phone, s.staff_code,
       ${withBilling ? `(SELECT COUNT(*) FROM invoices i WHERE i.assignment_id = a.id AND i.status != 'cancelled') AS n_inv,
       (SELECT COUNT(*) FROM salaries x WHERE x.assignment_id = a.id AND x.status != 'cancelled') AS n_sal` : '0 AS n_inv, 0 AS n_sal'}
     FROM assignments a JOIN clients c ON c.id = a.client_id JOIN staff_members s ON s.id = a.staff_member_id
     WHERE a.status = 'active' AND ${s.sql} ORDER BY a.start_date`, ...s.params,
  );
  const parent = new Map<number, number>(rows.map((r) => [r.id, r.id]));
  const find = (x: number): number => (parent.get(x) === x ? x : (parent.set(x, find(parent.get(x)!)), parent.get(x)!));
  const why = new Map<string, Set<string>>();
  const link = (a: any, b: any, reason: string) => {
    parent.set(find(a.id), find(b.id));
    for (const r of [a, b]) { const k = String(r.id); if (!why.has(k)) why.set(k, new Set()); why.get(k)!.add(reason); }
  };
  for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) {
    const a = rows[i], b = rows[j];
    if (a.entity_id !== b.entity_id || !datesOverlap(a, b)) continue;
    const sp = phone10(a.s_phone), cp = phone10(a.c_phone);
    const samePerson = a.staff_member_id === b.staff_member_id || (sp && sp === phone10(b.s_phone));
    const sameClient = a.client_id === b.client_id || (cp && cp === phone10(b.c_phone));
    if (samePerson && sameClient) { link(a, b, 'duplicate'); continue; }
    if (!shiftsClash(a.shift, b.shift)) continue;
    if (samePerson) link(a, b, 'staff');
    else if ((a.client_id === b.client_id || (cp && cp === phone10(b.c_phone))) && !(a.position || b.position)) link(a, b, 'client');
  }
  const groups = new Map<number, any[]>();
  for (const r of rows) if (why.has(String(r.id))) { const g = find(r.id); if (!groups.has(g)) groups.set(g, []); groups.get(g)!.push({ ...r, reasons: [...why.get(String(r.id))!] }); }
  return [...groups.values()].map((list) => {
    const reasons = new Set(list.flatMap((x) => x.reasons));
    return { kind: reasons.has('duplicate') ? 'duplicate' : reasons.has('staff') ? 'staff' : 'client', duties: list };
  }).sort((a, b) => ['duplicate', 'staff', 'client'].indexOf(a.kind) - ['duplicate', 'staff', 'client'].indexOf(b.kind));
}

/** SQL: running duties t and b overlap in dates and in shift (same nurse at the same home always counts) — for quick counts */
export const OVERLAP = `t.start_date <= COALESCE(b.end_date, '9999-12-31') AND b.start_date <= COALESCE(t.end_date, '9999-12-31')
  AND ((t.staff_member_id = b.staff_member_id AND t.client_id = b.client_id) OR (t.shift = '24h' AND b.shift != 'hourly') OR (b.shift = '24h' AND t.shift != 'hourly')
       OR (t.shift = b.shift AND t.shift IN ('day_12h', 'night_12h')))`;
