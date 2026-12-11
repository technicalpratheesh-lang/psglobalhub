// Academy calculations shared by screens and checks.
import type { App } from '../lib/app';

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
