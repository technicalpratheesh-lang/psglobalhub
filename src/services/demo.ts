// SYNTHETIC demo data for test copies only (fictitious names, 90000xxxxx phone numbers).
// Enabled only when wrangler.toml var ALLOW_DEMO = "true". Password for every demo login: Demo@1234
import type { App } from '../lib/app';
import { hashPassword } from '../lib/auth';
import { addDays, addMonths, monthStart, nowUtc, today } from '../lib/util';

export async function seedDemo(app: App): Promise<string> {
  const db = app.db;
  if (await db.value(`SELECT id FROM users WHERE email = 'manager@demo.test'`)) return 'Demo data is already loaded.';
  const pw = await hashPassword('Demo@1234');
  const owner = app.user!.id;
  const t = today();
  let phone = 9000000100;
  const user = (name: string, role: string, branch: number, entity: number, email: string | null, extra: Record<string, any> = {}) =>
    db.insert('users', { name, role, email, phone: String(phone++), password_hash: pw, entity_id: entity, branch_id: branch, is_active: 1, ...extra });

  await user('Demo Branch Manager', 'branch_manager', 1, 1, 'manager@demo.test');
  await user('Demo Finance', 'finance', 1, 1, 'finance@demo.test');
  await user('Demo Reception', 'reception', 1, 1, 'reception@demo.test');
  await user('Demo Field Coordinator', 'field_coordinator', 1, 1, 'field@demo.test', { last_lat: 11.2588, last_lng: 75.7804, last_seen_at: nowUtc(), sharing_location: 1 });

  const places: [number, number, string][] = [[11.2588, 75.7804, 'Nadakkavu'], [11.2731, 75.83, 'Medical College'], [11.051, 76.0711, 'Malappuram town'], [11.24, 75.79, 'Mankavu'], [11.31, 75.77, 'West Hill']];
  const cl = await app.reserveCodes(1, 'CL', 8);
  const st = await app.reserveCodes(1, 'ST', 8);
  const dt = await app.reserveCodes(1, 'DT', 8);
  for (let i = 1; i <= 8; i++) {
    const branch = i <= 5 ? 1 : 2;
    const [lat, lng, area] = places[i % 5];
    const clientId = await db.insert('clients', { entity_id: 1, branch_id: branch, client_code: cl[i - 1], name: `Demo Family ${i}`, phone: `90000002${String(i).padStart(2, '0')}`, patient_name: `Demo Patient ${i}`, patient_age: 60 + i, service_type: i % 2 ? 'elderly_care' : 'home_nursing', location: area, lat, lng, status: 'active' });
    const uid = await user(`Demo Nurse ${i}`, 'nurse', branch, 1, null, { last_lat: lat + 0.0004 * i, last_lng: lng + 0.0003, last_seen_at: nowUtc(new Date(Date.now() - i * 4 * 60000)), sharing_location: i < 6 ? 1 : 0 });
    const staffId = await db.insert('staff_members', { entity_id: 1, branch_id: branch, user_id: uid, staff_code: st[i - 1], name: `Demo Nurse ${i}`, phone: String(phone - 1), gender: 'female', employment: 'temporary', daily_rate: 700, status: 'on_duty', verification: 'verified' });
    const start = addDays(t, -(20 + i * 3));
    const dutyId = await db.insert('assignments', { entity_id: 1, branch_id: branch, duty_code: dt[i - 1], client_id: clientId, staff_member_id: staffId, service_type: 'home_nursing', shift: '24h', start_date: start, cycle_days: 28, client_rate: 1100, staff_rate: 700, status: 'active', created_by: owner });
    const stmts: D1PreparedStatement[] = [];
    for (let d = start; d < t; d = addDays(d, 1)) stmts.push(db.insertStmt('attendances', { assignment_id: dutyId, staff_member_id: staffId, date: d, status: Number(d.slice(8)) % 13 === 0 ? 'absent' : 'present' }));
    for (let k = 0; k < 12; k++) stmts.push(db.insertStmt('location_pings', { user_id: uid, lat: lat + 0.001 * k, lng: lng + 0.0007 * k, accuracy: 15, recorded_at: nowUtc(new Date(Date.now() - (120 - k * 10) * 60000)) }));
    await db.batch(stmts);
  }

  const eq = await app.reserveCodes(1, 'EQ', 5);
  await db.batch(['call', 'facebook', 'website', 'whatsapp', 'referral'].map((src, i) => db.insertStmt('enquiries', {
    entity_id: 1, branch_id: 1, enquiry_code: eq[i], name: `Demo Enquiry ${i}`, phone: `90000004${i}0`, interest: i === 4 ? 'academy_course' : 'care_service', service_type: 'elderly_care',
    source: src, status: ['new', 'contacted', 'follow_up', 'converted', 'new'][i], follow_up_on: addDays(t, -(i % 2)), created_by: owner,
  })));

  const bank = await db.value<number>(`SELECT id FROM accounts WHERE entity_id = 1 AND type = 'bank'`);
  const tx: D1PreparedStatement[] = [];
  for (let m = 1; m <= 6; m++) {
    for (const [dir, cat, amt] of [['in', 'client_receipt', 85000], ['out', 'staff_salary', 52000], ['out', 'rent', 12000]] as const) {
      tx.push(db.insertStmt('transactions', {
        entity_id: 1, branch_id: 1, account_id: bank, voucher_no: await app.nextCode(1, dir === 'in' ? 'RV' : 'PV', true), date: addDays(addMonths(monthStart(t), -(m - 1)), 5),
        direction: dir, category: cat, amount: amt + m * 1000, party_name: 'Demo', reference: `DEMO-${m}-${cat}`, status: 'approved', created_by: owner, approved_by: owner, approved_at: nowUtc(),
      }));
    }
  }
  await db.batch(tx);

  // Academy
  await db.run(`UPDATE courses SET fee = 15000 WHERE entity_id = 3`);
  const course = await db.value<number>('SELECT id FROM courses WHERE entity_id = 3 LIMIT 1');
  const fac = await db.insert('faculties', { entity_id: 3, branch_id: 6, faculty_code: await app.nextCode(3, 'FC'), name: 'Demo Faculty', phone: '9000000500', pay_type: 'per_session', rate: 800, specialisation: 'Geriatric care' });
  const batch = await db.insert('batches', { entity_id: 3, branch_id: 6, course_id: course, lead_faculty_id: fac, batch_code: await app.nextCode(3, 'BT'), start_date: addDays(t, -10), end_date: addDays(t, 5), capacity: 25, status: 'running' });
  const acadBank = await db.value<number>(`SELECT id FROM accounts WHERE entity_id = 3 AND type = 'bank'`);
  const sd = await app.reserveCodes(3, 'SD', 5);
  const ad = await app.reserveCodes(3, 'AD', 5);
  for (let i = 1; i <= 5; i++) {
    const sid = await db.insert('students', { entity_id: 3, branch_id: 6, student_code: sd[i - 1], name: `Demo Student ${i}`, phone: `90000006${String(i).padStart(2, '0')}`, education: 'Plus Two', eligibility: 'eligible', status: 'admitted' });
    const aid = await db.insert('admissions', { entity_id: 3, branch_id: 6, student_id: sid, batch_id: batch, admission_no: ad[i - 1], admitted_on: addDays(t, -12), fee_total: 15000, payment_plan: i === 5 ? 'salary_deduction' : 'installments', fee_paid: 7500 });
    await db.batch([
      db.insertStmt('fee_installments', { admission_id: aid, seq: 1, due_on: addDays(t, -12), amount: 7500, paid: 7500, status: 'paid' }),
      db.insertStmt('fee_installments', { admission_id: aid, seq: 2, due_on: addDays(t, 18), amount: 7500 }),
      db.insertStmt('transactions', { entity_id: 3, branch_id: 6, account_id: acadBank, voucher_no: await app.nextCode(3, 'RV', true), date: addDays(t, -12), direction: 'in', category: 'course_fee', amount: 7500, party_name: `Demo Student ${i}`, batch_id: batch, status: 'approved', approved_at: nowUtc() }),
    ]);
  }
  await db.batch([1, 2, 3, 4, 5, 6].map((i) => db.insertStmt('faculty_sessions', { faculty_id: fac, batch_id: batch, date: addDays(t, -i), session_type: i % 2 ? 'theory' : 'practical', hours: 2, topic: `Demo topic ${i}` })));
  return 'Demo data loaded. Demo logins use password Demo@1234 (manager@demo.test, finance@demo.test, reception@demo.test, field@demo.test, nurses 9000000104+).';
}
