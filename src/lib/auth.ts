// Passwords (PBKDF2-SHA256 via WebCrypto), session cookies and login throttling.
import type { Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import type { Db } from './db';
import type { User } from './access';
import { nowUtc, randomToken, sha256 } from './util';

const COOKIE = 'ch_sess';
const enc = new TextEncoder();
const b64 = (a: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(a)));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Workers cap PBKDF2 at 100k iterations */
const ITERATIONS = 100000;

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, key, 256);
  return `pbkdf2$${ITERATIONS}$${b64(salt)}$${b64(bits)}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, iter, saltB64, hashB64] = stored.split('$');
  if (algo !== 'pbkdf2') return false;
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unb64(saltB64), iterations: Number(iter) }, key, 256));
  const expected = unb64(hashB64);
  if (bits.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < bits.length; i++) diff |= bits[i] ^ expected[i];
  return diff === 0;
}

export type Session = { id: string; user_id: number; scope_entity_id: number | null; scope_branch_id: number | null };

export async function startSession(c: Context, db: Db, userId: number, remember: boolean, days = 30) {
  const token = randomToken();
  const hours = remember ? 24 * days : 12;
  const expires = new Date(Date.now() + hours * 3600_000);
  await db.insert('sessions', {
    id: await sha256(token), user_id: userId, ip: c.req.header('cf-connecting-ip') ?? null,
    user_agent: (c.req.header('user-agent') ?? '').slice(0, 200), expires_at: nowUtc(expires),
  });
  setCookie(c, COOKIE, token, { httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Lax', path: '/', expires: remember ? expires : undefined });
}

export async function loadSession(c: Context, db: Db): Promise<{ session: Session; user: User } | null> {
  const token = getCookie(c, COOKIE);
  if (!token) return null;
  const id = await sha256(token);
  // one round trip: session and its user together (every page runs this, so it matters for speed)
  const row = await db.first<any>(`SELECT u.*, s.id AS _sid, s.scope_entity_id AS _se, s.scope_branch_id AS _sb FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.id = ? AND s.expires_at > ? AND u.is_active = 1`, id, nowUtc());
  if (!row) return null;
  const { _sid, _se, _sb, ...user } = row;
  return { session: { id: _sid, user_id: user.id, scope_entity_id: _se, scope_branch_id: _sb }, user: user as User };
}

export async function endSession(c: Context, db: Db) {
  const token = getCookie(c, COOKIE);
  if (token) await db.run('DELETE FROM sessions WHERE id = ?', await sha256(token));
  deleteCookie(c, COOKIE, { path: '/' });
}

/** Simple lockout: 6 failures -> 5 minutes */
export async function tooManyAttempts(db: Db, key: string): Promise<boolean> {
  const row = await db.first<{ attempts: number; locked_until: string | null }>('SELECT * FROM login_attempts WHERE key = ?', key);
  return !!row?.locked_until && row.locked_until > nowUtc();
}

export async function recordFailure(db: Db, key: string) {
  await db.run(
    `INSERT INTO login_attempts (key, attempts) VALUES (?, 1)
     ON CONFLICT(key) DO UPDATE SET attempts = attempts + 1,
       locked_until = CASE WHEN attempts + 1 >= 6 THEN ? ELSE locked_until END`,
    key, nowUtc(new Date(Date.now() + 5 * 60_000)),
  );
}

export async function clearFailures(db: Db, key: string) {
  await db.run('DELETE FROM login_attempts WHERE key = ?', key);
}

/** Find a user by email or (last 10 digits of) mobile */
export async function findByLogin(db: Db, login: string): Promise<(User & { password_hash: string }) | null> {
  const v = login.trim().toLowerCase();
  if (v.includes('@')) return db.first('SELECT * FROM users WHERE lower(email) = ?', v);
  const d = v.replace(/\D/g, '').slice(-10);
  return d ? db.first('SELECT * FROM users WHERE phone = ?', d) : null;
}

export function homePath(role: string): string {
  return ({ nurse: '/field', staff: '/field', field_coordinator: '/field', student: '/portal', faculty: '/teach', client: '/family' } as Record<string, string>)[role] ?? '/';
}
