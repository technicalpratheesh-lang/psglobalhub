// "Start fresh" for one business: back up the whole database, then delete every record of that business in one
// all-or-nothing batch. Kept: the business itself, its branches, shifts, accounts (names), courses, settings,
// the owner login and everything of the other businesses.
import type { App } from '../lib/app';
import { listBackups } from './backup';
import { bumpLedger } from '../lib/cache';

const IN = (sql: string) => `(${sql})`;

/** Rows that a reset would remove, per kind, for the confirmation page and the result message. */
export async function resetCounts(app: App, E: number) {
  const one = (sql: string) => app.db.value<number>(sql, E).then((n) => Number(n ?? 0));
  const [clients, staff, duties, attendance, invoices, money, salaries, advances, enquiries, users, students, other] = await Promise.all([
    one(`SELECT COUNT(*) FROM clients WHERE entity_id = ?`),
    one(`SELECT COUNT(*) FROM staff_members WHERE entity_id = ?`),
    one(`SELECT COUNT(*) FROM assignments WHERE entity_id = ?`),
    one(`SELECT COUNT(*) FROM attendances WHERE assignment_id IN (SELECT id FROM assignments WHERE entity_id = ?)`),
    one(`SELECT COUNT(*) FROM invoices WHERE entity_id = ?`),
    one(`SELECT COUNT(*) FROM transactions WHERE entity_id = ?`),
    one(`SELECT COUNT(*) FROM salaries WHERE entity_id = ?`),
    one(`SELECT COUNT(*) FROM advances WHERE entity_id = ?`),
    one(`SELECT COUNT(*) FROM enquiries WHERE entity_id = ?`),
    one(`SELECT COUNT(*) FROM users WHERE entity_id = ? AND role <> 'owner'`),
    one(`SELECT COUNT(*) FROM students WHERE entity_id = ?`),
    one(`SELECT (SELECT COUNT(*) FROM call_logs WHERE entity_id = ?1) + (SELECT COUNT(*) FROM visitors WHERE entity_id = ?1) + (SELECT COUNT(*) FROM field_visits WHERE entity_id = ?1)
      + (SELECT COUNT(*) FROM client_reviews WHERE entity_id = ?1) + (SELECT COUNT(*) FROM staff_documents WHERE entity_id = ?1) + (SELECT COUNT(*) FROM alerts WHERE entity_id = ?1)`),
  ]);
  return { clients, staff, duties, attendance, invoices, money, salaries, advances, enquiries, users, students, other };
}

/** The newest backup, if it was taken in the last 30 minutes (a reset needs one; taking it is a separate click so each
 *  request stays inside the free plan's query limit on a big database). */
export async function recentBackup(app: App) {
  const [b] = await listBackups(app);
  return b && Date.now() - b.uploaded.getTime() < 30 * 60_000 ? b : null;
}

export async function resetEntity(app: App, E: number, code: string) {
  // 1. a fresh backup must exist; nothing is deleted without one
  const recent = await recentBackup(app);
  if (!recent) throw new Error('take a backup first (step 1), then delete within 30 minutes');
  const backup = recent.key;
  const before = await resetCounts(app, E);

  // 2. private files that belong to this business
  const keySql = [
    `SELECT id_proof_key AS k FROM clients WHERE entity_id = ? AND id_proof_key IS NOT NULL`,
    `SELECT photo_key AS k FROM staff_members WHERE entity_id = ? AND photo_key IS NOT NULL`,
    `SELECT aadhaar_key AS k FROM staff_members WHERE entity_id = ? AND aadhaar_key IS NOT NULL`,
    `SELECT file_key AS k FROM staff_documents WHERE entity_id = ? AND file_key IS NOT NULL`,
    `SELECT attachment_key AS k FROM transactions WHERE entity_id = ? AND attachment_key IS NOT NULL`,
    `SELECT evidence_key AS k FROM field_visits WHERE entity_id = ? AND evidence_key IS NOT NULL`,
    `SELECT evidence_key AS k FROM daily_closings WHERE account_id IN (SELECT id FROM accounts WHERE entity_id = ?) AND evidence_key IS NOT NULL`,
    `SELECT photo_key AS k FROM students WHERE entity_id = ? AND photo_key IS NOT NULL`,
    `SELECT file_key AS k FROM student_documents WHERE student_id IN (SELECT id FROM students WHERE entity_id = ?) AND file_key IS NOT NULL`,
    `SELECT file_key AS k FROM certificates WHERE entity_id = ? AND file_key IS NOT NULL`,
  ];
  const keys = (await Promise.all(keySql.map((q) => app.db.all<{ k: string }>(q, E)))).flat().map((r) => r.k).filter((k) => k && !k.startsWith('site/'));

  // 3. delete, children first
  const S = IN(`SELECT id FROM staff_members WHERE entity_id = ?1`);
  const C = IN(`SELECT id FROM clients WHERE entity_id = ?1`);
  const A = IN(`SELECT id FROM assignments WHERE entity_id = ?1`);
  const AD = IN(`SELECT id FROM admissions WHERE entity_id = ?1`);
  const BT = IN(`SELECT id FROM batches WHERE entity_id = ?1`);
  const ST = IN(`SELECT id FROM students WHERE entity_id = ?1`);
  const FA = IN(`SELECT id FROM faculties WHERE entity_id = ?1`);
  const U = IN(`SELECT id FROM users WHERE entity_id = ?1 AND role <> 'owner'`);
  // a login still linked from another record is switched off instead of deleted (D1 allows few UNIONs, so one check each)
  const usedElsewhere = ['call_logs.user_id', 'enquiries.assigned_to', 'faculties.user_id', 'field_visits.user_id', 'shift_handovers.from_user_id',
    'shift_handovers.to_user_id', 'staff_members.user_id', 'students.user_id']
    .map((x) => { const [tb, col] = x.split('.'); return `id NOT IN (SELECT ${col} FROM ${tb} WHERE ${col} IS NOT NULL)`; }).join(' AND ');
  const sql = [
    `UPDATE placements SET staff_member_id = NULL WHERE entity_id <> ?1 AND staff_member_id IN ${S}`,
    `DELETE FROM placements WHERE entity_id = ?1`,
    `DELETE FROM client_reviews WHERE entity_id = ?1 OR assignment_id IN ${A} OR client_id IN ${C} OR staff_member_id IN ${S}`,
    `DELETE FROM attendances WHERE assignment_id IN ${A} OR staff_member_id IN ${S}`,
    `DELETE FROM punches WHERE entity_id = ?1`,
    `DELETE FROM invoices WHERE entity_id = ?1 OR client_id IN ${C} OR assignment_id IN ${A}`,
    `DELETE FROM salaries WHERE entity_id = ?1`,
    `DELETE FROM advances WHERE entity_id = ?1`,
    `DELETE FROM staff_documents WHERE entity_id = ?1 OR staff_member_id IN ${S}`,
    `DELETE FROM field_visits WHERE entity_id = ?1 OR client_id IN ${C}`,
    `DELETE FROM call_logs WHERE entity_id = ?1`,
    `DELETE FROM shift_handovers WHERE entity_id = ?1`,
    `DELETE FROM visitors WHERE entity_id = ?1`,
    `DELETE FROM alerts WHERE entity_id = ?1`,
    `DELETE FROM detail_updates WHERE entity_id = ?1`,
    `DELETE FROM audit_logs WHERE entity_id = ?1`,
    `DELETE FROM daily_closings WHERE account_id IN (SELECT id FROM accounts WHERE entity_id = ?1)`,
    `DELETE FROM transactions WHERE entity_id = ?1`,
    // academy records, if this business has any
    `DELETE FROM certificates WHERE entity_id = ?1 OR admission_id IN ${AD} OR student_id IN ${ST}`,
    `DELETE FROM fee_installments WHERE admission_id IN ${AD}`,
    `DELETE FROM class_attendances WHERE admission_id IN ${AD} OR batch_id IN ${BT}`,
    `DELETE FROM assessments WHERE admission_id IN ${AD}`,
    `DELETE FROM faculty_sessions WHERE faculty_id IN ${FA} OR batch_id IN ${BT}`,
    `DELETE FROM admissions WHERE entity_id = ?1 OR student_id IN ${ST} OR batch_id IN ${BT}`,
    `DELETE FROM student_documents WHERE student_id IN ${ST}`,
    `UPDATE staff_members SET student_id = NULL WHERE student_id IN ${ST}`,
    `UPDATE placements SET admission_id = NULL WHERE admission_id IN ${AD}`,
    `DELETE FROM placements WHERE student_id IN ${ST}`,
    `DELETE FROM batches WHERE entity_id = ?1`,
    `UPDATE enquiries SET client_id = NULL WHERE entity_id <> ?1 AND client_id IN ${C}`,
    `DELETE FROM enquiries WHERE entity_id = ?1`,
    `DELETE FROM students WHERE entity_id = ?1`,
    `DELETE FROM faculties WHERE entity_id = ?1`,
    `DELETE FROM home_checks WHERE entity_id = ?1`,
    `DELETE FROM user_roles WHERE entity_id = ?1`,
    `DELETE FROM staff_entities WHERE entity_id = ?1 OR staff_member_id IN (SELECT id FROM staff_members WHERE entity_id = ?1)`,
    `DELETE FROM assignments WHERE entity_id = ?1`,
    `DELETE FROM staff_members WHERE entity_id = ?1`,
    `DELETE FROM clients WHERE entity_id = ?1`,
    // logins of this business (the owner is never removed)
    `DELETE FROM sessions WHERE user_id IN ${U}`,
    `DELETE FROM location_pings WHERE user_id IN ${U}`,
    `DELETE FROM branch_user WHERE user_id IN ${U}`,
    `DELETE FROM users WHERE entity_id = ?1 AND role <> 'owner' AND ${usedElsewhere}`,
    // still referenced by another business's records: switched off and stripped instead
    `UPDATE users SET is_active = 0, phone = NULL, email = 'removed-' || id || '@removed.invalid', password_hash = '!', api_token_hash = NULL WHERE entity_id = ?1 AND role <> 'owner'`,
    `DELETE FROM sequences WHERE key LIKE ?2`,
  ];
  await app.db.batch([app.db.d1.prepare('PRAGMA defer_foreign_keys = on'), ...sql.map((q) => q.includes("?2") ? app.db.d1.prepare(q).bind(E, `${code}-%`) : app.db.d1.prepare(q).bind(E))]);

  // 4. files (after the records are gone)
  for (let i = 0; i < keys.length; i += 1000) await app.env.FILES.delete(keys.slice(i, i + 1000)).catch(() => {});
  await app.audit('reset', 'entities', E, before, { backup }, E);
  await bumpLedger(app);
  return { before, backup, files: keys.length };
}
