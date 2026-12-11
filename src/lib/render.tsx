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

export async function page(app: App, title: string, body: Child, opts: { head?: Child; scripts?: Child; status?: number } = {}) {
  const s = app.alertScope();
  const unread = (await app.db.value<number>(`SELECT COUNT(*) FROM alerts a WHERE a.read_at IS NULL AND ${s.sql}`, ...s.params)) ?? 0;
  return respond(app, <Layout app={app} title={title} unread={unread} head={opts.head} scripts={opts.scripts}>{body}</Layout>, opts.status ?? 200);
}

export function mobile(app: App, title: string, body: Child, scripts?: Child) {
  return respond(app, <MobileLayout app={app} title={title} scripts={scripts}>{body}</MobileLayout>);
}
