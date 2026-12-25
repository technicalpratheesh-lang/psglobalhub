// JSON API for the Android/iOS field app (true background GPS needs a native app).
// POST /api/v1/login {login, password} -> {token}; then send "Authorization: Bearer <token>".
import { Hono } from 'hono';
import type { HonoEnv } from './_shared';
import { UserError } from '../lib/app';
import type { User } from '../lib/access';
import { clearFailures, findByLogin, recordFailure, tooManyAttempts, verifyPassword } from '../lib/auth';
import { randomToken, sha256, today } from '../lib/util';
import { VISIT_TYPES } from '../lib/config';
import * as Field from '../services/field';

const api = new Hono<HonoEnv>();
const FIELD_ROLES = ['nurse', 'staff', 'field_coordinator', 'care_coordinator', 'branch_manager'];

api.onError((err, c) => {
  if (err instanceof UserError) return c.json({ message: err.message }, 422);
  console.error(err);
  return c.json({ message: 'Server error' }, 500);
});

const body = async (c: any): Promise<Record<string, any>> => {
  const ct = c.req.header('content-type') ?? '';
  if (ct.includes('application/json')) return c.req.json();
  return Object.fromEntries((await c.req.formData()).entries());
};

async function me(c: any, u: User) {
  const app = c.get('app');
  const duty = await Field.activeDuty(app, u);
  const att = duty ? await app.db.first('SELECT * FROM attendances WHERE assignment_id = ? AND date = ?', duty.id, today()) : null;
  return {
    id: u.id, name: u.name, role: u.role, ping_seconds: app.pingSeconds,
    duty: duty ? { id: duty.id, code: duty.duty_code, client: duty.client_name, address: duty.client_address, lat: duty.client_lat, lng: duty.client_lng, shift: duty.shift } : null,
    today: att ? { check_in: att.check_in_at, check_out: att.check_out_at } : null,
    open_visit: await app.db.value(`SELECT id FROM field_visits WHERE user_id = ? AND status = 'open'`, u.id),
  };
}

api.post('/login', async (c) => {
  const app = c.get('app');
  const d = await body(c);
  const key = `api:${c.req.header('cf-connecting-ip') ?? ''}`;
  if (await tooManyAttempts(app.db, key)) return c.json({ message: 'Too many attempts' }, 429);
  const u = await findByLogin(app.db, String(d.login ?? ''));
  if (!u || !u.is_active || !FIELD_ROLES.includes(u.role) || !(await verifyPassword(String(d.password ?? ''), u.password_hash))) {
    await recordFailure(app.db, key);
    return c.json({ message: 'Invalid login' }, 422);
  }
  await clearFailures(app.db, key);
  const token = randomToken(40);
  await app.db.run('UPDATE users SET api_token_hash = ?, last_login_at = ? WHERE id = ?', await sha256(token), app.now(), u.id);
  return c.json({ token, user: await me(c, u) });
});

/* Bearer token for everything below */
api.use('*', async (c, next) => {
  const app = c.get('app');
  const token = (c.req.header('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const u = token ? await app.db.first<User>('SELECT * FROM users WHERE api_token_hash = ? AND is_active = 1', await sha256(token)) : null;
  if (!u) return c.json({ message: 'Unauthenticated' }, 401);
  app.user = u;
  app.access.user = u;
  await next();
});

api.post('/logout', async (c) => {
  const app = c.get('app');
  await app.db.run('UPDATE users SET api_token_hash = NULL, sharing_location = 0 WHERE id = ?', app.user!.id);
  return c.json({ ok: true });
});

api.get('/me', async (c) => c.json(await me(c, c.get('app').user!)));

/** One fix, or a batch collected while offline: {points:[{lat,lng,accuracy,recorded_at}]} (max 500) */
api.post('/location', async (c) => {
  const app = c.get('app');
  const d = await body(c);
  const pts: any[] = Array.isArray(d.points) ? d.points : [d];
  if (!pts.length || pts.length > 500) return c.json({ message: 'Send 1–500 points' }, 422);
  let saved = 0;
  for (const p of pts) {
    const lat = Number(p.lat); const lng = Number(p.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) continue;
    await Field.ping(app, app.user!, { lat, lng, accuracy: p.accuracy != null ? Number(p.accuracy) : null, speed: p.speed != null ? Number(p.speed) : null, battery: p.battery != null ? Number(p.battery) : null, recorded_at: p.recorded_at ?? null }, 'app');
    saved++;
  }
  return c.json({ ok: true, saved });
});

api.post('/check-in', async (c) => {
  const app = c.get('app');
  const d = await body(c);
  const att = await Field.checkIn(app, app.user!, Number(d.lat), Number(d.lng), d.accuracy != null ? Number(d.accuracy) : null);
  return c.json({ ok: true, distance_m: att?.check_in_distance ?? null, flagged: !!att?.geo_flag });
});

api.post('/check-out', async (c) => {
  const app = c.get('app');
  const d = await body(c);
  await Field.checkOut(app, app.user!, Number(d.lat), Number(d.lng), d.accuracy != null ? Number(d.accuracy) : null);
  return c.json({ ok: true });
});

api.post('/visits', async (c) => {
  const app = c.get('app');
  const d = await body(c);
  if (!(d.work_type in VISIT_TYPES)) return c.json({ message: 'Invalid work_type' }, 422);
  const id = await Field.startVisit(app, app.user!, { work_type: d.work_type, client_id: d.client_id ? Number(d.client_id) : null, institution: d.institution ?? null, lat: d.lat != null ? Number(d.lat) : null, lng: d.lng != null ? Number(d.lng) : null });
  return c.json({ ok: true, visit_id: id });
});

api.post('/visits/:id/end', async (c) => {
  const app = c.get('app');
  const ct = c.req.header('content-type') ?? '';
  const fd = ct.includes('multipart') ? await c.req.formData() : null;
  const d = fd ? Object.fromEntries(fd.entries()) : await body(c);
  if (!d.outcome) return c.json({ message: 'outcome is required' }, 422);
  await Field.endVisit(app, app.user!, Number(c.req.param('id')), { outcome: String(d.outcome), follow_up_on: (d.follow_up_on as string) || null, lat: d.lat != null ? Number(d.lat) : null, lng: d.lng != null ? Number(d.lng) : null }, fd?.get('evidence'));
  return c.json({ ok: true });
});

api.post('/sos', async (c) => {
  const app = c.get('app');
  const d = await body(c);
  await Field.sos(app, app.user!, d.lat != null ? Number(d.lat) : null, d.lng != null ? Number(d.lng) : null, d.note ?? null);
  return c.json({ ok: true });
});

export default api;
