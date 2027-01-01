// Render helpers so routes stay short.
// For Malayalam/Tamil users, text nodes and placeholder/title/aria-label attributes that exactly match a
// dictionary phrase are translated after rendering — so even screens that write plain English follow the language.
import type { Child } from 'hono/jsx';
import type { App } from './app';
import { Layout, MobileLayout } from '../views/layout';
import { translateHtml } from '../i18n';

async function respond(app: App, el: Child, status = 200) {
  const html = String(await (el as any));
  return app.c!.html(app.lang === 'en' ? html : translateHtml(html, app.lang), status as any);
}

/** The counts in the top bar. Started as soon as the request is known to be a signed-in page view (see index.tsx),
    so they load alongside the page's own queries instead of after them. */
export function chromeCounts(app: App): Promise<[number, number, Record<number, number>]> {
  const memo = app as any;
  if (memo._chrome) return memo._chrome;
  const s = app.alertScope();
  memo._chrome = Promise.all([
    // bounded: last 60 days, counted up to 100 ("99+"), so a pile of old alerts never makes every page expensive
    app.db.value<number>(`SELECT COUNT(*) FROM (SELECT 1 FROM alerts a WHERE a.read_at IS NULL AND a.created_at >= datetime('now', '-60 days') AND ${s.sql} LIMIT 100)`, ...s.params).then((n) => Number(n ?? 0)),
    pendingCount(app), pendingByEntity(app),
  ]);
  memo._chrome.catch(() => undefined); // never an unhandled rejection if the page ends up not needing them
  return memo._chrome;
}

export async function page(app: App, title: string, body: Child, opts: { head?: Child; scripts?: Child; status?: number } = {}) {
  const [unread, pending, pendingBy] = await chromeCounts(app);
  return respond(app, <Layout app={app} title={title} unread={unread} pending={pending} pendingBy={pendingBy} head={opts.head} scripts={opts.scripts}>{body}</Layout>, opts.status ?? 200);
}

/** Waiting approvals per entity, shown on the workspace switcher so nothing is missed in the other books */
export async function pendingByEntity(app: App): Promise<Record<number, number>> {
  const a = app.access;
  if (a.allEntities.length < 2 || !a.can('finance.approve')) return {};
  const ents = JSON.stringify(a.allEntities.map((e) => e.id));
  const br = JSON.stringify(a.allBranches.map((b) => b.id));
  const own = a.isOwner ? '1=1' : `(t.branch_id IS NULL OR t.branch_id IN (SELECT value FROM json_each(?)))`;
  const p = a.isOwner ? [] : [br];
  const rows = await app.db.all(
    `SELECT entity_id, COUNT(*) AS n FROM (
       SELECT t.entity_id FROM transactions t WHERE t.status = 'draft' AND t.entity_id IN (SELECT value FROM json_each(?)) AND ${own}
       UNION ALL SELECT t.entity_id FROM salaries t WHERE t.status = 'draft' AND t.entity_id IN (SELECT value FROM json_each(?)) AND ${own}
       UNION ALL SELECT t.entity_id FROM field_visits t WHERE t.status = 'submitted' AND t.entity_id IN (SELECT value FROM json_each(?)) AND ${own}
     ) GROUP BY entity_id`, ents, ...p, ents, ...p, ents, ...p,
  );
  return Object.fromEntries(rows.map((r) => [r.entity_id, Number(r.n)]));
}

/** Items waiting for this approver (shown as a badge on the approvals button) */
export async function pendingCount(app: App): Promise<number> {
  if (!app.can('finance.approve')) return 0;
  const s = app.access.scope('t', { headOffice: true });
  const f = app.access.scope('t');
  return Number(await app.db.value(
    `SELECT (SELECT COUNT(*) FROM transactions t WHERE t.status = 'draft' AND ${s.sql}) + (SELECT COUNT(*) FROM salaries t WHERE t.status = 'draft' AND ${s.sql}) + (SELECT COUNT(*) FROM field_visits t WHERE t.status = 'submitted' AND ${f.sql})`,
    ...s.params, ...s.params, ...f.params,
  ) ?? 0);
}

export function mobile(app: App, title: string, body: Child, scripts?: Child) {
  return respond(app, <MobileLayout app={app} title={title} scripts={scripts}>{body}</MobileLayout>);
}
