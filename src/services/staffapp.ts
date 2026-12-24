// Staff app logic: nurse sign-up approval, open duties, daily work entries (internal staff), patients, location checks.
import type { App } from '../lib/app';
import { UserError } from '../lib/app';
import { DEFAULT_WORK_DUTIES, WORK_LOG_BACK_DAYS } from '../lib/config';
import { addDays, diffDays, distanceM, inr, monthEnd, monthStart, round2, today } from '../lib/util';
import { duties as dutyResource } from '../crud/resources/care';
import { bumpLedger } from '../lib/cache';
import * as Field from './field';

/** Store an optional PDF/photo; a wrong type or size becomes a normal message */
export async function upload(app: App, folder: string, file: unknown, imageOnly = false) {
  try { return await app.upload(folder, file, imageOnly); } catch (e) { throw new UserError((e as Error).message || 'The file could not be uploaded.'); }
}

/* ============================ who am I ============================ */

/** The staff record linked to the signed-in login (nurse, internal staff, coordinator) */
export async function myStaff(app: App) {
  if (!app.user) return null;
  return app.db.first<any>('SELECT * FROM staff_members WHERE user_id = ? ORDER BY id LIMIT 1', app.user.id);
}

/* ============================ location ============================ */

export type Gps = { lat: number | null; lng: number | null; accuracy: number | null };

export function readGps(f: FormData): Gps {
  const n = (k: string) => { const v = f.get(k); const x = v === null || v === '' ? NaN : Number(v); return Number.isFinite(x) ? x : null; };
  let lat = n('lat'), lng = n('lng');
  if (lat !== null && (Math.abs(lat) > 90)) lat = null;
  if (lng !== null && (Math.abs(lng) > 180)) lng = null;
  return { lat, lng, accuracy: n('accuracy') === null ? null : Math.round(n('accuracy')!) };
}

/** Field roles must send a location with every report; office staff filling a report at the office may not have one */
export function gpsRequired(app: App) {
  return ['nurse', 'staff', 'field_coordinator'].includes(app.user?.role ?? '');
}

/** Distance from the client's home and whether it is outside the geofence. Raises an office alert when it is. */
export async function checkPlace(app: App, gps: Gps, client: any, what: string, url: string) {
  if (gps.lat === null || gps.lng === null) {
    if (gpsRequired(app)) throw new UserError('Location is needed to submit this. Turn on GPS, allow location for this app and try again.');
    return { lat: null, lng: null, accuracy: null, distance_m: null, geo_flag: 0 };
  }
  const d = client ? distanceM(gps.lat, gps.lng, client.lat, client.lng) : null;
  const flag = d !== null && d > app.geofence ? 1 : 0;
  if (flag) {
    await app.alert('geofence', `${app.user!.name}: ${what} sent ${d} m away from ${client.name}`, {
      level: 'warning', entity_id: client.entity_id, branch_id: client.branch_id, url, dedupe_key: `geo-${url}`,
    });
  }
  // the position shows on the live map and in the day's route
  await Field.ping(app, app.user!, { lat: gps.lat, lng: gps.lng, accuracy: gps.accuracy }, 'report');
  return { lat: gps.lat, lng: gps.lng, accuracy: gps.accuracy, distance_m: d, geo_flag: flag };
}

/* ============================ patients ============================ */

/** Make sure a client's patient exists as a patient record (code = client code + -P1). Returns the first patient. */
export async function ensurePatient(app: App, client: any) {
  const first = await app.db.first<any>('SELECT * FROM patients WHERE client_id = ? ORDER BY id LIMIT 1', client.id);
  if (first) return first;
  if (!client.patient_name) return null;
  const id = await app.insert('patients', {
    entity_id: client.entity_id, branch_id: client.branch_id, client_id: client.id, patient_code: `${client.client_code}-P1`,
    name: client.patient_name, age: client.patient_age ?? null, gender: client.patient_gender ?? null,
    family_contact: client.phone ?? null, location: client.location ?? null, main_concern: client.condition ?? null,
  });
  return app.db.find('patients', id);
}

/** Add another patient for the same client (P2, P3 …) */
export async function addPatient(app: App, client: any, d: Record<string, any>) {
  const n = Number(await app.db.value('SELECT COUNT(*) FROM patients WHERE client_id = ?', client.id)) + 1;
  let code = `${client.client_code}-P${n}`;
  for (let i = n + 1; await app.db.value('SELECT id FROM patients WHERE patient_code = ?', code); i++) code = `${client.client_code}-P${i}`;
  return app.insert('patients', { entity_id: client.entity_id, branch_id: client.branch_id, client_id: client.id, patient_code: code, ...d });
}

/** Keep the first patient in step with the patient fields on the client form */
export async function syncPatientFromClient(app: App, clientId: number) {
  const c = await app.db.find('clients', clientId);
  if (!c?.patient_name) return;
  const p = await app.db.first<any>('SELECT * FROM patients WHERE client_id = ? ORDER BY id LIMIT 1', c.id);
  if (!p) { await ensurePatient(app, c); return; }
  const upd: Record<string, any> = {};
  if (p.name !== c.patient_name) upd.name = c.patient_name;
  if ((p.age ?? null) !== (c.patient_age ?? null) && c.patient_age != null) upd.age = c.patient_age;
  if (!p.gender && c.patient_gender) upd.gender = c.patient_gender;
  if (p.branch_id !== c.branch_id) upd.branch_id = c.branch_id;
  if (Object.keys(upd).length) await app.patch('patients', p.id, upd, p);
}

/**
 * May this person open the care forms of this client?
 * Office staff with the care module (in their branches); a nurse/staff member with a duty at the client now or in the
 * last 30 days; field coordinators in the client's branch.
 */
export async function canReachClient(app: App, clientId: number): Promise<any | null> {
  const c = await app.db.find('clients', clientId);
  if (!c || !app.user) return null;
  const u = app.user;
  if (app.can('care')) {
    if (app.access.isOwner) return c;
    const ok = app.access.allBranches.some((b) => b.id === c.branch_id) || (u.role === 'entity_admin' && u.entity_id === c.entity_id);
    return ok ? c : null;
  }
  if (u.role === 'client') return c.user_id === u.id ? c : null; // a family sees only its own client record
  // a home check sent to this person opens the client's forms to them
  if (await app.db.value(`SELECT id FROM home_checks WHERE client_id = ? AND assigned_user_id = ? AND status IN ('assigned','sent_back','submitted') LIMIT 1`, c.id, u.id)) return c;
  if (u.role === 'field_coordinator') return app.access.allBranches.some((b) => b.id === c.branch_id) ? c : null;
  // internal staff visit any customer of their own business
  if (u.role === 'staff') return u.entity_id === c.entity_id ? c : null;
  const duty = await app.db.value(
    `SELECT a.id FROM assignments a JOIN staff_members s ON s.id = a.staff_member_id WHERE s.user_id = ? AND a.client_id = ?
     AND (a.status = 'active' OR COALESCE(a.end_date, a.updated_at) >= ?) LIMIT 1`, u.id, c.id, addDays(today(), -30),
  );
  return duty ? c : null;
}

/* ============================ nurse sign-up ============================ */

export async function decideSignup(app: App, staffId: number, approve: boolean, note?: string | null) {
  const s = await app.db.find('staff_members', staffId);
  if (!s || s.approval !== 'pending') throw new UserError('This sign-up has already been handled.');
  if (approve) {
    if (!s.user_id && s.recruit_stage === 'applied') throw new UserError('This is a quick registration (name and mobile only). Send the full registration link from Recruitment first.');
    await app.patch('staff_members', s.id, { approval: 'approved', status: 'available', approved_by: app.user!.id, approved_at: app.now(), recruit_stage: 'approved' }, s);
    if (s.user_id) await app.alert('signup', 'Your registration is approved. Accept the staff agreement in My profile, then see and apply for open duties.', { user_id: s.user_id, entity_id: s.entity_id, url: '/jobs', level: 'success' });
  } else {
    await app.patch('staff_members', s.id, { approval: 'rejected', recruit_stage: 'rejected', status: 'inactive', approved_by: app.user!.id, approved_at: app.now(), notes: [s.notes, note ? `Sign-up rejected: ${note}` : 'Sign-up rejected'].filter(Boolean).join('\n') }, s);
    if (s.user_id) {
      await app.db.run('UPDATE users SET is_active = 0 WHERE id = ?', s.user_id);
      await app.db.run('DELETE FROM sessions WHERE user_id = ?', s.user_id);
    }
  }
}

/* ============================ open duties ============================ */

/** Open duties a nurse can see: their business, still open, not started more than 3 days ago */
export async function openDutiesFor(app: App, st: any) {
  return app.db.all<any>(
    `SELECT o.*, c.location AS area, c.lat, c.lng, p.age AS patient_age, p.gender AS patient_gender, p.main_concern, b.name AS branch_name,
       (SELECT status FROM duty_applications x WHERE x.open_duty_id = o.id AND x.staff_member_id = ?) AS my_status,
       (SELECT COUNT(*) FROM duty_applications x WHERE x.open_duty_id = o.id AND x.status = 'applied') AS applicants
     FROM open_duties o JOIN clients c ON c.id = o.client_id LEFT JOIN patients p ON p.id = o.patient_id LEFT JOIN branches b ON b.id = o.branch_id
     WHERE o.entity_id = ? AND o.status = 'open' AND o.start_date >= ? ORDER BY o.start_date, o.id`, st.id, st.entity_id, addDays(today(), -3),
  );
}

export async function applyForDuty(app: App, st: any, openId: number, note: string | null) {
  if (st.approval !== 'approved') throw new UserError('Your registration is waiting for approval by the office.');
  if (st.status === 'inactive' || st.status === 'leave') throw new UserError('You are marked inactive or on leave. Contact the office.');
  const o = await app.db.find('open_duties', openId);
  if (!o || o.entity_id !== st.entity_id || o.status !== 'open') throw new UserError('This duty is no longer open.');
  if (o.shift === '24h' && (await app.db.value(`SELECT id FROM assignments WHERE staff_member_id = ? AND status = 'active' AND shift = '24h'`, st.id)))
    throw new UserError('You already have a running 24-hour duty.');
  const ex = await app.db.first<any>('SELECT * FROM duty_applications WHERE open_duty_id = ? AND staff_member_id = ?', o.id, st.id);
  if (ex && ex.status !== 'withdrawn') throw new UserError('You have already applied for this duty.');
  if (ex) await app.patch('duty_applications', ex.id, { status: 'applied', note, decided_by: null, decided_at: null }, ex);
  else await app.insert('duty_applications', { open_duty_id: o.id, staff_member_id: st.id, note });
  await app.alert('duty_application', `${st.name} applied for open duty ${o.ref_no}`, { entity_id: o.entity_id, branch_id: o.branch_id, url: `/open-duties/${o.id}`, dedupe_key: `dapp-${o.id}-${st.id}-${Date.now()}` });
}

export async function withdrawApplication(app: App, st: any, openId: number) {
  const ex = await app.db.first<any>(`SELECT * FROM duty_applications WHERE open_duty_id = ? AND staff_member_id = ? AND status = 'applied'`, openId, st.id);
  if (!ex) throw new UserError('Nothing to withdraw.');
  await app.patch('duty_applications', ex.id, { status: 'withdrawn' }, ex);
}

/** Manager approves one applicant: the duty is created with the same checks as the Duties form */
export async function approveApplication(app: App, appId: number) {
  const a = await app.db.find('duty_applications', appId);
  const o = a ? await app.db.find('open_duties', a.open_duty_id) : null;
  if (!a || !o || a.status !== 'applied' || o.status !== 'open') throw new UserError('This application cannot be approved now.');
  const s = await app.db.find('staff_members', a.staff_member_id);
  const d: Record<string, any> = {
    entity_id: o.entity_id, branch_id: o.branch_id, client_id: o.client_id, staff_member_id: s.id, service_type: o.service_type,
    shift: o.shift, start_date: o.start_date < today() ? today() : o.start_date, end_date: o.end_date, cycle_days: o.cycle_days,
    client_rate: o.client_rate, staff_rate: o.staff_rate, status: 'active', auto_renew: o.end_date ? 0 : 1, billing_mode: 'per_day',
    notes: `From open duty ${o.ref_no}${o.requirements ? `\nRequirements: ${o.requirements}` : ''}`, scope: o.notes ?? null,
  };
  await dutyResource.beforeSave!(app, d, null, new FormData());
  const id = await app.insert('assignments', { ...d, duty_code: await app.nextCode(o.entity_id, 'DT'), created_by: app.user!.id });
  await dutyResource.afterSave!(app, id, d, true, new FormData());
  await app.patch('duty_applications', a.id, { status: 'approved', decided_by: app.user!.id, decided_at: app.now() }, a);
  await app.patch('open_duties', o.id, { status: 'filled', assignment_id: id }, o);
  const others = await app.db.all<any>(`SELECT x.*, s.user_id FROM duty_applications x JOIN staff_members s ON s.id = x.staff_member_id WHERE x.open_duty_id = ? AND x.id != ? AND x.status = 'applied'`, o.id, a.id);
  for (const x of others) {
    await app.db.run(`UPDATE duty_applications SET status = 'rejected', decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ?`, app.user!.id, app.now(), app.now(), x.id);
    if (x.user_id) await app.alert('duty_application', `Open duty ${o.ref_no} was given to another nurse.`, { user_id: x.user_id, entity_id: o.entity_id, url: '/jobs' });
  }
  if (s.user_id) await app.alert('duty_application', `You got duty ${o.ref_no}. It starts ${d.start_date}. Open the app for details.`, { user_id: s.user_id, entity_id: o.entity_id, url: '/field', level: 'success' });
  return id;
}

export async function rejectApplication(app: App, appId: number) {
  const a = await app.db.find('duty_applications', appId);
  if (!a || a.status !== 'applied') throw new UserError('This application cannot be changed now.');
  await app.patch('duty_applications', a.id, { status: 'rejected', decided_by: app.user!.id, decided_at: app.now() }, a);
  const s = await app.db.find('staff_members', a.staff_member_id);
  const o = await app.db.find('open_duties', a.open_duty_id);
  if (s?.user_id) await app.alert('duty_application', `Your application for ${o.ref_no} was not accepted.`, { user_id: s.user_id, entity_id: o.entity_id, url: '/jobs' });
}

/* ============================ daily work entries ============================ */

export async function workDuties(app: App, entityId: number): Promise<string[]> {
  const v = await app.db.value<string>('SELECT value FROM app_settings WHERE key = ?', `work_duties:${entityId}`);
  try { const l = v ? JSON.parse(v) : null; if (Array.isArray(l) && l.length) return l.map(String); } catch { /* default */ }
  return DEFAULT_WORK_DUTIES;
}

export async function setWorkDuties(app: App, entityId: number, list: string[]) {
  const clean = [...new Set(list.map((x) => x.trim()).filter(Boolean).map((x) => x.slice(0, 80)))].slice(0, 40);
  if (!clean.length) throw new UserError('Keep at least one duty in the list.');
  await app.db.run(`INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`, `work_duties:${entityId}`, JSON.stringify(clean), app.now());
}

const hm = (v: unknown) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(v ?? '').trim()); return m && Number(m[1]) < 24 && Number(m[2]) < 60 ? Number(m[1]) * 60 + Number(m[2]) : null; };

/** First day that counts for this staff member (no absent days before they joined or were approved) */
export function countsFrom(st: any): string {
  if (st.joined_on) return st.joined_on;
  return [st.approved_at?.slice(0, 10), st.created_at?.slice(0, 10)].filter(Boolean).sort().reverse()[0] ?? today();
}

export async function saveWorkLog(app: App, st: any, f: FormData, gps: Gps) {
  if (st.staff_type !== 'internal') throw new UserError('Daily work entry is for internal staff.');
  const date = String(f.get('date') ?? today());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today() || date < addDays(today(), -WORK_LOG_BACK_DAYS)) throw new UserError(`Choose today or a day in the last ${WORK_LOG_BACK_DAYS} days.`);
  const a = hm(f.get('in_time')), b = hm(f.get('out_time'));
  if (a === null || b === null) throw new UserError('Enter the in time and out time.');
  const minutes = b > a ? b - a : b + 1440 - a; // out after midnight counts as the next morning
  if (minutes > 20 * 60) throw new UserError('In and out time look wrong (more than 20 hours).');
  const list = await workDuties(app, st.entity_id);
  const picked = f.getAll('duty_types').map(String).filter((x) => list.includes(x));
  if (!picked.length) throw new UserError('Choose at least one duty from the list.');
  const details = String(f.get('details') ?? '').trim() || null;
  if (picked.includes('Other') && !details) throw new UserError('Describe the work in Details when you choose "Other".');
  if (gps.lat === null && gpsRequired(app)) throw new UserError('Location is needed to submit this. Turn on GPS, allow location for this app and try again.');
  const clientId = Number(f.get('client_id')) || null;
  if (clientId && !(await app.db.value('SELECT id FROM clients WHERE id = ? AND entity_id = ?', clientId, st.entity_id))) throw new UserError('Choose a client from your business.');
  const ex = await app.db.first<any>('SELECT * FROM work_logs WHERE staff_member_id = ? AND date = ?', st.id, date);
  if (ex?.status === 'approved') throw new UserError('This day is already approved. Ask your manager to change it.');
  const key = await upload(app, `work-logs/${st.id}`, f.get('doc'));
  const row = {
    in_time: String(f.get('in_time')), out_time: String(f.get('out_time')), minutes, duty_types: JSON.stringify(picked), details, client_id: clientId,
    lat: gps.lat, lng: gps.lng, accuracy: gps.accuracy, status: 'pending', decided_by: null, decided_at: null, decision_note: null,
    ...(key ? { doc_key: key } : {}),
  };
  if (gps.lat !== null && gps.lng !== null) await Field.ping(app, app.user!, { lat: gps.lat, lng: gps.lng, accuracy: gps.accuracy }, 'report');
  if (ex) await app.patch('work_logs', ex.id, row, ex);
  else await app.insert('work_logs', { entity_id: st.entity_id, branch_id: st.branch_id, staff_member_id: st.id, user_id: app.user!.id, date, ...row });
}

export async function decideWorkLog(app: App, id: number, approve: boolean, note: string | null) {
  const w = await app.db.find('work_logs', id);
  if (!w || w.status !== 'pending') throw new UserError('This entry is not waiting for approval.');
  const st = await app.db.find('staff_members', w.staff_member_id);
  if (st?.user_id === app.user!.id && !app.access.isOwner) throw new UserError('You cannot approve your own entry.');
  if (!approve && !note) throw new UserError('Give a reason when you reject an entry.');
  await app.patch('work_logs', w.id, { status: approve ? 'approved' : 'rejected', decided_by: app.user!.id, decided_at: app.now(), decision_note: note }, w);
  if (!approve && st?.user_id) await app.alert('work_log', `Your work entry for ${w.date} was rejected: ${note}`, { user_id: st.user_id, entity_id: w.entity_id, url: '/worklog', level: 'warning' });
}

export type DayState = 'present' | 'pending' | 'absent' | 'not_yet' | 'before_start';

/** Status of every day of a month for one internal staff member */
export async function monthDays(app: App, st: any, month: string): Promise<{ date: string; state: DayState; log: any | null }[]> {
  const from = monthStart(month), to = monthEnd(month), td = today(), start = countsFrom(st);
  const logs = await app.db.all<any>('SELECT * FROM work_logs WHERE staff_member_id = ? AND date BETWEEN ? AND ?', st.id, from, to);
  const by = new Map(logs.map((l) => [l.date, l]));
  const out: { date: string; state: DayState; log: any | null }[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const l = by.get(d) ?? null;
    let state: DayState;
    if (l) state = l.status === 'approved' ? 'present' : l.status === 'pending' ? 'pending' : 'absent';
    else if (d < start) state = 'before_start';
    else if (d >= td) state = 'not_yet';
    else state = 'absent';
    out.push({ date: d, state, log: l });
  }
  return out;
}

export function summarise(days: { state: DayState }[]) {
  const n = (s: DayState) => days.filter((d) => d.state === s).length;
  return { present: n('present'), pending: n('pending'), absent: n('absent') };
}

/** Draft monthly salaries for internal staff: monthly salary ÷ days in the month × approved days */
export async function internalPayroll(app: App, entityId: number, month: string) {
  const from = monthStart(month), to = monthEnd(month);
  if (to >= today()) throw new UserError('Make salaries after the month has ended.');
  const staff = await app.db.all<any>(`SELECT * FROM staff_members WHERE entity_id = ? AND staff_type = 'internal' AND approval = 'approved'`, entityId);
  const made: string[] = [], skipped: string[] = [];
  for (const st of staff) {
    if (!(Number(st.monthly_salary) > 0)) { skipped.push(`${st.name} (no monthly salary set)`); continue; }
    if (await app.db.value(`SELECT id FROM salaries WHERE payee_type = 'staff' AND payee_id = ? AND assignment_id IS NULL AND period_start = ? AND status != 'cancelled'`, st.id, from)) continue;
    const days = await monthDays(app, st, from);
    const s = summarise(days);
    if (s.pending) { skipped.push(`${st.name} (${s.pending} entr${s.pending === 1 ? 'y' : 'ies'} still waiting for approval)`); continue; }
    if (days.every((d) => d.state === 'before_start')) continue;
    if (!s.present) { skipped.push(`${st.name} (no approved days)`); continue; }
    const dim = diffDays(from, to) + 1;
    const rate = round2(Number(st.monthly_salary) / dim);
    const gross = round2(rate * s.present);
    const adv = Math.min(Number((await app.db.value(`SELECT COALESCE(SUM(amount - recovered), 0) FROM advances WHERE payee_type = 'staff' AND payee_id = ?`, st.id)) ?? 0), gross);
    await app.insert('salaries', {
      entity_id: st.entity_id, branch_id: st.branch_id, payee_type: 'staff', payee_id: st.id, payee_name: st.name, assignment_id: null,
      period_start: from, period_end: to, due_on: addDays(to, 5), units: s.present, unit_label: 'days', rate, gross, advance_deduction: adv, net: round2(gross - adv),
      breakdown: `Monthly salary ${inr(st.monthly_salary)} ÷ ${dim} days × ${s.present} approved day(s); absent ${s.absent}${adv > 0 ? `; advance recovery ${inr(adv)}` : ''}`,
    });
    made.push(st.name);
  }
  if (made.length) await bumpLedger(app);
  return { made, skipped };
}
