// Location-locked attendance. Office staff: within 100 m of an office of their business. Shift nurses and field duty:
// within 100 m of the customer's home. 24-hour live-in duties keep the older rule (marked, with a distance warning).
import type { App } from '../lib/app';
import { UserError } from '../lib/app';
import type { User } from '../lib/access';
import { distanceM, nowUtc, today } from '../lib/util';
import { t } from '../i18n';
import * as Field from './field';

export const LOCK_M = 100;
export type Fix = { lat: number; lng: number; accuracy?: number | null };
export type Place = {
  kind: 'office' | 'customer'; name: string; lat: number | null; lng: number | null;
  entity_id: number; branch_id: number | null; client_id?: number | null; assignment_id?: number | null;
};

/** Refuses the mark unless the person is within 100 m of the place; returns the distance in metres. */
export function assertAt(fix: Fix, place: { name: string; lat: number | null; lng: number | null }): number {
  if (fix.accuracy != null && fix.accuracy > LOCK_M) {
    throw new UserError(t('Your location is not exact enough (within {m} m). Turn on GPS / precise location, go near a window and try again.', { m: Math.round(fix.accuracy) }));
  }
  if (place.lat == null || place.lng == null) throw new UserError(t('The location of {name} is not saved yet. Ask the office to add it.', { name: place.name }));
  const d = distanceM(fix.lat, fix.lng, place.lat, place.lng)!;
  if (d > LOCK_M) throw new UserError(t('You are {d} m from {name}. Attendance can be marked only within {m} m.', { d, name: place.name, m: LOCK_M }));
  return d;
}

/** A check-in still waiting for its check-out. After 18 hours it counts as forgotten and no longer blocks. */
export function openPunch(app: App, userId: number) {
  return app.db.first<any>(`SELECT * FROM punches WHERE user_id = ? AND out_at IS NULL AND in_at >= ? ORDER BY id DESC LIMIT 1`, userId, nowUtc(new Date(Date.now() - 18 * 3600_000)));
}

export async function recordIn(app: App, u: User, p: Place, fix: Fix, staffId: number | null) {
  if (await openPunch(app, u.id)) return;
  await app.insert('punches', {
    entity_id: p.entity_id, branch_id: p.branch_id, user_id: u.id, staff_member_id: staffId, date: today(), kind: p.kind,
    client_id: p.client_id ?? null, assignment_id: p.assignment_id ?? null, place: p.name,
    in_at: app.now(), in_lat: fix.lat, in_lng: fix.lng, in_distance: distanceM(fix.lat, fix.lng, p.lat, p.lng), in_accuracy: fix.accuracy != null ? Math.round(fix.accuracy) : null,
  });
}

export async function recordOut(app: App, punch: any, fix: Fix, distance: number | null) {
  await app.patch('punches', punch.id, { out_at: app.now(), out_lat: fix.lat, out_lng: fix.lng, out_distance: distance }, punch);
}

const nearest = (fix: Fix, places: Place[]) => places.filter((p) => p.lat != null && p.lng != null)
  .map((p) => ({ p, d: distanceM(fix.lat, fix.lng, p.lat, p.lng)! })).sort((a, b) => a.d - b.d)[0]?.p;

export const isNurse = (u: User, staff: any) => u.role === 'nurse' || staff?.staff_type === 'nurse';

/** Check in or out from the /punch page. mode 'field' = the person says they are on field duty at a customer's home.
 *  only.branchId = the office QR that was scanned; only.assignmentId = the duty link that was opened. */
export async function mark(app: App, u: User, fix: Fix, entityId: number, mode: 'office' | 'field', staff: any, only: { branchId?: number | null; assignmentId?: number | null } = {}): Promise<{ done: 'in' | 'out'; place: string }> {
  const open = await openPunch(app, u.id);
  if (open) {
    if (open.assignment_id) await Field.checkOut(app, u, fix.lat, fix.lng, fix.accuracy, open.assignment_id);
    else {
      const at = open.kind === 'office'
        ? await app.db.first<any>('SELECT lat, lng FROM branches WHERE id = ?', open.branch_id)
        : await app.db.first<any>('SELECT lat, lng FROM clients WHERE id = ?', open.client_id);
      await recordOut(app, open, fix, assertAt(fix, { name: open.place, lat: at?.lat ?? null, lng: at?.lng ?? null }));
    }
    return { done: 'out', place: open.place };
  }

  const nurse = isNurse(u, staff) || !!only.assignmentId;
  let places: Place[] = [];
  if (nurse || mode === 'field') {
    if (staff) {
      places = (await app.db.all<any>(
        `SELECT a.id, a.entity_id, a.branch_id, a.client_id, c.name, c.lat, c.lng FROM assignments a JOIN clients c ON c.id = a.client_id
         WHERE a.staff_member_id = ? AND a.status = 'active' AND a.start_date <= ?`, staff.id, today(),
      )).map((d) => ({ kind: 'customer', name: d.name, lat: d.lat, lng: d.lng, entity_id: d.entity_id, branch_id: d.branch_id, client_id: d.client_id, assignment_id: d.id }));
    }
    if (!nurse) {
      // field duty: any running customer of the business, looked up only around where the person is standing
      const near = await app.db.all<any>(
        `SELECT id, entity_id, branch_id, name, lat, lng FROM clients WHERE entity_id = ? AND status = 'active' AND lat BETWEEN ? AND ? AND lng BETWEEN ? AND ?`,
        entityId, fix.lat - 0.003, fix.lat + 0.003, fix.lng - 0.003, fix.lng + 0.003,
      );
      places.push(...near.filter((c) => !places.some((p) => p.client_id === c.id))
        .map((c): Place => ({ kind: 'customer', name: c.name, lat: c.lat, lng: c.lng, entity_id: c.entity_id, branch_id: c.branch_id, client_id: c.id })));
    }
    if (only.assignmentId) places = places.filter((p) => p.assignment_id === only.assignmentId);
    if (!places.length) throw new UserError(nurse ? t('No active duty is assigned to you. Contact the office.') : t('No customer home is within {m} m of you. Check that the location of the customer is saved.', { m: LOCK_M }));
  } else {
    places = (await app.db.all<any>('SELECT id, entity_id, name, lat, lng FROM branches WHERE entity_id = ? AND active = 1 AND (? IS NULL OR id = ?) ORDER BY id', entityId, only.branchId ?? null, only.branchId ?? null))
      .map((b) => ({ kind: 'office', name: `${b.name} ${t('office')}`, lat: b.lat, lng: b.lng, entity_id: b.entity_id, branch_id: b.id }));
    if (!places.some((p) => p.lat != null && p.lng != null)) throw new UserError(t('The office location is not saved yet. Ask the office to add it.'));
  }

  const place = nearest(fix, places) ?? places[0];
  assertAt(fix, place);
  if (place.assignment_id) await Field.checkIn(app, u, fix.lat, fix.lng, fix.accuracy, place.assignment_id);
  else await recordIn(app, u, place, fix, staff?.id ?? null);
  return { done: 'in', place: place.name };
}
