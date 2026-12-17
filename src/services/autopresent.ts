// Attendance is "present by default": every running duty gets a present mark for each day from its start (or the
// last 45 days at most) up to today, unless the office has already marked that day. The office only records the
// exceptions (absent, half day, leave) and ends a duty with Stop or Emergency exit. One INSERT … SELECT per call.
import type { App } from '../lib/app';
import { today } from '../lib/util';

export const AUTO_NOTE = 'Auto: present by default';
const BACK_DAYS = 45;

/** Fill missing days with "present" for active duties (all, one business, or one duty). Returns rows added. */
export async function autoPresent(app: App, opts: { entityId?: number; assignmentId?: number; force?: boolean } = {}) {
  const t = today();
  // a whole business is filled at most once a day (pages call this often; single duties fill themselves when saved)
  const flag = !opts.assignmentId ? `autop:${opts.entityId ?? 'all'}` : null;
  if (flag && !opts.force && (await app.db.value(`SELECT value FROM app_settings WHERE key = ?`, flag).catch(() => null)) === t) return 0;
  const where = ['status = \'active\'', 'start_date <= ?1'];
  const params: any[] = [t, `-${BACK_DAYS} days`];
  if (opts.assignmentId) { where.push(`id = ?${params.length + 1}`); params.push(opts.assignmentId); }
  else if (opts.entityId) { where.push(`entity_id = ?${params.length + 1}`); params.push(opts.entityId); }
  const res = await app.db.d1.prepare(`
    WITH RECURSIVE days(a_id, s_id, d, last) AS (
      SELECT id, staff_member_id, MAX(start_date, date(?1, ?2)), MIN(COALESCE(end_date, ?1), ?1)
      FROM assignments WHERE ${where.join(' AND ')}
      UNION ALL SELECT a_id, s_id, date(d, '+1 day'), last FROM days WHERE d < last
    )
    INSERT OR IGNORE INTO attendances (assignment_id, staff_member_id, date, status, notes, office_verified, created_at, updated_at)
    SELECT a_id, s_id, d, 'present', '${AUTO_NOTE}', 0, datetime('now'), datetime('now') FROM days WHERE d <= last`).bind(...params).run();
  app.db.track('autoPresent', res.meta);
  if (flag) await app.db.run(`INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`, flag, t).catch(() => {});
  return Number(res.meta?.changes ?? 0);
}

/** Remove automatic marks after a duty's last day (office-entered marks are kept). */
export async function clearAutoAfter(app: App, assignmentId: number, lastDay: string) {
  await app.db.run(`DELETE FROM attendances WHERE assignment_id = ? AND date > ? AND notes = ? AND office_verified = 0 AND check_in_at IS NULL`, assignmentId, lastDay, AUTO_NOTE);
}
