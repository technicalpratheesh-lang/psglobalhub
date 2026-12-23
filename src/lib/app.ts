import { logIssue } from '../services/issues';
// Per-request context: database, signed-in user, access rules and helpers shared by every module.
import type { Context } from 'hono';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { Db } from './db';
import { Access, type User } from './access';
import { fileUrl, storeUpload, type UploadOpts } from './files';
import { b64url, unb64url, nowUtc } from './util';
import { isLang, t, type Lang } from '../i18n';

export type Env = {
  DB: D1Database;
  FILES: R2Bucket;
  FILES_BACKUP?: R2Bucket; // copy of documents and photos (backup.ts syncFiles)
  ASSETS: Fetcher;
  SESSION_SECRET: string;
  APP_NAME: string;
  APP_TAGLINE?: string;
  SITE_URL?: string;
  TIMEZONE: string;
  GEOFENCE_METERS: string;
  PING_SECONDS: string;
  ALLOW_DEMO: string;
};

export type Flash = { ok?: string; warn?: string; errors?: string[] };

/** Tables whose changes are not written to the audit log */
const NO_AUDIT = new Set(['location_pings', 'sessions', 'sequences', 'alerts', 'audit_logs', 'login_attempts']);
/** User columns that change constantly and are not business changes */
const NO_AUDIT_COLUMNS = new Set(['last_lat', 'last_lng', 'last_accuracy', 'last_battery', 'last_seen_at', 'sharing_location', 'last_login_at', 'api_token_hash', 'password_hash']);

export class App {
  db: Db;
  access: Access;
  user: User | null;
  sessionId: string | null = null;
  flash: Flash = {};
  entityCodes = new Map<number, string>();
  lang: Lang = 'en';
  theme: 'light' | 'dark' = 'light';

  constructor(public env: Env, db: Db, access: Access, public c?: Context) {
    this.db = db;
    this.access = access;
    this.user = access.user;
    const cookie = c?.req.header('cookie') ?? '';
    const lc = cookie.match(/(?:^|;\s*)ch_lang=(\w+)/)?.[1];
    this.lang = isLang(this.user?.lang) ? this.user!.lang as Lang : isLang(lc) ? lc : 'en';
    this.theme = /(?:^|;\s*)ch_theme=dark/.test(cookie) ? 'dark' : 'light';
  }

  get secret() {
    if (this.env.SESSION_SECRET) return this.env.SESSION_SECRET;
    // never run a public deployment on the fallback key
    const host = this.c ? new URL(this.c.req.url).hostname : 'localhost';
    if (host !== 'localhost' && host !== '127.0.0.1') throw new Error('SESSION_SECRET is not set. Run: npx wrangler secret put SESSION_SECRET');
    return 'dev-secret-change-me';
  }

  get geofence() {
    return Number(this.env.GEOFENCE_METERS || 300);
  }

  get pingSeconds() {
    return Number(this.env.PING_SECONDS || 30);
  }

  can(module: string) {
    return this.access.can(module);
  }

  /* ---------- writes with audit trail ---------- */

  async insert(table: string, data: Record<string, any>): Promise<number> {
    const id = await this.db.insert(table, data);
    if (!NO_AUDIT.has(table)) await this.audit('created', table, id, null, data, data.entity_id);
    return id;
  }

  async patch(table: string, id: number, data: Record<string, any>, before?: Record<string, any> | null) {
    if (!Object.keys(data).length) return;
    before ??= await this.db.find(table, id);
    await this.db.update(table, id, data);
    if (NO_AUDIT.has(table) || !before) return;
    const changed = Object.keys(data).filter((k) => !NO_AUDIT_COLUMNS.has(k) && String(before![k] ?? '') !== String(data[k] ?? ''));
    if (!changed.length) return;
    const pick = (o: Record<string, any>) => Object.fromEntries(changed.map((k) => [k, o[k] ?? null]));
    await this.audit('updated', table, id, pick(before), pick(data), before.entity_id);
  }

  async remove(table: string, id: number) {
    const before = await this.db.find(table, id);
    await this.db.run(`DELETE FROM ${table} WHERE id = ?`, id);
    if (before) await this.audit('deleted', table, id, before, null, before.entity_id);
  }

  async audit(action: string, table: string, id: number, before: any, after: any, entityId?: number | null) {
    const strip = (o: any) => (o ? Object.fromEntries(Object.entries(o).filter(([k]) => !NO_AUDIT_COLUMNS.has(k))) : null);
    await this.db.insert('audit_logs', {
      user_id: this.user?.id ?? null, entity_id: entityId ?? null, action, subject_type: table, subject_id: id,
      before_json: before ? JSON.stringify(strip(before)) : null, after_json: after ? JSON.stringify(strip(after)) : null,
      ip: this.c?.req.header('cf-connecting-ip') ?? null,
    });
  }

  /* ---------- numbering: TATA-CL-000001, DCA-RV-2026-00001 ---------- */

  async entityCode(entityId: number | null | undefined): Promise<string> {
    if (!entityId) return 'GEN';
    if (!this.entityCodes.has(entityId)) this.entityCodes.set(entityId, (await this.db.value<string>('SELECT code FROM entities WHERE id = ?', entityId)) ?? 'GEN');
    return this.entityCodes.get(entityId)!;
  }

  async nextCode(entityId: number | null | undefined, type: string, yearly = false): Promise<string> {
    const prefix = `${await this.entityCode(entityId)}-${type}-${yearly ? new Date().getUTCFullYear() + '-' : ''}`;
    const n = await this.db.value<number>(
      'INSERT INTO sequences (key, value) VALUES (?, 1) ON CONFLICT(key) DO UPDATE SET value = value + 1 RETURNING value', prefix,
    );
    return prefix + String(n).padStart(yearly ? 5 : 6, '0');
  }

  /** Reserve n consecutive numbers in one query (bulk imports) */
  async reserveCodes(entityId: number, type: string, n: number, yearly = false): Promise<string[]> {
    const prefix = `${await this.entityCode(entityId)}-${type}-${yearly ? new Date().getUTCFullYear() + '-' : ''}`;
    const last = await this.db.value<number>(
      'INSERT INTO sequences (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = value + ? RETURNING value', prefix, n, n,
    );
    return Array.from({ length: n }, (_, i) => prefix + String(last! - n + 1 + i).padStart(yearly ? 5 : 6, '0'));
  }

  /* ---------- alerts ---------- */

  async alert(type: string, title: string, extra: { level?: string; body?: string; url?: string; entity_id?: number | null; branch_id?: number | null; user_id?: number | null; dedupe_key?: string } = {}) {
    const r = await this.db.run(
      `INSERT OR IGNORE INTO alerts (type, title, level, body, url, entity_id, branch_id, user_id, dedupe_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      type, title, extra.level ?? 'info', extra.body ?? null, extra.url ?? null, extra.entity_id ?? null, extra.branch_id ?? null, extra.user_id ?? null, extra.dedupe_key ?? null,
    );
    return (r.meta.changes ?? 0) > 0;
  }

  /** SQL for alerts this user should see */
  alertScope(): { sql: string; params: any[] } {
    const u = this.user!;
    const parts = ['(a.user_id IS NULL OR a.user_id = ?)'];
    const params: any[] = [u.id];
    if (!this.access.isOwner || this.access.workspace) {
      // only this workspace's alerts (alerts with no entity, like backups, show everywhere)
      const e = this.access.entityIds();
      parts.push(`(a.entity_id IS NULL OR a.entity_id IN (${e.map(() => '?').join(',') || 'NULL'}))`);
      params.push(...e);
    }
    if (!this.access.isOwner) {
      const b = this.access.branchIds();
      if (b !== null) {
        parts.push(`(a.branch_id IS NULL OR a.branch_id IN (${b.map(() => '?').join(',') || 'NULL'}))`);
        params.push(...b);
      }
      // personal alerts for someone else's account never show
    }
    return { sql: parts.join(' AND '), params };
  }

  /* ---------- files ---------- */

  upload(folder: string, file: unknown, opts: boolean | UploadOpts = false) {
    return storeUpload(this.env.FILES, folder, file, typeof opts === 'boolean' ? { imageOnly: opts } : opts);
  }

  fileUrl(key: string | null | undefined) {
    // values starting with "/" are files that ship with the website (seeded content), not R2 keys
    if (key && key.startsWith('/')) return Promise.resolve((this.env.SITE_URL ?? '') + key);
    return fileUrl(this.secret, key);
  }

  /** Public certificate verification link on the academy website (falls back to this app) */
  verifyUrl(code: string) {
    const base = (this.env.SITE_URL || (this.c ? new URL(this.c.req.url).origin : '')).replace(/\/$/, '');
    return `${base}/verify/${encodeURIComponent(code)}`;
  }

  /* ---------- flash messages (cookie, shown on the next page) ---------- */

  setFlash(f: Flash) {
    // messages that are known phrases are translated into the user's language
    f = { ...f, ok: f.ok ? t(f.ok) : f.ok, warn: f.warn ? t(f.warn) : f.warn, errors: f.errors?.map((e) => t(e)) };
    if (this.c) setCookie(this.c, 'ch_flash', b64url(JSON.stringify(f)), { path: '/', httpOnly: true, sameSite: 'Lax', maxAge: 60 });
  }

  readFlash() {
    const raw = this.c ? getCookie(this.c, 'ch_flash') : undefined;
    if (raw) {
      try {
        this.flash = JSON.parse(unb64url(raw));
      } catch {
        this.flash = {};
      }
      deleteCookie(this.c!, 'ch_flash', { path: '/' });
    }
  }

  /** Add to the error & warning log */
  note(kind: 'error' | 'warning', messages: string[]) {
    return logIssue(this, kind, messages);
  }

  /** Redirect back (or to a URL) with a message */
  back(msg: Flash, to?: string) {
    // one-tap actions (approvals inbox) post with an x-quick header and get JSON instead of a page reload
    if (this.c?.req.header('x-quick')) {
      const errs = msg.errors?.map((e) => t(e)) ?? [];
      return this.c.json({ ok: !errs.length, warn: !!msg.warn, message: errs.length ? errs.join(' ') : t(msg.ok ?? msg.warn ?? '') });
    }
    // errors and warnings shown to a person go to the issue log (owner → Errors & warnings)
    const problems = msg.errors?.length ? this.note('error', msg.errors) : msg.warn ? this.note('warning', [msg.warn]) : null;
    if (problems) this.c!.executionCtx.waitUntil(problems);
    this.setFlash(msg);
    const ref = to ?? this.c!.req.header('referer') ?? '/';
    return this.c!.redirect(ref, 302);
  }

  now() {
    return nowUtc();
  }
}

/** Thrown for user-facing validation problems; routes turn it into a message */
export class UserError extends Error {
  constructor(public messages: string[] | string) {
    super(Array.isArray(messages) ? messages.join(' ') : messages);
  }
  get list() {
    return Array.isArray(this.messages) ? this.messages : [this.messages];
  }
}
