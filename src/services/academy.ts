// Academy calculations shared by screens and checks.
import type { App } from '../lib/app';
import { today } from '../lib/util';

export async function attendancePercent(app: App, admissionId: number): Promise<number | null> {
  const r = await app.db.first<{ n: number; p: number }>(
    `SELECT COUNT(*) AS n, COALESCE(SUM(status IN ('present','late')),0) AS p FROM class_attendances WHERE admission_id = ?`, admissionId,
  );
  return r && r.n ? Math.round((r.p * 1000) / r.n) / 10 : null;
}

export async function scorePercent(app: App, admissionId: number): Promise<number | null> {
  const r = await app.db.first<{ m: number; x: number }>('SELECT COALESCE(SUM(marks),0) AS m, COALESCE(SUM(max_marks),0) AS x FROM assessments WHERE admission_id = ? AND marks IS NOT NULL', admissionId);
  return r && r.x > 0 ? Math.round((r.m * 1000) / r.x) / 10 : null;
}

export const netFee = (a: any) => Number(a.fee_total) - Number(a.discount);
export const feeBalance = (a: any) => netFee(a) - Number(a.fee_paid);

/** Turn a trained student into staff of Tata / DearCare Services: placement + staff record; the issued
 *  certificate is copied in as their caregiver certificate. Returns [placementId, staffId]. */
export async function placeAsStaff(app: App, st: any, entityId: number, opts: { position?: string | null; salary?: number | null; placedOn?: string; placementId?: number } = {}): Promise<[number, number]> {
  const existing = await app.db.value<number>('SELECT id FROM staff_members WHERE student_id = ? AND entity_id = ?', st.id, entityId);
  const adm = await app.db.first(`SELECT * FROM admissions WHERE student_id = ? ORDER BY (status = 'completed') DESC, id DESC LIMIT 1`, st.id);
  const placedOn = opts.placedOn ?? today();
  const pid = opts.placementId ?? await app.insert('placements', {
    entity_id: st.entity_id, student_id: st.id, admission_id: adm?.id ?? null, placed_entity_id: entityId, position: opts.position ?? 'Caregiver',
    placed_on: placedOn, salary: opts.salary ?? null, status: 'active', notes: 'One-click placement from the student page',
  });
  let sid = existing;
  if (!sid) {
    const branch = await app.db.first('SELECT id FROM branches WHERE entity_id = ? ORDER BY id LIMIT 1', entityId);
    sid = await app.insert('staff_members', {
      entity_id: entityId, branch_id: branch?.id ?? null, staff_code: await app.nextCode(entityId, 'ST'),
      name: st.name, phone: st.phone, gender: st.gender, dob: st.dob, designation: opts.position || 'Caregiver', employment: 'trainee',
      address: st.address, district: st.district, joined_on: placedOn, student_id: st.id, photo_key: st.photo_key ?? null,
      daily_rate: opts.salary ? Math.round((opts.salary / 28) * 100) / 100 : null, notes: `Placed from DearCare Academy (${st.student_code})`,
    });
    const cert = await app.db.first(`SELECT * FROM certificates WHERE student_id = ? AND status = 'issued' ORDER BY id DESC LIMIT 1`, st.id);
    if (cert) {
      const sm = await app.db.find('staff_members', sid);
      await app.insert('staff_documents', { entity_id: entityId, branch_id: sm.branch_id, staff_member_id: sid, doc_type: 'nursing_cert', reference: cert.certificate_no, issued_on: cert.issued_on, file_key: cert.file_key, notes: cert.title, created_by: app.user?.id ?? null });
    }
  }
  await app.db.update('placements', pid, { staff_member_id: sid });
  await app.db.run(`UPDATE students SET status = 'placed' WHERE id = ?`, st.id);
  return [pid, sid];
}
