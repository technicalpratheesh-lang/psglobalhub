// Database backup: every table written as SQL INSERT statements, gzipped, stored privately in R2 under backups/.
// Restore into a fresh database: apply the migrations, then
//   npx wrangler d1 execute carehub --remote --file=psglobalhub-....sql   (after unzipping the .gz)
import type { App } from '../lib/app';
import { nowUtc } from '../lib/util';

export const BACKUP_PREFIX = 'backups/';
const KEEP = 30;
const SKIP = new Set(['d1_migrations', 'sessions', 'login_attempts', 'location_pings']); // log-ins and GPS trail are not needed to restore

const q = (name: string) => `"${name.replace(/"/g, '""')}"`;
function lit(v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : 'NULL';
  if (typeof v === 'boolean') return v ? '1' : '0';
  if (v instanceof ArrayBuffer || ArrayBuffer.isView(v)) return 'NULL';
  return `'${String(v).replace(/'/g, "''")}'`;
}

export async function runBackup(app: App, kind: 'nightly' | 'manual' = 'nightly') {
  const tables = (await app.db.all<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' ORDER BY name`,
  )).map((t) => t.name).filter((n) => !SKIP.has(n));
  const parts: string[] = [
    `-- PSGlobalHub database backup (${kind}) taken ${nowUtc()} UTC\n`,
    `-- Restore into a database that already has every migration applied.\n`,
    'PRAGMA defer_foreign_keys = true;\n',
  ];
  let rows = 0;
  for (const t of tables) {
    parts.push(`\n-- ${t}\nDELETE FROM ${q(t)};\n`);
    let last = -1;
    for (;;) {
      const page = await app.db.all(`SELECT rowid AS __rid, * FROM ${q(t)} WHERE rowid > ? ORDER BY rowid LIMIT 1000`, last);
      if (!page.length) break;
      const cols = Object.keys(page[0]).filter((c) => c !== '__rid');
      const head = `INSERT INTO ${q(t)} (${cols.map(q).join(',')}) VALUES\n`;
      let buf: string[] = [];
      let size = 0;
      const flush = () => { if (buf.length) parts.push(head + buf.join(',\n') + ';\n'); buf = []; size = 0; };
      for (const r of page) {
        const v = `(${cols.map((c) => lit(r[c])).join(',')})`;
        if (size + v.length > 60_000) flush(); // D1 limits one statement to 100 KB
        buf.push(v);
        size += v.length;
        rows++;
      }
      flush();
      last = Number(page[page.length - 1].__rid);
      if (page.length < 1000) break;
    }
  }
  const gz = await new Response(new Blob(parts).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
  const stamp = nowUtc().replace(/[-: ]/g, '').slice(0, 12);
  const key = `${BACKUP_PREFIX}psglobalhub-${stamp}-${kind}.sql.gz`;
  await app.env.FILES.put(key, gz, { httpMetadata: { contentType: 'application/gzip' }, customMetadata: { kind, tables: String(tables.length), rows: String(rows) } });

  // keep the newest 30 backups
  const all = await listBackups(app);
  for (const old of all.slice(KEEP)) await app.env.FILES.delete(old.key);
  return `backup ${key}: ${tables.length} tables, ${rows} rows, ${Math.round(gz.byteLength / 1024)} KB`;
}

export async function listBackups(app: App) {
  const out: R2Object[] = [];
  let cursor: string | undefined;
  do {
    const r = await app.env.FILES.list({ prefix: BACKUP_PREFIX, cursor, include: ['customMetadata'] } as R2ListOptions);
    out.push(...r.objects);
    cursor = r.truncated ? r.cursor : undefined;
  } while (cursor);
  return out.sort((a, b) => b.uploaded.getTime() - a.uploaded.getTime());
}

/** Copy every document / photo uploaded since the last run into the separate backup bucket (nightly). Deleted files stay
 *  in the backup. Returns a short summary for the cron log. */
export async function syncFiles(app: App) {
  const dst = app.env.FILES_BACKUP;
  if (!dst) return 'files: no backup bucket';
  const since = (await app.db.value<string>(`SELECT value FROM app_settings WHERE key = 'files_backup_at'`)) ?? '1970-01-01T00:00:00Z';
  const started = new Date().toISOString();
  let cursor: string | undefined, copied = 0, bytes = 0, seen = 0;
  do {
    const r = await app.env.FILES.list({ cursor, limit: 1000 } as R2ListOptions);
    for (const o of r.objects) {
      seen++;
      if (o.key.startsWith(BACKUP_PREFIX) || o.key.startsWith('imports/') || o.uploaded.toISOString() <= since) continue;
      const obj = await app.env.FILES.get(o.key);
      if (!obj) continue;
      await dst.put(o.key, obj.body, { httpMetadata: obj.httpMetadata, customMetadata: obj.customMetadata });
      copied++; bytes += o.size;
      if (copied >= 500) break; // the rest next night (keeps one run short)
    }
    cursor = r.truncated && copied < 500 ? r.cursor : undefined;
  } while (cursor);
  // the database backup of the night goes to the second bucket too
  const latest = (await listBackups(app))[0];
  if (latest && !(await dst.head(latest.key))) { const b = await app.env.FILES.get(latest.key); if (b) await dst.put(latest.key, b.body, { httpMetadata: b.httpMetadata, customMetadata: b.customMetadata }); }
  if (copied < 500) await app.db.run(`INSERT INTO app_settings (key, value, updated_at) VALUES ('files_backup_at', ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`, started, started);
  return `files: ${copied} copied (${Math.round(bytes / 1024)} KB) of ${seen}`;
}
