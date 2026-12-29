// Shared helpers for the academy website Worker: content loading, small formatters, form safety.
import { Db } from './db';

export type SiteEnv = {
  DB: D1Database;
  FILES: R2Bucket;
  ASSETS: Fetcher;
  DASHBOARD_URL?: string;
  SITE_URL?: string;
};

export type Settings = Record<string, string>;
export type Course = {
  id: number; code: string; name: string; slug: string; tagline: string | null; summary: string | null; description: string | null;
  duration_label: string | null; duration_days: number; age_limit: string | null; eligibility: string | null; image_key: string | null;
  highlights: string | null; curriculum: string | null; careers: string | null; fee: number; show_fee: number; featured: number;
};

export const ACADEMY_ENTITY_KIND = 'academy';

/** Uploaded keys are served from /media/…; seeded files ("/assets/…") ship with the website. */
export function media(key: string | null | undefined): string | null {
  if (!key) return null;
  if (key.startsWith('/') || /^https?:\/\//.test(key)) return key;
  return '/media/' + key.split('/').map(encodeURIComponent).join('/');
}

/** "Title | text" lines → pairs */
export function pairs(text: string | null | undefined): [string, string][] {
  return lines(text).map((l) => {
    const i = l.indexOf('|');
    return i < 0 ? [l.trim(), ''] : [l.slice(0, i).trim(), l.slice(i + 1).trim()];
  });
}
export function lines(text: string | null | undefined): string[] {
  return String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}
export function paragraphs(text: string | null | undefined): string[] {
  return String(text ?? '').split(/\r?\n\s*\r?\n/).map((p) => p.trim()).filter(Boolean);
}
export function youtubeId(url: string | null | undefined) {
  const m = String(url ?? '').match(/(?:youtu\.be\/|v=|\/embed\/|\/shorts\/|\/live\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}
export function inr(n: number) {
  return '₹' + Math.round(n).toLocaleString('en-IN');
}
export function fmtDate(d: string | null | undefined) {
  if (!d) return '';
  const [y, m, day] = d.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}
export function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
}
export function nowUtc() {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}
export function todayIst() {
  return new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
}
export function phone10(v: unknown) {
  const d = String(v ?? '').replace(/\D/g, '');
  return d.length >= 10 ? d.slice(-10) : '';
}

/* ---------- content ---------- */

export async function loadSettings(db: Db): Promise<Settings> {
  const rows = await db.all<{ key: string; value: string }>('SELECT key, value FROM site_settings');
  return Object.fromEntries(rows.map((r) => [r.key, r.value ?? '']));
}

export const COURSE_COLS = 'id, code, name, slug, tagline, summary, description, duration_label, duration_days, age_limit, eligibility, image_key, highlights, curriculum, careers, fee, show_fee, featured';

export function websiteCourses(db: Db) {
  return db.all<Course>(`SELECT ${COURSE_COLS} FROM courses WHERE show_on_website = 1 AND slug IS NOT NULL ORDER BY website_order, name`);
}

export async function academy(db: Db): Promise<{ entity_id: number; branch_id: number | null; code: string }> {
  const e = await db.first<any>(`SELECT id, code FROM entities WHERE kind = ? ORDER BY id LIMIT 1`, ACADEMY_ENTITY_KIND);
  const b = e ? await db.value<number>('SELECT id FROM branches WHERE entity_id = ? ORDER BY id LIMIT 1', e.id) : null;
  return { entity_id: e?.id ?? 3, branch_id: b ?? null, code: e?.code ?? 'DCA' };
}

/** Same numbering as the dashboard (App.nextCode) */
export async function nextCode(db: Db, entityId: number, type: string): Promise<string> {
  const code = (await db.value<string>('SELECT code FROM entities WHERE id = ?', entityId)) ?? 'GEN';
  const prefix = `${code}-${type}-`;
  const n = await db.value<number>('INSERT INTO sequences (key, value) VALUES (?, 1) ON CONFLICT(key) DO UPDATE SET value = value + 1 RETURNING value', prefix);
  return prefix + String(n).padStart(6, '0');
}

/* ---------- form safety ---------- */

async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Honeypot + minimum fill time + max submissions per IP per hour.
 * Returns an error message, or null when the submission may go ahead.
 */
export async function guard(db: Db, req: Request, formName: string, f: FormData, perHour = 6): Promise<string | null> {
  if (String(f.get('company_website') ?? '') !== '') return 'spam';
  const t = Number(f.get('_t') ?? 0);
  if (t && Date.now() - t < 2500) return 'spam';
  const ip = req.headers.get('cf-connecting-ip') ?? 'local';
  const h = (await sha256(`${ip}|site`)).slice(0, 24);
  const since = new Date(Date.now() - 3600_000).toISOString().slice(0, 19).replace('T', ' ');
  const n = Number(await db.value('SELECT COUNT(*) FROM site_form_hits WHERE ip_hash = ? AND form = ? AND created_at > ?', h, formName, since));
  if (n >= perHour) return 'Too many submissions from this connection. Please try again in an hour, or call us.';
  await db.run('INSERT INTO site_form_hits (ip_hash, form, created_at) VALUES (?, ?, ?)', h, formName, nowUtc());
  return null;
}

/** Notify the office in the dashboard alerts list */
export async function officeAlert(db: Db, entityId: number, branchId: number | null, title: string, body: string, url: string) {
  await db.run('INSERT INTO alerts (entity_id, branch_id, level, type, title, body, url, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    entityId, branchId, 'info', 'website', title, body, url, nowUtc(), nowUtc());
}

export const IMAGE_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
export const DOC_TYPES_ALLOWED: Record<string, string> = { ...IMAGE_TYPES, 'application/pdf': 'pdf' };

/** Private upload (student documents) — NOT under site/, so never public */
export async function storePrivate(bucket: R2Bucket, folder: string, file: unknown, allowed: Record<string, string>, maxMb = 5): Promise<string | null> {
  if (!(file instanceof File) || file.size === 0) return null;
  const ext = allowed[file.type];
  if (!ext) throw new Error(`Please upload ${Object.values(allowed).join(', ').toUpperCase()} files only.`);
  if (file.size > maxMb * 1024 * 1024) throw new Error(`Each file must be under ${maxMb} MB.`);
  const key = `${folder}/${todayIst().slice(0, 7)}/${crypto.randomUUID()}.${ext}`;
  await bucket.put(key, await file.arrayBuffer(), { httpMetadata: { contentType: file.type } });
  return key;
}
