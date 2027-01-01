// PSGlobalHub ERP dashboard — Cloudflare Worker entry point.
import { chromeCounts } from './lib/render';
import punchRoutes from './routes/punch';
import { ErrorScreen, isBusy, kindFor } from './views/errorscreen';
import { Hono } from 'hono';
import { csrf } from 'hono/csrf';
import { contextStorage } from 'hono/context-storage';
import { secureHeaders } from 'hono/secure-headers';
import { HTTPException } from 'hono/http-exception';
import { App, UserError, type Env } from './lib/app';
import { logIssue, resolveEntry } from './services/issues';
import issuesRoutes from './routes/issues';
import { Db } from './lib/db';
import { Access } from './lib/access';
import { featureForPath } from './lib/permissions';
import roles from './routes/roles';
import { loadSession } from './lib/auth';
import { page } from './lib/render';
import { BarePage } from './views/layout';
import { REGISTRY } from './crud/registry';
import { findScoped, formPage, listPage, save, showPage } from './crud/engine';
import { runCron } from './services/cron';
import type { HonoEnv } from './routes/_shared';
import { need } from './routes/_shared';
import authRoutes from './routes/auth';
import dashboard from './routes/dashboard';
import live from './routes/live';
import field from './routes/field';
import ops from './routes/ops';
import finance from './routes/finance';
import reports from './routes/reports';
import academy from './routes/academy';
import portal from './routes/portal';
import system from './routes/system';
import website from './routes/website';
import api from './routes/api';
import insights from './routes/insights';
import search from './routes/search';
import complete from './routes/complete';
import quick from './routes/quick';
import android from './routes/android';
import errors from './routes/errors';
import join from './routes/join';
import staffapp from './routes/staffapp';
import staffadmin from './routes/staffadmin';
import carereports from './routes/carereports';
import bills from './routes/bills';
import dutyreview from './routes/dutyreview';
import people from './routes/people';
import staffself from './routes/staffself';
import priority from './routes/priority';
import expenses from './routes/expenses';
import selffill from './routes/selffill';
import welcome from './routes/welcome';
import commission from './routes/commission';
import multibiz from './routes/multibiz';
import homecheck from './routes/homecheck';
import customer from './routes/customer';
import invoicing from './routes/invoicing';

const app = new Hono<HonoEnv>();

app.use('*', contextStorage());
// same-origin pages send their address (needed so actions return to the page they came from); other sites get only the origin
app.use('*', secureHeaders({ contentSecurityPolicy: undefined, crossOriginEmbedderPolicy: false, referrerPolicy: 'strict-origin-when-cross-origin' }));

/* Request context: database, signed-in user, access rules, flash messages */
app.use('*', async (c, next) => {
  const db = new Db(c.env.DB);
  const isApi = c.req.path.startsWith('/api/');
  const s = isApi ? null : await loadSession(c, db);
  const lastWs = Number(/(?:^|;\s*)ch_ws=(\d+)/.exec(c.req.header('cookie') ?? '')?.[1]) || null; // workspace used last time
  const access = await Access.load(db, s?.user ?? null, s?.session.scope_entity_id ?? null, s?.session.scope_branch_id ?? null, lastWs);
  const ctx = new App(c.env, db, access, c);
  ctx.sessionId = s?.session.id ?? null;
  if (!isApi && c.req.method === 'GET') ctx.readFlash();
  c.set('app', ctx);
  // a login made from a share link must set its own password before anything else
  if ((s?.user as any)?.must_change_pw && c.req.method === 'GET' && !/^\/(password|logout|lang|get-app|vendor|brand|files|manifest|sw\.js|favicon|icons|offline)/.test(c.req.path)) return c.redirect('/password?first=1');
  // screens the owner switched off for this role are closed, not just hidden from the menu
  const feature = access.user && !isApi ? featureForPath(c.req.path) : null;
  if (feature && !access.sees(feature)) throw new HTTPException(403, { message: 'You do not have access to this section.' });
  // a signed-in browser opening a page: start the top-bar counts now so they run alongside the page's own queries
  if (access.user && !isApi && c.req.method === 'GET' && (c.req.header('accept') ?? '').includes('text/html') && !/\/(print|receipt|voucher|slip|export|download|files|alerts)\b|\.(csv|pdf|xlsx|json)$|format=/.test(c.req.url)) chromeCounts(ctx);
  const t0 = Date.now();
  await next();
  c.res.headers.set('Server-Timing', `db;desc="queries";dur=${db.count}, rows;desc="rows read";dur=${db.reads}, app;dur=${Date.now() - t0}`);
});

/* Forms must come from this site (the mobile API uses bearer tokens instead) */
app.use('*', async (c, next) => (c.req.path.startsWith('/api/') ? next() : csrf()(c, next)));

app.route('/api/v1', api);
for (const r of [invoicing, authRoutes, dashboard, live, field, ops, finance, reports, academy, portal, system, website, insights, search, complete, quick, android, errors, join, staffapp, staffadmin, carereports, bills, dutyreview, people, staffself, priority, customer, expenses, selffill, welcome, commission, multibiz, homecheck, roles, issuesRoutes, punchRoutes]) app.route('/', r);

/* ---------- Generic module screens: /m/<slug> ---------- */
const res = (slug: string) => {
  const r = REGISTRY[slug];
  if (!r) throw new HTTPException(404, { message: 'Not found.' });
  return r;
};
const canWrite = (c: any, r: any) => {
  if (![r.writeModule ?? r.module, ...(r.writeAlso ?? [])].some((m: string) => c.get('app').can(m))) throw new HTTPException(403, { message: 'You can view but not change this.' });
};
const mustOpen = (c: any, slug: string) => {
  const r = res(slug);
  if (!c.get('app').user) throw new HTTPException(401);
  if (!c.get('app').can(r.module) && !(r.alsoModules ?? []).some((m: string) => c.get('app').can(m))) throw new HTTPException(403, { message: 'You do not have access to this section.' });
  return r;
};

app.get('/m/:slug', async (c) => listPage(c.get('app'), mustOpen(c, c.req.param('slug'))));

app.get('/m/:slug/new', async (c) => {
  const r = mustOpen(c, c.req.param('slug'));
  canWrite(c, r);
  if (!r.canCreate) throw new HTTPException(404);
  return formPage(c.get('app'), r, null);
});

app.post('/m/:slug', async (c) => {
  const a = c.get('app');
  const r = mustOpen(c, c.req.param('slug'));
  canWrite(c, r);
  if (!r.canCreate) throw new HTTPException(404);
  const f = await c.req.formData();
  const out = await save(a, r, null, f);
  if (!out.ok) { await a.note('error', Object.values(out.errors)); return formPage(a, r, null, out.values, out.errors, 422); }
  await resolveEntry(a);
  return a.back({ ok: `${r.singular} saved.`, ...(out.warn ? { warn: out.warn } : {}) }, `/m/${r.slug}/${out.id}`);
});

app.get('/m/:slug/:id{[0-9]+}', async (c) => {
  const a = c.get('app');
  const r = mustOpen(c, c.req.param('slug'));
  const row = await findScoped(a, r, c.req.param('id'));
  if (!row) throw new HTTPException(404, { message: 'Not found, or not in your branches.' });
  return showPage(a, r, row);
});

app.get('/m/:slug/:id{[0-9]+}/edit', async (c) => {
  const a = c.get('app');
  const r = mustOpen(c, c.req.param('slug'));
  canWrite(c, r);
  if (!r.canEdit) throw new HTTPException(404);
  const row = await findScoped(a, r, c.req.param('id'));
  if (!row) throw new HTTPException(404);
  return formPage(a, r, row);
});

app.post('/m/:slug/:id{[0-9]+}', async (c) => {
  const a = c.get('app');
  const r = mustOpen(c, c.req.param('slug'));
  canWrite(c, r);
  if (!r.canEdit) throw new HTTPException(404);
  const row = await findScoped(a, r, c.req.param('id'));
  if (!row) throw new HTTPException(404);
  const out = await save(a, r, row, await c.req.formData());
  if (!out.ok) { await a.note('error', Object.values(out.errors)); return formPage(a, r, row, out.values, out.errors, 422); }
  await resolveEntry(a);
  return a.back({ ok: 'Changes saved.' }, `/m/${r.slug}/${row.id}`);
});

app.post('/m/:slug/:id{[0-9]+}/delete', async (c) => {
  const a = c.get('app');
  const r = mustOpen(c, c.req.param('slug'));
  canWrite(c, r);
  if (!r.canDelete) throw new HTTPException(404);
  const row = await findScoped(a, r, c.req.param('id'));
  if (!row) throw new HTTPException(404);
  await a.remove(r.table, row.id);
  return a.back({ ok: `${r.singular} deleted.` }, `/m/${r.slug}`);
});
void need;

/* ---------- Errors ---------- */
app.onError(async (err, c) => {
  const a = c.get('app');
  if (err instanceof UserError) {
    if (c.req.method === 'POST' && a) return a.back({ errors: err.list });
    return c.text(err.message, 422);
  }
  if (err instanceof HTTPException) {
    if (err.status === 401) return c.redirect('/login');
    if (err.status === 403 && c.req.path.startsWith('/m/') === false && c.req.header('accept')?.includes('application/json')) return c.json({ message: err.message }, 403);
    const msg = err.message && !/^(Not found\.?|Not allowed\.?)$/.test(err.message) ? err.message : null;
    const scr = <ErrorScreen kind={kindFor(err.status)} code={err.status} message={msg} />;
    if (a?.user) return page(a, `Error ${err.status}`, scr, { status: err.status });
    return c.html(<BarePage title={`Error ${err.status}`} appName={c.env.APP_NAME}><ErrorScreen kind={kindFor(err.status)} code={err.status} message={msg} actions={<><a href="javascript:history.back()" class="btn btn-g">Back</a><a href="/login" class="btn btn-p">Sign in</a></>} /></BarePage>, err.status);
  }
  if (isBusy(err)) {
    console.error('busy', err);
    if (c.req.header('accept')?.includes('application/json') || c.req.method !== 'GET' && !a?.user) return c.json({ message: 'Server is busy. Please try again in a minute.' }, 503);
    c.header('Retry-After', '20');
    const scr = <ErrorScreen kind="busy" code={503} />;
    try { if (a?.user && c.req.method === 'GET') return page(a, 'Server busy', scr, { status: 503 }); } catch { /* fall through */ }
    return c.html(<BarePage title="Server busy" appName={c.env.APP_NAME}>{scr}</BarePage>, 503);
  }
  console.error(err);
  if (a?.user) await logIssue(a, 'error', [String((err as any)?.message ?? err)], 'crash');
  // keep a record (owner → Errors page) and show a reference number instead of a bare text page
  let ref: number | null = null;
  try {
    const e = err as any;
    const res = await c.env.DB.prepare(`INSERT INTO error_logs (path, method, message, stack, user_id) VALUES (?, ?, ?, ?, ?)`)
      .bind(c.req.path.slice(0, 300), c.req.method, String(e?.message ?? e).slice(0, 1000), String(e?.stack ?? '').slice(0, 4000), a?.user?.id ?? null).run();
    ref = Number(res.meta?.last_row_id ?? 0) || null;
  } catch { /* the log table may not exist yet */ }
  const body = (
    <ErrorScreen kind="error" code={500} message="Something went wrong on this page." refNo={ref}
      detail={a?.access?.isOwner ? <p class="mt-3 break-words rounded-lg bg-rose-50 p-3 text-left font-mono text-xs text-rose-800">{String((err as any)?.message ?? err).slice(0, 400)}</p> : <p class="mt-1 text-sm text-slate-500">If it continues, tell the administrator the reference number.</p>}
      actions={<><a href="javascript:history.back()" class="btn btn-g">Back</a><a href="javascript:location.reload()" class="btn btn-p">Try again</a><a href="/app" class="btn btn-g">Home</a>{a?.access?.isOwner ? <a href="/errors" class="btn btn-g">All errors</a> : null}</>} />);
  try { if (a?.user && c.req.method === 'GET') return page(a, 'Error', body, { status: 500 }); } catch { /* fall through */ }
  return c.html(<BarePage title="Error" appName={c.env.APP_NAME}>{body}</BarePage>, 500);
});

app.notFound((c) => {
  const a = c.get('app');
  if (a?.user) return page(a, 'Not found', <ErrorScreen kind="notfound" code={404} />, { status: 404 });
  return c.redirect('/login');
});

export default {
  fetch: app.fetch,
  /** Cloudflare Cron Triggers (wrangler.toml [triggers]) */
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext) {
    const db = new Db(env.DB);
    const a = new App(env, db, await Access.load(db, null));
    ctx.waitUntil(runCron(a, event.cron).then((m) => console.log(`cron ${event.cron}: ${m}`)));
  },
};
