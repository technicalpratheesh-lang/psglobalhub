import { t } from '../i18n';
// Date, money and text helpers. Dates are 'YYYY-MM-DD' (India time); timestamps are UTC 'YYYY-MM-DD HH:MM:SS'.

export const TZ = 'Asia/Kolkata';

/** Current UTC timestamp in SQLite format */
export function nowUtc(d = new Date()): string {
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

/** Today's date in India */
export function today(d = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export function istHour(d = new Date()): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }).format(d));
}

export function addDays(date: string, n: number): string {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function addMonths(date: string, n: number): string {
  const d = new Date(date + 'T00:00:00Z');
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + n);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d.toISOString().slice(0, 10);
}

/** Whole days from a to b (b - a) */
export function diffDays(a: string, b: string): number {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);
}

export function monthStart(date = today()): string {
  return date.slice(0, 8) + '01';
}

export function monthEnd(date = today()): string {
  return addDays(addMonths(monthStart(date), 1), -1);
}

export const minDate = (a: string, b: string) => (a < b ? a : b);
export const maxDate = (a: string, b: string) => (a > b ? a : b);

/** UTC timestamp string -> Date */
export function parseUtc(ts: string): Date {
  return new Date(ts.replace(' ', 'T') + (ts.length <= 19 ? 'Z' : ''));
}

/** Display a date (d/m/Y) or a UTC timestamp converted to India time */
export function dmy(v: string | null | undefined, withTime = false): string {
  if (!v) return '—';
  if (v.length === 10) {
    const [y, m, d] = v.split('-');
    return `${d}/${m}/${y}`;
  }
  const d = parseUtc(v);
  const date = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric' }).format(d);
  if (!withTime) return date;
  return date + ' ' + new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: true }).format(d);
}

export function timeIst(v: string | null | undefined): string {
  if (!v) return '—';
  return new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: true }).format(parseUtc(v));
}

export function ago(v: string | null | undefined): string {
  if (!v) return 'never';
  const s = Math.round((Date.now() - parseUtc(v).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export function minutesSince(v: string | null | undefined): number {
  return v ? (Date.now() - parseUtc(v).getTime()) / 60000 : Infinity;
}

/** Indian number format: ₹1,23,456.50 */
export function inr(amount: number | string | null | undefined, symbol = true): string {
  const n = Number(amount ?? 0);
  const neg = n < 0;
  const s = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(Math.abs(Math.round(n * 100) / 100));
  return (neg ? '-' : '') + (symbol ? '₹' : '') + s;
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

export function label(v: string | null | undefined): string {
  if (v === null || v === undefined || v === '') return '—';
  return t(String(v).replace(/[_-]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()));
}

export function enumOptions(values: string[]): Record<string, string> {
  return Object.fromEntries(values.map((v) => [v, label(v)]));
}

/** Haversine distance in metres */
export function distanceM(lat1: any, lng1: any, lat2: any, lng2: any): number | null {
  if ([lat1, lng1, lat2, lng2].some((v) => v === null || v === undefined || v === '')) return null;
  const R = 6371000;
  const toRad = (x: number) => (Number(x) * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

/** Last 10 digits of an Indian mobile number */
export function phone10(v: any): string | null {
  const d = String(v ?? '').replace(/\D/g, '');
  return d.length >= 10 ? d.slice(-10) : d || null;
}

export function randomToken(bytes = 32): string {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function randomCode(len = 10): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const a = crypto.getRandomValues(new Uint8Array(len));
  return Array.from(a, (x) => chars[x % chars.length]).join('');
}

export async function sha256(s: string): Promise<string> {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hmac(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function b64url(s: string): string {
  return btoa(unescape(encodeURIComponent(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function unb64url(s: string): string {
  return decodeURIComponent(escape(atob(s.replace(/-/g, '+').replace(/_/g, '/'))));
}

export function truncate(s: string | null | undefined, n: number): string {
  if (!s) return '';
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}

export function uuid(): string {
  return crypto.randomUUID();
}

/** <input type="datetime-local"> value (India time) -> UTC timestamp */
export function istLocalToUtc(v: string | null | undefined): string | null {
  if (!v) return null;
  const d = new Date(v.length === 16 ? `${v}:00+05:30` : `${v.replace(' ', 'T')}+05:30`);
  return isNaN(d.getTime()) ? null : nowUtc(d);
}

/** UTC timestamp -> value for <input type="datetime-local"> in India time */
export function utcToIstLocal(v: string | null | undefined): string {
  if (!v) return '';
  const d = new Date(parseUtc(v).getTime() + 330 * 60000);
  return d.toISOString().slice(0, 16);
}

/** Day counts in the business's months: 1 month = 28 days. 45 → "1 month + 17 days", 56 → "2 months", 9 → "9 days". */
export function monthsDays(n: number, tr: (s: string, v?: Record<string, any>) => string = (s, v) => s.replace(/\{(\w+)\}/g, (_, k) => String(v?.[k] ?? ''))): string {
  const total = Math.max(0, Math.round(Number(n) || 0));
  const m = Math.floor(total / 28), d = total % 28;
  const dd = d === 1 ? tr('1 day') : tr('{n} days', { n: d });
  if (!m) return total === 1 ? tr('1 day') : tr('{n} days', { n: total });
  const mm = m === 1 ? tr('1 month') : tr('{n} months', { n: m });
  return d ? `${mm} + ${dd}` : mm;
}
