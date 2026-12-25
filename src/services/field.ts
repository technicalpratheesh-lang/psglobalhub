// Live location, GPS check-in/out with geofence, field visits and SOS. Shared by the web field app and the mobile API.
import type { App } from '../lib/app';
import type { User } from '../lib/access';
import { UserError } from '../lib/app';
import { t } from '../i18n';
import { assertAt, openPunch, recordIn, recordOut } from './punch';
import { addDays, distanceM, label, nowUtc, parseUtc, today } from '../lib/util';
import { FIELD_ALLOWANCE } from '../lib/config';

export type Fix = { lat: number; lng: number; accuracy?: number | null; speed?: number | null; battery?: number | null; recorded_at?: string | null };

export async function ping(app: App, u: User, d: Fix, source = 'web') {
  let at = d.recorded_at ? nowUtc(new Date(d.recorded_at)) : nowUtc();
  if (at > nowUtc(new Date(Date.now() + 120_000)) || at === 'Invalid Date') at = nowUtc();
  if ((d.accuracy ?? 0) <= 1000) {
    await app.db.insert('location_pings', { user_id: u.id, lat: d.lat, lng: d.lng, accuracy: d.accuracy ?? null, speed: d.speed ?? null, battery: d.battery ?? null, source, recorded_at: at });
  }
  if (!u.last_seen_at || at >= u.last_seen_at) {
    await app.db.run(
      `UPDATE users SET last_lat = ?, last_lng = ?, last_accuracy = ?, last_battery = COALESCE(?, last_battery), last_seen_at = ?, sharing_location = 1 WHERE id = ?`,
      d.lat, d.lng, d.accuracy ?? null, d.battery ?? null, at, u.id,
    );
    Object.assign(u, { last_lat: d.lat, last_lng: d.lng, last_seen_at: at });
  }
}

/** Current active duty of a nurse (via the staff record linked to the login). One that has started comes before an upcoming one. */
export async function activeDuty(app: App, u: User) {
  return app.db.first(
    `SELECT a.*, c.name AS client_name, c.patient_name, c.location AS client_location, c.address AS client_address, c.lat AS client_lat, c.lng AS client_lng
     FROM assignments a JOIN clients c ON c.id = a.client_id JOIN staff_members s ON s.id = a.staff_member_id
     WHERE s.user_id = ? AND a.status = 'active' ORDER BY a.start_date > ?, a.start_date DESC LIMIT 1`, u.id, today(),
  );
}

/** A check-in still waiting for its check-out: today's, or yesterday's for a night / 24-hour shift that ran past midnight. */
export async function openCheckIn(app: App, assignmentId: number) {
  return app.db.first(
    `SELECT * FROM attendances WHERE assignment_id = ? AND date >= ? AND check_in_at IS NOT NULL AND check_out_at IS NULL ORDER BY date DESC LIMIT 1`,
    assignmentId, addDays(today(), -1),
  );
}

/** One of the signed-in nurse's own duties (the current one unless a duty is named) */
async function ownDuty(app: App, u: User, assignmentId?: number | null) {
  if (!assignmentId) return activeDuty(app, u);
  return app.db.first(
    `SELECT a.*, c.name AS client_name, c.lat AS client_lat, c.lng AS client_lng FROM assignments a JOIN clients c ON c.id = a.client_id
     JOIN staff_members s ON s.id = a.staff_member_id WHERE s.user_id = ? AND a.id = ?`, u.id, assignmentId,
  );
}

const home = (duty: any) => ({ name: duty.client_name, lat: duty.client_lat, lng: duty.client_lng });

export async function checkIn(app: App, u: User, lat: number, lng: number, accuracy?: number | null, assignmentId?: number | null) {
  const duty = await ownDuty(app, u, assignmentId);
  if (!duty) throw new UserError('No active duty is assigned to you. Contact the office.');
  if (duty.start_date > today()) throw new UserError('Your duty has not started yet.');
  const fix = { lat, lng, accuracy };
  // shift duties (not 24-hour live-in) can be marked only at the customer's home
  if (duty.shift !== '24h') assertAt(fix, home(duty));
  const open = await openPunch(app, u.id);
  if (open && open.assignment_id !== duty.id) throw new UserError(t('Check out from {name} first.', { name: open.place }));
  const punch = () => recordIn(app, u, { kind: 'customer', ...home(duty), entity_id: duty.entity_id, branch_id: duty.branch_id, client_id: duty.client_id, assignment_id: duty.id }, fix, duty.staff_member_id);
  const existing = await app.db.first('SELECT * FROM attendances WHERE assignment_id = ? AND date = ?', duty.id, today());
  if (existing?.check_in_at) {
    if (existing.check_out_at) await punch(); // a second visit the same day: timed in the location log, the day is already marked
    return existing;
  }
  const dist = distanceM(lat, lng, duty.client_lat, duty.client_lng);
  const flag = dist !== null && dist > app.geofence ? 1 : 0;
  const row = { staff_member_id: duty.staff_member_id, status: 'present', check_in_at: app.now(), check_in_lat: lat, check_in_lng: lng, check_in_distance: dist, geo_flag: flag };
  if (existing) await app.patch('attendances', existing.id, row, existing);
  else await app.insert('attendances', { assignment_id: duty.id, date: today(), ...row });
  await punch();
  await ping(app, u, { lat, lng, accuracy });
  if (flag) {
    await app.alert('geofence', `${u.name} checked in ${dist} m away from ${duty.client_name}`, {
      level: 'warning', entity_id: duty.entity_id, branch_id: duty.branch_id, url: `/m/duties/${duty.id}`, dedupe_key: `geo-${duty.id}-${today()}`,
    });
  }
  return app.db.first('SELECT * FROM attendances WHERE assignment_id = ? AND date = ?', duty.id, today());
}

export async function checkOut(app: App, u: User, lat: number, lng: number, accuracy?: number | null, assignmentId?: number | null) {
  const open = await openPunch(app, u.id);
  const duty = await ownDuty(app, u, assignmentId ?? open?.assignment_id);
  if (!duty) throw new UserError('No active duty.');
  // the day already has an automatic "present" mark, so only a real check-in can be checked out
  const att = await openCheckIn(app, duty.id);
  const punch = open?.assignment_id === duty.id ? open : null;
  if (!att && !punch) throw new UserError('Check in first.');
  const fix = { lat, lng, accuracy };
  const distance = duty.shift !== '24h' ? assertAt(fix, home(duty)) : distanceM(lat, lng, duty.client_lat, duty.client_lng);
  if (att) await app.patch('attendances', att.id, { check_out_at: app.now(), check_out_lat: lat, check_out_lng: lng }, att);
  if (punch) await recordOut(app, punch, fix, distance);
  await ping(app, u, { lat, lng });
}

export async function startVisit(app: App, u: User, d: { work_type: string; client_id?: number | null; institution?: string | null; lat?: number | null; lng?: number | null }) {
  const open = await app.db.first(`SELECT * FROM field_visits WHERE user_id = ? AND status = 'open'`, u.id);
  if (open) throw new UserError('Finish your open visit first.');
  if (d.client_id && !(await app.db.value('SELECT id FROM clients WHERE id = ? AND branch_id = ?', d.client_id, u.branch_id))) throw new UserError('Choose a client from your branch.');
  const entityId = u.entity_id ?? (await app.db.value<number>('SELECT entity_id FROM branches WHERE id = ?', u.branch_id));
  const id = await app.insert('field_visits', {
    entity_id: entityId, branch_id: u.branch_id, user_id: u.id, client_id: d.client_id || null, institution: d.institution || null,
    work_type: d.work_type, started_at: app.now(), start_lat: d.lat ?? null, start_lng: d.lng ?? null, status: 'open',
  });
  if (d.lat != null && d.lng != null) await ping(app, u, { lat: d.lat, lng: d.lng });
  return id;
}

export async function endVisit(app: App, u: User, visitId: number, d: { outcome: string; follow_up_on?: string | null; lat?: number | null; lng?: number | null }, evidence?: unknown) {
  const v = await app.db.find('field_visits', visitId);
  if (!v || v.user_id !== u.id || v.status !== 'open') throw new UserError('That visit is not open.');
  // one paid visit claim per client per day prevents duplicate claims
  const dupe = v.client_id ? await app.db.value(
    `SELECT id FROM field_visits WHERE user_id = ? AND client_id = ? AND date(started_at) = date(?) AND status IN ('submitted','approved') AND claim_amount > 0`, u.id, v.client_id, v.started_at,
  ) : null;
  const key = await app.upload('field-visits', evidence);
  await app.patch('field_visits', v.id, {
    ended_at: app.now(), end_lat: d.lat ?? null, end_lng: d.lng ?? null, outcome: d.outcome, follow_up_on: d.follow_up_on || null,
    status: 'submitted', claim_amount: !dupe && v.work_type === 'client_visit' ? FIELD_ALLOWANCE.perVisit : 0, ...(key ? { evidence_key: key } : {}),
  }, v);
}

export async function sos(app: App, u: User, lat: number | null, lng: number | null, note: string | null) {
  if (lat != null && lng != null) await ping(app, u, { lat, lng });
  const duty = await activeDuty(app, u);
  await app.alert('sos', `SOS from ${u.name}`, {
    level: 'critical', entity_id: duty?.entity_id ?? u.entity_id, branch_id: duty?.branch_id ?? u.branch_id, url: `/live?focus=${u.id}`,
    body: [duty ? `On duty at ${duty.client_name}.` : '', note ?? '', lat != null ? `Location: https://www.google.com/maps?q=${lat},${lng}` : ''].filter(Boolean).join(' '),
  });
}

export function liveStatus(lastSeen: string | null): 'live' | 'idle' | 'offline' {
  if (!lastSeen) return 'offline';
  const mins = (Date.now() - parseUtc(lastSeen).getTime()) / 60000;
  return mins <= 5 ? 'live' : mins <= 30 ? 'idle' : 'offline';
}

export const visitLabel = (t: string) => label(t);
