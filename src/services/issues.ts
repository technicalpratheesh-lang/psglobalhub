// Issue log: what went wrong or looked wrong while data was entered, and whether it is still there.
import type { App } from '../lib/app';
import { dmy, inr, truncate } from '../lib/util';
import { conflictGroups } from './dutyrules';

const UPSERT = `INSERT INTO issue_log (dedup, kind, source, message, detail, path, user_id) VALUES (?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(dedup) DO UPDATE SET hits = hits + (CASE WHEN excluded.source = 'check' THEN 0 ELSE 1 END), message = excluded.message, detail = excluded.detail,
    last_at = CASE WHEN excluded.source = 'check' AND status = 'open' THEN last_at ELSE CURRENT_TIMESTAMP END, status = 'open', fixed_at = NULL, fixed_by = NULL`;

/** Record a problem a person met while entering data. Never throws: logging must not break the page. */
export async function logIssue(app: App, kind: 'error' | 'warning', messages: string[], source: 'entry' | 'crash' = 'entry') {
  try {
    const path = app.c?.req.path ?? '';
    // sign-in mistakes are not data entry, and may carry what was typed
    if (!app.user || /^\/(login|password|signup|forgot|settings\/test-users)/.test(path)) return;
    for (const m of messages.slice(0, 5)) {
      const message = truncate(String(m), 600);
      await app.db.run(UPSERT, `${source}:${app.user.id}:${path}:${message}`, kind, source, message, null, path, app.user.id);
    }
  } catch (e) {
    console.error('issue log', e);
  }
}

/** The same person saved the same form successfully: their earlier errors on it are fixed. */
export async function resolveEntry(app: App) {
  try {
    await app.db.run(`UPDATE issue_log SET status = 'fixed', fixed_at = CURRENT_TIMESTAMP, note = 'Saved successfully afterwards'
      WHERE status = 'open' AND source = 'entry' AND kind = 'error' AND user_id = ? AND path = ?`, app.user!.id, app.c!.req.path);
  } catch (e) {
    console.error('issue log', e);
  }
}

type Found = { dedup: string; kind: 'error' | 'warning'; message: string; detail: string; path: string };
const staffLine = (x: { staff_name?: string; staff_code?: string; s_phone?: string }) => [x.staff_name, x.staff_code, x.s_phone].filter(Boolean).join(' · ');

/** Look through all records (every business) for duplicates. Problems no longer found are marked fixed. */
export async function runChecks(app: App) {
  const db = app.db;
  const found: Found[] = [];

  for (const g of await conflictGroups(app, false, { sql: '1=1', params: [] })) {
    const ids = g.duties.map((d: any) => d.id).sort((a: number, b: number) => a - b);
    found.push({
      dedup: `check:duty:${ids.join('-')}`, kind: g.kind === 'client' ? 'warning' : 'error',
      message: `${g.kind === 'duplicate' ? 'Duplicate duty' : g.kind === 'staff' ? 'Staff on two duties at once' : 'Two staff on one client shift'}: ${g.duties.map((d: any) => `${d.duty_code} (${d.client_name}, from ${dmy(d.start_date)})`).join(' and ')}`,
      detail: [...new Set(g.duties.map((d: any) => staffLine(d)))].join(' | '), path: '/duty-review',
    });
  }

  for (const [table, what, code, path] of [['clients', 'clients', 'client_code', '/m/clients'], ['staff_members', 'staff', 'staff_code', '/m/staff']] as const) {
    const rows = await db.all<any>(`SELECT entity_id, phone, COUNT(*) AS n, GROUP_CONCAT(name || ' (' || COALESCE(${code}, id) || ')', ' and ') AS who
      FROM ${table} WHERE COALESCE(phone, '') != '' GROUP BY entity_id, phone HAVING COUNT(*) > 1 LIMIT 200`);
    for (const x of rows) found.push({ dedup: `check:${what}:${x.entity_id}:${x.phone}`, kind: 'warning', message: `Same mobile number on ${x.n} ${what}: ${x.who}`, detail: x.phone, path: `${path}?q=${encodeURIComponent(x.phone)}` });
  }

  const tx = await db.all<any>(`SELECT entity_id, date, direction, amount, LOWER(TRIM(party_name)) AS party, COUNT(*) AS n, GROUP_CONCAT(voucher_no, ', ') AS vouchers, MIN(party_name) AS party_name
    FROM transactions WHERE status IN ('draft', 'approved') AND split_group IS NULL AND COALESCE(TRIM(party_name), '') != ''
    GROUP BY entity_id, date, direction, amount, LOWER(TRIM(party_name)), category HAVING COUNT(*) > 1 ORDER BY date DESC LIMIT 200`);
  for (const x of tx) found.push({ dedup: `check:tx:${x.entity_id}:${x.date}:${x.direction}:${x.amount}:${x.party}`, kind: 'warning',
    message: `Possible double entry in the day book: ${x.n} × ${inr(x.amount)} ${x.direction === 'in' ? 'from' : 'to'} ${x.party_name} on ${dmy(x.date)}`, detail: x.vouchers,
    path: `/m/transactions?from=${x.date}&to=${x.date}&q=${encodeURIComponent(x.party_name)}` });

  if (found.length) await db.batch(found.map((f) => db.d1.prepare(UPSERT).bind(f.dedup, f.kind, 'check', f.message, f.detail, f.path, null)));
  const live = new Set(found.map((f) => f.dedup));
  const gone = (await db.all<any>(`SELECT id, dedup FROM issue_log WHERE source = 'check' AND status = 'open'`)).filter((x) => !live.has(x.dedup));
  if (gone.length) await db.batch(gone.map((x) => db.d1.prepare(`UPDATE issue_log SET status = 'fixed', fixed_at = CURRENT_TIMESTAMP, note = 'No longer found in the records' WHERE id = ?`).bind(x.id)));
}
