// Monthly attendance of everyone except 24-hour live-in nurses: office staff, shift nurses and field duty.
// Source: the location check-ins (punches), plus marks the office entered by hand for shift duties.
import type { App } from '../lib/app';
import { addDays, label, monthEnd, today } from '../lib/util';

export type Day = { date: string; ins: any[]; minutes: number; open: boolean; mark: string | null };
export type Person = { key: string; name: string; group: 'office' | 'nurse'; detail: string; days: Map<string, Day>; present: number; minutes: number; missedOut: number };

const OFFICE_ROLES = ['entity_admin', 'branch_manager', 'finance', 'reception', 'care_coordinator', 'field_coordinator', 'staff'];
export const minutesBetween = (a: string, b: string | null) => (b ? Math.max(0, Math.round((Date.parse(b.replace(' ', 'T') + 'Z') - Date.parse(a.replace(' ', 'T') + 'Z')) / 60000)) : 0);
export const hm = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;

function total(x: Pick<Person, 'days' | 'present' | 'minutes' | 'missedOut'>) {
  for (const d of x.days.values()) {
    x.present += d.ins.length || d.mark === 'present' || d.mark === 'replacement' ? 1 : d.mark === 'half_day' ? 0.5 : 0;
    x.minutes += d.minutes;
    if (d.open) x.missedOut++;
  }
}

function addPunch(x: Pick<Person, 'days'>, r: any) {
  let d = x.days.get(r.date);
  if (!d) x.days.set(r.date, (d = { date: r.date, ins: [], minutes: 0, open: false, mark: null }));
  d.ins.push(r);
  d.minutes += minutesBetween(r.in_at, r.out_at);
  // still at work today is normal; an earlier day without a check-out was forgotten
  if (!r.out_at && r.date < today()) d.open = true;
}

export async function monthReport(app: App, month: string) {
  const from = `${month}-01`;
  const end = monthEnd(from);
  const to = end > today() ? today() : end;
  const days: string[] = [];
  for (let d = from; d <= end; d = addDays(d, 1)) days.push(d);
  const p = app.access.scope('p');
  const a = app.access.scope('a');
  const entity = app.access.workspace?.id ?? app.access.entityIds()[0];
  const roles = JSON.stringify(OFFICE_ROLES);
  const [punches, duties, office, marks] = await Promise.all([
    app.db.all<any>(`SELECT p.*, u.name AS person, u.role FROM punches p JOIN users u ON u.id = p.user_id LEFT JOIN assignments d ON d.id = p.assignment_id
      WHERE p.date BETWEEN ? AND ? AND (d.id IS NULL OR d.shift != '24h') AND ${p.sql} ORDER BY p.in_at`, from, end, ...p.params),
    // shift nurses are listed even with no check-in at all
    app.db.all<any>(`SELECT s.id AS staff_id, s.user_id, s.name, s.staff_code, s.legacy_id FROM assignments a JOIN staff_members s ON s.id = a.staff_member_id
      WHERE a.shift != '24h' AND a.status != 'cancelled' AND a.status != 'hold' AND a.start_date <= ? AND (a.status = 'active' OR a.end_date >= ?) AND ${a.sql} GROUP BY s.id`, end, from, ...a.params),
    // so are office logins of this business
    app.db.all<any>(`SELECT u.id, u.name, u.role FROM users u WHERE u.is_active = 1 AND u.removed_at IS NULL AND (
      (u.entity_id = ? AND u.role IN (SELECT value FROM json_each(?))) OR u.id IN (SELECT user_id FROM user_roles WHERE entity_id = ? AND active = 1 AND role IN (SELECT value FROM json_each(?))))`,
      entity, roles, entity, roles),
    app.db.all<any>(`SELECT x.date, x.status, s.id AS staff_id, s.user_id FROM attendances x JOIN assignments a ON a.id = x.assignment_id JOIN staff_members s ON s.id = x.staff_member_id
      WHERE x.office_verified = 1 AND a.shift != '24h' AND x.date BETWEEN ? AND ? AND ${a.sql}`, from, to, ...a.params),
  ]);

  const people = new Map<string, Person>();
  const person = (key: string, name: string, group: Person['group'], detail: string) => {
    let x = people.get(key);
    if (!x) people.set(key, (x = { key, name, group, detail, days: new Map(), present: 0, minutes: 0, missedOut: 0 }));
    return x;
  };
  const day = (x: Person, date: string) => {
    let d = x.days.get(date);
    if (!d) x.days.set(date, (d = { date, ins: [], minutes: 0, open: false, mark: null }));
    return d;
  };
  const key = (userId: number | null, staffId?: number) => (userId ? `u${userId}` : `s${staffId}`);
  for (const d of duties) person(key(d.user_id, d.staff_id), d.name, 'nurse', [d.staff_code, d.legacy_id ? `Old #${d.legacy_id}` : null].filter(Boolean).join(' · '));
  for (const u of office) person(key(u.id), u.name, 'office', label(u.role));
  for (const r of punches) {
    const x = person(key(r.user_id), r.person, r.role === 'nurse' ? 'nurse' : 'office', label(r.role));
    addPunch(x, r);
  }
  for (const m of marks) {
    const x = people.get(key(m.user_id, m.staff_id));
    if (x) day(x, m.date).mark = m.status;
  }
  for (const x of people.values()) total(x);
  const list = [...people.values()].sort((x, y) => x.group.localeCompare(y.group) || x.name.localeCompare(y.name));
  return { from, to, days, people: list };
}

/** What one day shows in the month grid */
export function cell(d: Day | undefined): { text: string; tone: string } {
  if (!d) return { text: '', tone: '' };
  if (d.ins.length) return d.open ? { text: '!', tone: 'background:#fef3c7;color:#92400e' } : { text: d.minutes ? (d.minutes / 60).toFixed(1) : 'in', tone: 'background:#dcfce7;color:#166534' };
  const m: Record<string, [string, string]> = { present: ['P', 'background:#dcfce7;color:#166534'], replacement: ['P', 'background:#dcfce7;color:#166534'], half_day: ['½', 'background:#fef3c7;color:#92400e'], absent: ['A', 'background:#ffe4e6;color:#9f1239'], leave: ['L', 'background:#e0e7ff;color:#3730a3'] };
  const [text, tone] = m[d.mark ?? ''] ?? ['', ''];
  return { text, tone };
}

/** One person's month (same rules as the report). entities limits it to the business(es) being looked at. */
export async function personMonth(app: App, month: string, who: { userId?: number | null; staffId?: number | null; office?: boolean; entities?: number[] }) {
  const from = `${month}-01`, end = monthEnd(from);
  const userId = who.userId ?? -1, staffId = who.staffId ?? -1;
  const ent = who.entities?.length ? JSON.stringify(who.entities) : null;
  const [punches, marks, shiftDuty] = await Promise.all([
    app.db.all<any>(`SELECT p.* FROM punches p LEFT JOIN assignments d ON d.id = p.assignment_id
      WHERE (p.user_id = ? OR p.staff_member_id = ?) AND p.date BETWEEN ? AND ? AND (d.id IS NULL OR d.shift != '24h')
      AND (? IS NULL OR p.entity_id IN (SELECT value FROM json_each(?))) ORDER BY p.in_at`, userId, staffId, from, end, ent, ent),
    app.db.all<any>(`SELECT x.date, x.status FROM attendances x JOIN assignments a ON a.id = x.assignment_id
      WHERE x.staff_member_id = ? AND x.office_verified = 1 AND a.shift != '24h' AND x.date BETWEEN ? AND ?`, staffId, from, end > today() ? today() : end),
    app.db.first<any>(`SELECT 1 AS x FROM assignments WHERE staff_member_id = ? AND shift != '24h' AND status IN ('active','completed','replaced') LIMIT 1`, staffId),
  ]);
  const x = { days: new Map<string, Day>(), present: 0, minutes: 0, missedOut: 0 };
  for (const r of punches) addPunch(x, r);
  for (const m of marks) {
    let d = x.days.get(m.date);
    if (!d) x.days.set(m.date, (d = { date: m.date, ins: [], minutes: 0, open: false, mark: null }));
    d.mark = m.status;
  }
  total(x);
  return { ...x, applies: !!who.office || !!shiftDuty || punches.length > 0 };
}

export const isOfficeRole = (role: string) => OFFICE_ROLES.includes(role);
