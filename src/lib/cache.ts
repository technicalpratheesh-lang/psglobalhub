// Small read cache in D1 for expensive totals (account balances, dashboard charts). On the free plan every row a
// query scans counts toward the daily limit, and these totals scan the whole Day book. Cached results are kept per
// "ledger version", which goes up whenever money entries change (approve, reject, import), and expire after 15 min.
import type { App } from './app';

const TTL_MS = 15 * 60_000;

export async function ledgerVersion(app: App): Promise<string> {
  return String((await app.db.value(`SELECT value FROM app_settings WHERE key = 'ledger_ver'`).catch(() => null)) ?? '0');
}

/** Call after anything that changes approved money entries. */
export async function bumpLedger(app: App) {
  await app.db.run(`INSERT INTO app_settings (key, value, updated_at) VALUES ('ledger_ver', '1', datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = CAST(CAST(value AS INTEGER) + 1 AS TEXT), updated_at = datetime('now')`).catch(() => {});
  await app.db.run(`DELETE FROM app_settings WHERE key LIKE 'cache:%'`).catch(() => {});
}

export async function cached<T>(app: App, key: string, fn: () => Promise<T>): Promise<T> {
  const ver = await ledgerVersion(app);
  const k = `cache:${ver}:${key}`.slice(0, 400);
  const row = await app.db.first<{ value: string; updated_at: string }>(`SELECT value, updated_at FROM app_settings WHERE key = ?`, k).catch(() => null);
  if (row && Date.now() - Date.parse(row.updated_at.replace(' ', 'T') + 'Z') < TTL_MS) {
    try { return JSON.parse(row.value) as T; } catch { /* recompute */ }
  }
  const val = await fn();
  await app.db.run(`INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`, k, JSON.stringify(val)).catch(() => {});
  return val;
}
