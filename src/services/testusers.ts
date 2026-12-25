// Test logins for trying every role in every business. All use one simple password and are removed in one click.
// Everything created here is labelled "TEST ·" and marked (emails @test.psglobalhub, legacy ids / refs 'TEST'),
// so removal finds exactly these records and nothing else.
import type { App } from '../lib/app';
import { hashPassword } from '../lib/auth';
import { addDays, today } from '../lib/util';

export const TEST_PASSWORD = '11223344';
export const TEST_DOMAIN = '@test.psglobalhub';

const CARE_ROLES = ['entity_admin', 'branch_manager', 'finance', 'reception', 'care_coordinator', 'field_coordinator', 'nurse'];
const ACADEMY_ROLES = ['entity_admin', 'branch_manager', 'finance', 'reception', 'faculty', 'student'];
const ROLE_NAME: Record<string, string> = {
  entity_admin: 'Admin', branch_manager: 'Manager', finance: 'Accounts', reception: 'Reception',
  care_coordinator: 'Care Coordinator', field_coordinator: 'Field Coordinator', nurse: 'Nurse', faculty: 'Faculty', student: 'Student',
};
// fictitious numbers: 90000 8 <business 1-3> <role 01-09>
const phoneFor = (entityIndex: number, roleIndex: number) => `900008${entityIndex}${String(roleIndex + 1).padStart(3, '0')}`;

export async function listTestUsers(app: App) {
  return app.db.all(
    `SELECT u.*, e.name AS entity_name, e.code AS entity_code, e.color, b.name AS branch_name FROM users u
     LEFT JOIN entities e ON e.id = u.entity_id LEFT JOIN branches b ON b.id = u.branch_id
     WHERE lower(u.email) LIKE ? ORDER BY u.entity_id, u.id`, `%${TEST_DOMAIN}`,
  );
}

/** Create the missing test users (running it twice creates nothing new) */
export async function createTestUsers(app: App) {
  const pw = await hashPassword(TEST_PASSWORD);
  const td = today();
  let made = 0;
  const entities = await app.db.all('SELECT * FROM entities WHERE active = 1 ORDER BY id');
  for (const [ei, e] of entities.entries()) {
    // the branch with the most staff/students (where testing makes most sense)
    const branch = await app.db.first(
      `SELECT b.* FROM branches b WHERE b.entity_id = ? ORDER BY (SELECT COUNT(*) FROM staff_members s WHERE s.branch_id = b.id) + (SELECT COUNT(*) FROM students s WHERE s.branch_id = b.id) DESC, b.id LIMIT 1`, e.id,
    );
    if (!branch) continue;
    const roles = e.kind === 'academy' ? ACADEMY_ROLES : CARE_ROLES;
    for (const [ri, role] of roles.entries()) {
      const email = `${role.replace(/_/g, '.')}.${String(e.code).toLowerCase()}${TEST_DOMAIN}`;
      if (await app.db.value('SELECT id FROM users WHERE lower(email) = ?', email)) continue;
      const phone = phoneFor(ei + 1, ri);
      if (await app.db.value('SELECT id FROM users WHERE phone = ?', phone)) continue; // never take a real person's number
      const name = `TEST · ${ROLE_NAME[role]} (${e.code})`;
      const uid = await app.insert('users', { name, role, email, phone, password_hash: pw, entity_id: e.id, branch_id: branch.id, is_active: 1 });
      made++;

      if (role === 'nurse') {
        // a nurse needs a staff record, a client and a duty for the field app (check-in / check-out)
        const sid = await app.insert('staff_members', {
          entity_id: e.id, branch_id: branch.id, user_id: uid, staff_code: await app.nextCode(e.id, 'ST'), legacy_id: `TEST-${uid}`, name, phone,
          gender: 'female', designation: 'Home Nurse', employment: 'temporary', daily_rate: 800, status: 'on_duty', verification: 'verified',
          notes: 'Test record — removed with the test users',
        });
        const cid = await app.insert('clients', {
          entity_id: e.id, branch_id: branch.id, client_code: await app.nextCode(e.id, 'CL'), legacy_id: `TEST-${uid}`, name: `TEST · Client (${e.code})`,
          phone: phoneFor(ei + 1, 50), patient_name: 'Test Patient', location: 'Test location — Kozhikode', lat: 11.2588, lng: 75.7804, status: 'active',
          notes: 'Test record — removed with the test users',
        });
        await app.insert('assignments', {
          entity_id: e.id, branch_id: branch.id, duty_code: await app.nextCode(e.id, 'DT'), client_id: cid, staff_member_id: sid,
          shift: 'day_12h', start_date: addDays(td, -2), cycle_days: 28, client_rate: 1200, staff_rate: 800, status: 'active',
          plan_name: 'TEST plan', auto_renew: 0, end_date: addDays(td, 20), legacy_ref: `TEST-${uid}`,
        });
      }
      if (role === 'faculty') {
        await app.insert('faculties', {
          entity_id: e.id, branch_id: branch.id, user_id: uid, faculty_code: await app.nextCode(e.id, 'FC'), name, phone,
          specialisation: 'Test', pay_type: 'per_session', rate: 0, status: 'active',
        });
      }
      if (role === 'student') {
        const stu = await app.insert('students', {
          entity_id: e.id, branch_id: branch.id, user_id: uid, student_code: await app.nextCode(e.id, 'SD'), name, phone,
          education: 'Plus Two', eligibility: 'eligible', status: 'admitted',
        });
        // join a running batch (no fee, so no money is involved) to try the student portal
        const batch = await app.db.first(`SELECT * FROM batches WHERE entity_id = ? AND status IN ('running','planned') ORDER BY status = 'running' DESC, start_date DESC LIMIT 1`, e.id);
        if (batch) {
          await app.insert('admissions', {
            entity_id: e.id, branch_id: batch.branch_id ?? branch.id, student_id: stu, batch_id: batch.id, admission_no: await app.nextCode(e.id, 'AD'),
            admitted_on: td, fee_total: 0, payment_plan: 'full', status: 'active', notes: 'Test admission — no fee',
          });
        }
      }
    }
  }
  return made;
}

/** Remove every test user and the records made for them. Money entries they made are listed, not deleted. */
export async function removeTestUsers(app: App) {
  const users = await listTestUsers(app);
  if (!users.length) return { removed: 0, kept: 0 };
  const ids = JSON.stringify(users.map((u) => u.id));
  const inUsers = `(SELECT value FROM json_each('${ids.replace(/'/g, '')}'))`;
  const testDuties = `(SELECT id FROM assignments WHERE legacy_ref LIKE 'TEST-%')`;
  const testStaff = `(SELECT id FROM staff_members WHERE legacy_id LIKE 'TEST-%' AND user_id IN ${inUsers})`;
  const testStudents = `(SELECT id FROM students WHERE user_id IN ${inUsers})`;
  const testFaculty = `(SELECT id FROM faculties WHERE user_id IN ${inUsers})`;
  const steps = [
    `DELETE FROM attendances WHERE assignment_id IN ${testDuties}`,
    `DELETE FROM invoices WHERE assignment_id IN ${testDuties} AND paid_amount = 0`,
    `DELETE FROM salaries WHERE assignment_id IN ${testDuties} AND status IN ('draft','cancelled')`,
    `DELETE FROM client_reviews WHERE assignment_id IN ${testDuties}`,
    `DELETE FROM assignments WHERE legacy_ref LIKE 'TEST-%' AND id NOT IN (SELECT assignment_id FROM invoices WHERE assignment_id IS NOT NULL) AND id NOT IN (SELECT assignment_id FROM salaries WHERE assignment_id IS NOT NULL)`,
    `UPDATE assignments SET status = 'cancelled' WHERE legacy_ref LIKE 'TEST-%'`,
    `DELETE FROM clients WHERE legacy_id LIKE 'TEST-%' AND id NOT IN (SELECT client_id FROM assignments) AND id NOT IN (SELECT client_id FROM invoices)`,
    `UPDATE clients SET status = 'closed' WHERE legacy_id LIKE 'TEST-%'`,
    `DELETE FROM staff_documents WHERE staff_member_id IN ${testStaff}`,
    `DELETE FROM staff_members WHERE legacy_id LIKE 'TEST-%' AND user_id IN ${inUsers} AND id NOT IN (SELECT staff_member_id FROM assignments) AND id NOT IN (SELECT staff_member_id FROM salaries WHERE staff_member_id IS NOT NULL)`,
    `UPDATE staff_members SET status = 'inactive', user_id = NULL WHERE legacy_id LIKE 'TEST-%' AND user_id IN ${inUsers}`,
    `DELETE FROM fee_installments WHERE admission_id IN (SELECT id FROM admissions WHERE student_id IN ${testStudents})`,
    `DELETE FROM admissions WHERE student_id IN ${testStudents} AND fee_paid = 0`,
    `DELETE FROM students WHERE id IN ${testStudents} AND id NOT IN (SELECT student_id FROM admissions)`,
    `UPDATE students SET status = 'dropped', user_id = NULL WHERE user_id IN ${inUsers}`,
    `DELETE FROM faculty_sessions WHERE faculty_id IN ${testFaculty}`,
    `DELETE FROM faculties WHERE user_id IN ${inUsers} AND id NOT IN (SELECT lead_faculty_id FROM batches WHERE lead_faculty_id IS NOT NULL)`,
    `UPDATE faculties SET status = 'inactive', user_id = NULL WHERE user_id IN ${inUsers}`,
    `DELETE FROM location_pings WHERE user_id IN ${inUsers}`,
    `DELETE FROM punches WHERE user_id IN ${inUsers}`,
    `DELETE FROM sessions WHERE user_id IN ${inUsers}`,
    `DELETE FROM branch_user WHERE user_id IN ${inUsers}`,
  ];
  for (const sql of steps) {
    try { await app.db.run(sql); } catch { /* a table the database does not have, or a record still in use: skip */ }
  }
  let removed = 0;
  let kept = 0;
  for (const u of users) {
    // anyone who left a trace in the books or the audit log stays (switched off), so "who did this" is never lost
    const used = await app.db.value(
      `SELECT 1 WHERE EXISTS (SELECT 1 FROM transactions WHERE created_by = ?1 OR approved_by = ?1) OR EXISTS (SELECT 1 FROM audit_logs WHERE user_id = ?1)
         OR EXISTS (SELECT 1 FROM salaries WHERE approved_by = ?1)`, u.id,
    ).catch(() => 1);
    try {
      if (used) throw new Error('keep');
      await app.db.run('DELETE FROM users WHERE id = ?', u.id);
      removed++;
    } catch {
      // still referenced (e.g. made a day-book entry): switch the login off and free the phone / email
      await app.db.run(`UPDATE users SET is_active = 0, phone = NULL, email = ?, name = ? WHERE id = ?`, `removed-${u.id}-${Date.now()}${TEST_DOMAIN}.off`, `${u.name} (removed)`, u.id);
      kept++;
    }
  }
  return { removed, kept };
}

/** Day-book entries made by test users (to be voided by hand: money records are never deleted automatically) */
export async function testEntries(app: App) {
  return app.db.all(
    `SELECT t.id, t.entity_id, t.voucher_no, t.date, t.amount, t.direction, t.status, e.code AS entity_code FROM transactions t JOIN users u ON u.id = t.created_by JOIN entities e ON e.id = t.entity_id
     WHERE lower(u.email) LIKE ? AND t.status NOT IN ('void','rejected') ORDER BY t.id DESC LIMIT 200`, `%${TEST_DOMAIN}%`,
  );
}
