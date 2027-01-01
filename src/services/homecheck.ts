// Home check: an admin / manager sends a client to a (verified) field staff member, who visits the home and fills the
// care assessment (needs, home, ID, GPS). The office then verifies it (or sends it back) before a nurse is assigned.
// Field staff are verified first (ID, address, police clearance, smartphone + GPS, app training) — see FIELD_CHECKS.
import type { App } from '../lib/app';
import { UserError } from '../lib/app';
import { dmy, nowUtc, today } from '../lib/util';

export const FIELD_CHECKS: [string, string, boolean][] = [
  ['id', 'ID proof seen (original)', true],
  ['address', 'Home address verified', true],
  ['police', 'Police clearance certificate', true],
  ['phone', 'Smartphone with GPS and the app installed', true],
  ['training', 'Trained on home checks and care assessments', true],
  ['vehicle', 'Two-wheeler and driving licence (if they travel by bike)', false],
  ['reference', 'Reference checked', false],
];
export const MANAGERS = ['owner', 'entity_admin', 'branch_manager'];
export const isManager = (app: App) => app.access.isOwner || MANAGERS.includes(app.user?.role ?? '');

/** Office logins that can also be sent on a home check, beside the field coordinators */
export const OFFICE_VISITORS = ['staff', 'care_coordinator', 'reception', 'finance', 'branch_manager'];
const VISITORS = ['field_coordinator', ...OFFICE_VISITORS].map((r) => `'${r}'`).join(',');

/** Logins of the open business who can be sent on a home check (main role or a role there), with verification state */
export async function fieldStaff(app: App) {
  const e = app.access.entityIds(), b = app.access.branchIds();
  const ph = (xs: number[]) => xs.map(() => '?').join(',') || 'NULL';
  return app.db.all<any>(`SELECT u.id, u.name, u.role, u.phone, u.branch_id, u.field_verified_at, u.field_verify_json, u.is_active, vb.name AS verified_by_name,
      (SELECT COUNT(*) FROM home_checks h WHERE h.assigned_user_id = u.id AND h.status IN ('assigned','sent_back')) AS open_checks,
      (SELECT COUNT(*) FROM home_checks h WHERE h.assigned_user_id = u.id AND h.status = 'verified') AS done_checks
    FROM users u LEFT JOIN users vb ON vb.id = u.field_verified_by
    WHERE u.is_active = 1 AND (
      (u.role IN (${VISITORS}) AND u.entity_id IN (${ph(e)})${b ? ` AND (u.branch_id IS NULL OR u.branch_id IN (${ph(b)}))` : ''})
      OR u.id IN (SELECT ur.user_id FROM user_roles ur WHERE ur.active = 1 AND ur.role IN (${VISITORS}) AND ur.entity_id IN (${ph(e)})))
    ORDER BY u.role != 'field_coordinator', u.field_verified_at IS NULL, u.name`, ...e, ...(b ?? []), ...e);
}

export async function verifyFieldStaff(app: App, userId: number, ticked: string[], note: string | null) {
  const u = (await fieldStaff(app)).find((x) => x.id === userId);
  if (!u) throw new UserError('Not a field or office staff member of this business.');
  const missing = FIELD_CHECKS.filter(([k, , must]) => must && !ticked.includes(k)).map(([, l]) => l);
  const json = JSON.stringify({ ticked, note, by: app.user!.name, on: today() });
  if (missing.length) {
    await app.db.run('UPDATE users SET field_verify_json = ?, field_verified_at = NULL, field_verified_by = NULL WHERE id = ?', json, userId);
    await app.audit('field_check_saved', 'users', userId, null, { ticked, missing }, app.access.workspace?.id ?? null);
    return { verified: false, missing };
  }
  await app.db.run('UPDATE users SET field_verify_json = ?, field_verified_at = ?, field_verified_by = ? WHERE id = ?', json, nowUtc(), app.user!.id, userId);
  await app.audit('field_staff_verified', 'users', userId, null, { ticked, note }, app.access.workspace?.id ?? null);
  return { verified: true, missing: [] as string[] };
}

/** checksDone: the sender ticked "I have checked their ID, police clearance…" for a person not verified before */
export async function assign(app: App, clientId: number, userId: number, dueOn: string | null, instructions: string | null, checksDone = false) {
  const s = app.access.scope('t');
  const cl = await app.db.first<any>(`SELECT t.* FROM clients t WHERE ${s.sql} AND t.id = ?`, ...s.params, clientId);
  if (!cl) throw new UserError('Choose a client of this business.');
  const fs = (await fieldStaff(app)).find((x) => x.id === userId);
  if (!fs) throw new UserError('Choose a field or office staff member of this business.');
  if (dueOn && (!/^\d{4}-\d{2}-\d{2}$/.test(dueOn) || dueOn < today())) throw new UserError('Choose a due date from today.');
  if (await app.db.value(`SELECT id FROM home_checks WHERE client_id = ? AND status IN ('assigned','sent_back','submitted')`, cl.id)) throw new UserError('This client already has a home check in progress.');
  if (!fs.field_verified_at) {
    if (!checksDone) throw new UserError(`${fs.name} is not verified yet. Tick that you have checked their documents, or verify them under Home checks → Field & office staff.`);
    await verifyFieldStaff(app, userId, FIELD_CHECKS.filter(([, , must]) => must).map(([k]) => k), 'Confirmed while sending a home check');
  }
  const id = await app.insert('home_checks', { entity_id: cl.entity_id, branch_id: cl.branch_id, client_id: cl.id, assigned_user_id: fs.id, due_on: dueOn, instructions, status: 'assigned', created_by: app.user!.id });
  await app.alert('home_check', `Home check: ${cl.name}${cl.location ? `, ${cl.location}` : ''}${dueOn ? ` — by ${dmy(dueOn)}` : ''}`, {
    entity_id: cl.entity_id, branch_id: cl.branch_id, user_id: fs.id, url: `/care/assess/new?client_id=${cl.id}`, dedupe_key: `hc-${id}`,
    body: instructions ?? 'Visit the home, fill the care assessment with the GPS on, and send it.',
  });
  return id;
}

/** Called after a care assessment is saved: the open home check of this client for this person is now ready to verify */
export async function linkAssessment(app: App, clientId: number, assessmentId: number) {
  const h = await app.db.first<any>(`SELECT * FROM home_checks WHERE client_id = ? AND assigned_user_id = ? AND status IN ('assigned','sent_back') ORDER BY id DESC LIMIT 1`, clientId, app.user!.id);
  if (!h) return null;
  await app.patch('home_checks', h.id, { status: 'submitted', assessment_id: assessmentId, submitted_at: nowUtc() }, h);
  await app.alert('home_check_done', `Home check done — please verify`, { level: 'warning', entity_id: h.entity_id, branch_id: h.branch_id, url: `/home-checks?tab=verify`, dedupe_key: `hcd-${h.id}-${assessmentId}` });
  return h.id;
}

export async function decide(app: App, h: any, verify: boolean, note: string | null) {
  if (h.status !== 'submitted') throw new UserError('This home check is not waiting for verification.');
  if (!verify && !note) throw new UserError('Write what must be checked again.');
  if (verify) {
    await app.patch('home_checks', h.id, { status: 'verified', verified_by: app.user!.id, verified_at: nowUtc(), verify_note: note }, h);
    const cl = await app.db.find('clients', h.client_id);
    await app.patch('clients', cl.id, { home_checked_at: nowUtc() }, cl);
    if (h.assessment_id) await app.db.run(`UPDATE care_assessments SET status = 'reviewed', reviewed_by = ?, reviewed_at = ?, review_note = COALESCE(?, review_note), updated_at = CURRENT_TIMESTAMP WHERE id = ?`, app.user!.id, nowUtc(), note, h.assessment_id);
  } else {
    await app.patch('home_checks', h.id, { status: 'sent_back', verify_note: note }, h);
    await app.alert('home_check', `Home check sent back: ${note}`, { entity_id: h.entity_id, branch_id: h.branch_id, user_id: h.assigned_user_id, url: `/care/assess/new?client_id=${h.client_id}`, dedupe_key: `hcb-${h.id}-${nowUtc()}` });
  }
}

/** Home checks waiting for the signed-in person */
export const myChecks = (app: App) => app.db.all<any>(`SELECT h.*, c.name AS client_name, c.location, c.phone AS client_phone, c.address, c.lat, c.lng FROM home_checks h JOIN clients c ON c.id = h.client_id
  WHERE h.assigned_user_id = ? AND (h.status IN ('assigned','sent_back') OR (h.status = 'submitted' AND h.submitted_at >= datetime('now', '-7 days')))
  ORDER BY h.status = 'submitted', COALESCE(h.due_on, '9999'), h.id LIMIT 20`, app.user!.id);
