// Render helpers so routes stay short.
import type { Child } from 'hono/jsx';
import type { App } from './app';
import { Layout, MobileLayout } from '../views/layout';

export async function page(app: App, title: string, body: Child, opts: { head?: Child; scripts?: Child; status?: number } = {}) {
  const s = app.alertScope();
  const unread = (await app.db.value<number>(`SELECT COUNT(*) FROM alerts a WHERE a.read_at IS NULL AND ${s.sql}`, ...s.params)) ?? 0;
  return app.c!.html(
    <Layout app={app} title={title} unread={unread} head={opts.head} scripts={opts.scripts}>{body}</Layout>,
    (opts.status ?? 200) as any,
  );
}

export function mobile(app: App, title: string, body: Child, scripts?: Child) {
  return app.c!.html(<MobileLayout app={app} title={title} scripts={scripts}>{body}</MobileLayout>);
}
