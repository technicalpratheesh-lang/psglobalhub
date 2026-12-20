// Staff / nurse logins from the share link: the login is created automatically and the person gets a ONE-TIME sign-in
// link (valid 7 days). Opening it signs them in once and makes them set their own password. No password travels over
// WhatsApp. The link is single-use: GET only shows a "Continue" button (so WhatsApp link previews never use it up).
import type { Context } from 'hono';
import type { App } from '../lib/app';
import { UserError } from '../lib/app';
import { hashPassword, startSession } from '../lib/auth';
import { nowUtc, phone10, randomToken } from '../lib/util';

const DAYS = 7;

export function staffRole(st: any) {
  if (/coordinator/i.test(st.designation ?? '')) return 'field_coordinator';
  return st.staff_type === 'internal' ? 'staff' : 'nurse';
}

/** The staff member's login, created when missing (random password nobody knows + must set their own). */
export async function ensureLogin(app: App, st: any): Promise<{ user: any; created: boolean }> {
  if (st.user_id) {
    const u = await app.db.first<any>('SELECT * FROM users WHERE id = ?', st.user_id);
    if (u) return { user: u, created: false };
  }
  const phone = phone10(st.phone);
  if (!phone) throw new UserError(`${st.name}: a valid 10-digit mobile number is needed for the app login.`);
  const other = await app.db.first<any>('SELECT * FROM users WHERE phone = ?', phone);
  if (other) {
    // an unlinked login of a staff role with the same mobile is the same person
    const linked = await app.db.value('SELECT id FROM staff_members WHERE user_id = ?', other.id);
    if (!linked && ['nurse', 'staff', 'field_coordinator'].includes(other.role) && other.entity_id === st.entity_id) {
      await app.patch('staff_members', st.id, { user_id: other.id }, st);
      return { user: other, created: false };
    }
    throw new UserError(`${st.name}: the mobile ${phone} already has a different login. Check the Users page.`);
  }
  const uid = await app.insert('users', {
    name: st.name, phone, email: null, password_hash: await hashPassword(randomToken(24)), role: staffRole(st),
    entity_id: st.entity_id, branch_id: st.branch_id, is_active: 1, must_change_pw: 1,
  });
  await app.patch('staff_members', st.id, { user_id: uid }, st);
  return { user: await app.db.first<any>('SELECT * FROM users WHERE id = ?', uid), created: true };
}

/** The current unused sign-in link, or a new one. `fresh` makes a new one and cancels the old. */
export async function signInLink(app: App, userId: number, fresh = false): Promise<{ token: string; expires: string }> {
  const now = nowUtc();
  if (!fresh) {
    const cur = await app.db.first<any>('SELECT token, expires_at FROM login_links WHERE user_id = ? AND used_at IS NULL AND expires_at > ? ORDER BY id DESC LIMIT 1', userId, now);
    if (cur) return { token: cur.token, expires: cur.expires_at };
  }
  await app.db.run('UPDATE login_links SET expires_at = ?, updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND used_at IS NULL AND expires_at > ?', now, userId, now);
  const token = randomToken(24), expires = nowUtc(new Date(Date.now() + DAYS * 86400_000));
  await app.insert('login_links', { user_id: userId, token, expires_at: expires, created_by: app.user?.id ?? null });
  // the person must set their own password after using the link
  await app.db.run('UPDATE users SET must_change_pw = 1 WHERE id = ?', userId);
  return { token, expires };
}

export async function findLink(app: App, token: string) {
  if (!/^[A-Za-z0-9_-]{20,60}$/.test(token)) return null;
  return app.db.first<any>(`SELECT l.*, u.name, u.role, u.is_active, u.entity_id FROM login_links l JOIN users u ON u.id = l.user_id WHERE l.token = ?`, token);
}

/** Use the link: one sign-in, then the link is spent. */
export async function useLink(app: App, c: Context, link: any) {
  if (!link || link.used_at || link.expires_at <= nowUtc() || !link.is_active) throw new UserError('This sign-in link has expired or was already used. Ask the office for a new one.');
  const ok = await app.db.run(`UPDATE login_links SET used_at = ?, used_ip = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ? AND used_at IS NULL`, nowUtc(), c.req.header('cf-connecting-ip') ?? null, link.id);
  if (!(ok as any)?.meta?.changes) throw new UserError('This sign-in link was already used.');
  await startSession(c, app.db, link.user_id, true);
  await app.db.run('UPDATE users SET last_login_at = ? WHERE id = ?', nowUtc(), link.user_id);
  await app.audit('signin_link_used', 'users', link.user_id, null, { link: link.id }, null);
}
