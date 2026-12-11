// Page shells: office layout (sidebar + entity/branch switcher), mobile layout (field / portal) and print layout.
import type { Child } from 'hono/jsx';
import { raw } from 'hono/html';
import type { App } from '../lib/app';
import { ROLES } from '../lib/config';

export const STYLE = raw(`<style>[x-cloak]{display:none!important}.brand-side{background:linear-gradient(180deg,#0b2a4a 0%,#0a2340 60%,#081c33 100%)}.brand-bar{background:linear-gradient(90deg,#0b2a4a,#0f4c75)}.nav-a{display:flex;align-items:center;gap:.6rem;padding:.45rem .75rem;border-radius:.55rem;font-size:.875rem;color:#c3d3e6;transition:background .15s,color .15s}.nav-a:hover{background:rgba(255,255,255,.07);color:#fff}.nav-a.on{background:linear-gradient(90deg,#14a38b,#0f8a76);color:#fff;box-shadow:0 4px 14px -6px rgba(20,163,139,.7)}.nav-a svg{width:16px;height:16px}.nav-h{padding:.9rem .75rem .3rem;font-size:.68rem;letter-spacing:.08em;text-transform:uppercase;color:#6b88a8}
.inp{width:100%;border:1px solid #cbd5e1;border-radius:.5rem;padding:.5rem .65rem;font-size:.875rem;background:#fff}.inp:focus{outline:2px solid #14b8a6;border-color:#14b8a6}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:.4rem;border-radius:.5rem;padding:.5rem .9rem;font-size:.875rem;font-weight:500}.btn svg{width:16px;height:16px}.btn:disabled{opacity:.5}
.btn-p{background:#0f766e;color:#fff}.btn-p:hover{background:#115e59}.btn-g{background:#fff;border:1px solid #cbd5e1;color:#334155}.btn-g:hover{background:#f1f5f9}.btn-d{background:#e11d48;color:#fff}
.card{background:#fff;border:1px solid #e2e8f0;border-radius:.9rem}.tbl th{font-size:.72rem;text-transform:uppercase;letter-spacing:.04em;color:#64748b;text-align:left;padding:.6rem .75rem;background:#f8fafc}.tbl td{padding:.6rem .75rem;border-top:1px solid #f1f5f9;font-size:.875rem;vertical-align:top}</style>`);

function Head({ title, app, head }: { title: string; app: App; head?: Child }) {
  return (
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      <title>{title} · {app.env.APP_NAME}</title>
      <link rel="stylesheet" href="/vendor/app.css" />
      <link rel="manifest" href="/manifest.webmanifest" />
      <meta name="theme-color" content="#0b2a4a" />
      <link rel="icon" type="image/png" href="/brand/favicon-32.png" />
      <link rel="apple-touch-icon" href="/brand/icon-192.png" />
      <script defer src="/vendor/alpine.min.js"></script>
      <script src="/vendor/lucide.min.js"></script>
      {STYLE}
      {head}
    </head>
  );
}

function Messages({ app }: { app: App }) {
  const f = app.flash;
  return (
    <>
      {f.ok ? <div class="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800">{f.ok}</div> : null}
      {f.warn ? <div class="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">{f.warn}</div> : null}
      {f.errors?.length ? <div class="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800"><ul class="list-disc pl-4">{f.errors.map((e) => <li>{e}</li>)}</ul></div> : null}
    </>
  );
}

type NavItem = [href: string, icon: string, text: string];

export function Layout({ app, title, children, head, scripts, unread = 0 }: { app: App; title: string; children: Child; head?: Child; scripts?: Child; unread?: number }) {
  const u = app.user!;
  const a = app.access;
  const path = app.c?.req.path ?? '/';
  const m = (slug: string): NavItem => [`/m/${slug}`, '', ''];
  const link = ([href, icon, text]: NavItem) => {
    const on = href === '/' ? path === '/' : path === href || path.startsWith(href + '/');
    return <a href={href} class={`nav-a ${on ? 'on' : ''}`}><i data-lucide={icon}></i>{text}</a>;
  };
  const section = (title: string, items: NavItem[]) => (
    <>
      <div class="nav-h">{title}</div>
      {items.map(link)}
    </>
  );
  void m;
  const showSwitcher = a.entities.length > 1 || a.branches.length > 1;

  return (
    <html lang="en" class="h-full bg-slate-50">
      <Head title={title} app={app} head={head} />
      <body class="h-full" x-data="{nav:false}">
        <div class="min-h-full lg:flex">
          <aside x-bind:class="nav?'translate-x-0':'-translate-x-full'" class="fixed inset-y-0 left-0 z-40 w-64 -translate-x-full transform overflow-y-auto brand-side transition lg:static lg:translate-x-0">
            <a href="/" class="flex items-center gap-3 border-b border-white/10 px-4 py-4">
              <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white p-1 shadow"><img src="/brand/logo-mark.webp" alt="" class="h-full w-full object-contain" /></span>
              <span class="leading-tight"><span class="block text-[15px] font-bold tracking-wide text-white">PSGLOBAL<span class="text-[#2dd4bf]">HUB</span></span><span class="block text-[10px] uppercase tracking-[.14em] text-[#8fb3d6]">{app.env.APP_TAGLINE ?? 'Centralised ERP'}</span></span>
            </a>
            <nav class="space-y-0.5 p-3">
              {link(['/', 'layout-dashboard', 'Dashboard'])}
              {a.can('live') ? link(['/live', 'map-pinned', 'Live tracking']) : null}
              {link(['/alerts', 'bell', 'Alerts'])}
              {a.can('care') ? section('Care operations', [
                ['/m/enquiries', 'inbox', 'Enquiries'], ['/m/clients', 'users', 'Clients'], ['/m/staff', 'stethoscope', 'Staff / nurses'],
                ['/m/duties', 'calendar-check', 'Duties'], ['/attendance-board', 'clipboard-check', 'Attendance board'], ['/m/reviews', 'star', 'Reviews & complaints'],
              ]) : null}
              {a.can('reception') ? section('Front office', [['/m/calls', 'phone', 'Call log'], ['/m/visitors', 'door-open', 'Visitors'], ['/m/handovers', 'repeat', 'Shift handover']]) : null}
              {a.can('field') ? link(['/m/field-visits', 'route', 'Field visits']) : null}
              {a.can('finance') ? section('Finance', [
                ['/m/transactions', 'receipt-indian-rupee', 'Day book'], ['/finance/approvals', 'badge-check', 'Approvals'],
                ['/finance/transfer', 'arrow-left-right', 'Contra / inter-entity'], ['/m/invoices', 'file-text', 'Client invoices'], ['/m/accounts', 'landmark', 'Cash & bank'],
              ]) : null}
              {a.can('payroll') ? <>{link(['/payroll', 'wallet', 'Payroll'])}{link(['/m/salaries', 'banknote', 'Salary register'])}{link(['/m/advances', 'hand-coins', 'Advances & loans'])}</> : null}
              {a.can('reports') ? <>{link(['/reports/profit-loss', 'chart-column', 'Profit & loss'])}{link(['/reports/branches', 'git-compare', 'Branch comparison'])}</> : null}
              {a.can('academy') ? section('DearCare Academy', [
                ['/m/courses', 'book-open', 'Courses'], ['/m/batches', 'layers', 'Batches'], ['/m/students', 'graduation-cap', 'Students'],
                ['/m/admissions', 'clipboard-list', 'Admissions & fees'], ['/m/faculty', 'presentation', 'Faculty'], ['/m/certificates', 'award', 'Certificates'],
                ['/m/placements', 'briefcase', 'Placements'], ['/academy/documents', 'file-check', 'Document verification'],
              ]) : null}
              {a.can('website') ? section('Academy website', [
                ['/website', 'globe', 'Website overview'], ['/website/settings', 'settings-2', 'Pages & contact info'],
                ['/m/site-videos', 'clapperboard', 'Videos'], ['/m/site-posts', 'newspaper', 'News & updates'], ['/m/site-gallery', 'images', 'Gallery'],
                ['/m/site-testimonials', 'quote', 'Testimonials'], ['/m/site-faqs', 'circle-help', 'FAQs'], ['/m/site-partners', 'handshake', 'Partner logos'],
                ['/m/site-subscribers', 'mail', 'Subscribers'],
              ]) : null}
              {a.isOwner || a.can('users') ? (
                <>
                  <div class="nav-h">Organisation</div>
                  {a.isOwner ? link(['/m/entities', 'building-2', 'Entities']) : null}
                  {a.isOwner ? link(['/m/branches', 'network', 'Branches & zones']) : null}
                  {link(['/m/users', 'user-cog', 'Users & roles'])}
                  {a.isOwner ? link(['/m/shifts', 'clock', 'Shifts']) : null}
                  {a.isOwner ? link(['/audit', 'scroll-text', 'Audit log']) : null}
                  {a.isOwner ? link(['/import', 'upload', 'Data import']) : null}
                </>
              ) : null}
            </nav>
          </aside>
          <div x-show="nav" x-cloak {...{ '@click': 'nav=false' }} class="fixed inset-0 z-30 bg-black/40 lg:hidden"></div>

          <div class="min-w-0 flex-1">
            <header class="sticky top-0 z-20 flex flex-wrap items-center gap-3 border-b bg-white/90 px-4 py-2.5 backdrop-blur">
              <button class="btn btn-g !p-2 lg:hidden" {...{ '@click': 'nav=true' }}><i data-lucide="menu"></i></button>
              {showSwitcher ? (
                <form method="post" action="/scope" class="flex items-center gap-2">
                  <i data-lucide="filter" class="h-4 w-4 text-slate-400"></i>
                  <select name="entity_id" class="inp !w-auto !py-1.5" onchange="this.form.branch_id.value='';this.form.submit()">
                    <option value="">All entities</option>
                    {a.entities.map((e) => <option value={e.id} selected={a.scopeEntityId === e.id}>{e.name}</option>)}
                  </select>
                  <select name="branch_id" class="inp !w-auto !py-1.5" onchange="this.form.submit()">
                    <option value="">All branches</option>
                    {a.branches.filter((b) => !a.scopeEntityId || b.entity_id === a.scopeEntityId).map((b) => <option value={b.id} selected={a.scopeBranchId === b.id}>{b.entity_code} · {b.name}</option>)}
                  </select>
                </form>
              ) : null}
              <div class="ml-auto flex items-center gap-3">
                <a href="/alerts" class="btn btn-g relative !p-2"><i data-lucide="bell"></i>{unread ? <span class="absolute -right-1 -top-1 rounded-full bg-rose-600 px-1.5 text-[10px] text-white">{unread > 99 ? '99+' : unread}</span> : null}</a>
                <div x-data="{o:false}" class="relative">
                  <button {...{ '@click': 'o=!o' }} class="flex items-center gap-2 text-sm">
                    <span class="grid h-8 w-8 place-items-center rounded-full bg-teal-100 font-semibold text-teal-800">{u.name.slice(0, 1).toUpperCase()}</span>
                    <span class="hidden text-left leading-tight sm:block"><span class="block font-medium">{u.name}</span><span class="block text-xs text-slate-500">{ROLES[u.role] ?? u.role}</span></span>
                  </button>
                  <div x-show="o" x-cloak {...{ '@click.outside': 'o=false' }} class="card absolute right-0 mt-2 w-48 p-1 shadow-lg">
                    <a href="/password" class="block rounded px-3 py-2 text-sm hover:bg-slate-50">Change password</a>
                    <form method="post" action="/logout"><button class="w-full rounded px-3 py-2 text-left text-sm hover:bg-slate-50">Sign out</button></form>
                  </div>
                </div>
              </div>
            </header>
            <main class="p-4 sm:p-6">
              <Messages app={app} />
              {children}
            </main>
          </div>
        </div>
        <script>lucide.createIcons();</script>
        {scripts}
      </body>
    </html>
  );
}

export function MobileLayout({ app, title, children, scripts }: { app: App; title: string; children: Child; scripts?: Child }) {
  const u = app.user!;
  return (
    <html lang="en">
      <Head title={title} app={app} />
      <body class="min-h-screen bg-slate-100 pb-10">
        <header class="brand-bar sticky top-0 z-20 flex items-center gap-3 px-4 py-3 text-white shadow">
          <span class="grid h-9 w-9 place-items-center rounded-lg bg-white p-1"><img src="/brand/logo-mark.webp" alt="" class="h-full w-full object-contain" /></span>
          <div class="leading-tight"><div class="font-semibold">{u.name}</div><div class="text-xs text-sky-100">{ROLES[u.role] ?? u.role}</div></div>
          <div class="ml-auto flex items-center gap-3 text-sm">
            <a href="/password" class="underline">Password</a>
            <form method="post" action="/logout"><button class="underline">Sign out</button></form>
          </div>
        </header>
        <main class="mx-auto max-w-xl space-y-4 p-4">
          <Messages app={app} />
          {children}
        </main>
        {scripts}
      </body>
    </html>
  );
}

export function PrintLayout({ title, children }: { title: string; children: Child }) {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <title>{title}</title>
        <link rel="stylesheet" href="/vendor/app.css" />
        {raw('<style>@media print{.noprint{display:none}body{background:#fff}} .sheet{max-width:800px;margin:20px auto;background:#fff;padding:36px;border:1px solid #e2e8f0} .sheet td,.sheet th{padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:left;font-size:14px}</style>')}
      </head>
      <body class="bg-slate-100">
        <div class="noprint mx-auto mt-4 flex max-w-[800px] justify-end"><button onclick="window.print()" class="rounded bg-teal-700 px-4 py-2 text-white">Print / save PDF</button></div>
        <div class="sheet">{children}</div>
      </body>
    </html>
  );
}

/** Bare page for login / setup / verification */
export function BarePage({ title, children, appName }: { title: string; children: Child; appName: string }) {
  return (
    <html lang="en" class="h-full">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{title} · {appName}</title>
        <link rel="stylesheet" href="/vendor/app.css" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <meta name="theme-color" content="#0b2a4a" />
        <link rel="icon" type="image/png" href="/brand/favicon-32.png" />
        <script defer src="/vendor/alpine.min.js"></script>
        <script src="/vendor/lucide.min.js"></script>
        {raw('<style>[x-cloak]{display:none!important}</style>')}
      </head>
      <body class="h-full">{children}</body>
    </html>
  );
}
