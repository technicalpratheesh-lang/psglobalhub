// Thin, readable wrapper around Cloudflare D1. All SQL uses "?" placeholders.

type Param = string | number | null | boolean | undefined;

const clean = (params: Param[]) => params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p));

export class Db {
  /** Statements prepared in this request (sent as Server-Timing so slow pages are easy to spot) */
  count = 0;
  /** Rows read in this request (what D1 bills and limits: 5 million a day on the free plan) */
  reads = 0;
  constructor(public d1: D1Database) {}

  stmt(sql: string, ...params: Param[]) {
    this.count++;
    return this.d1.prepare(sql).bind(...clean(params));
  }

  /** Remember the rows a query read; very heavy queries are logged so they can be fixed. */
  track(sql: string, meta: any) {
    const n = Number(meta?.rows_read ?? 0);
    this.reads += n;
    if (n > 5000) console.warn(`[d1] ${n} rows read by: ${sql.replace(/\s+/g, ' ').slice(0, 300)}`);
  }

  async all<T = any>(sql: string, ...params: Param[]): Promise<T[]> {
    const r = await this.stmt(sql, ...params).all<T>();
    this.track(sql, r.meta);
    return r.results ?? [];
  }

  async first<T = any>(sql: string, ...params: Param[]): Promise<T | null> {
    const r = await this.stmt(sql, ...params).all<T>();
    this.track(sql, r.meta);
    return (r.results?.[0] as T) ?? null;
  }

  /** First column of the first row */
  async value<T = any>(sql: string, ...params: Param[]): Promise<T | null> {
    const row = await this.first<Record<string, any>>(sql, ...params);
    return row ? (Object.values(row)[0] as T) : null;
  }

  async run(sql: string, ...params: Param[]) {
    const r = await this.stmt(sql, ...params).run();
    this.track(sql, r.meta);
    return r;
  }

  /** Runs statements atomically (all succeed or none) */
  async batch(stmts: D1PreparedStatement[]) {
    if (!stmts.length) return [];
    const res = await this.d1.batch(stmts);
    for (const r of res) this.track('(batch)', r.meta);
    return res;
  }

  insertStmt(table: string, data: Record<string, any>) {
    const keys = Object.keys(data);
    return this.stmt(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, ...keys.map((k) => data[k]));
  }

  async insert(table: string, data: Record<string, any>): Promise<number> {
    const r = await this.insertStmt(table, data).run();
    return Number(r.meta.last_row_id);
  }

  updateStmt(table: string, id: number, data: Record<string, any>) {
    const keys = Object.keys(data);
    return this.stmt(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, ...keys.map((k) => data[k]), id);
  }

  async update(table: string, id: number, data: Record<string, any>) {
    if (!Object.keys(data).length) return;
    await this.updateStmt(table, id, data).run();
  }

  async find<T = any>(table: string, id: number | string | null | undefined): Promise<T | null> {
    if (id === null || id === undefined || id === '') return null;
    return this.first<T>(`SELECT * FROM ${table} WHERE id = ?`, Number(id));
  }
}
