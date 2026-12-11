// Page shells: office layout (sidebar + top bar + mobile bottom nav), mobile layout (field app / student portal),
// print layout and the bare page used for sign-in. All labels go through t() so they follow the user's language.
import type { Child } from 'hono/jsx';
import { raw } from 'hono/html';
import type { App } from '../lib/app';
import { ROLES } from '../lib/config';
import { LANGS, t, type Lang } from '../i18n';

/* Shared CSS: fonts for Malayalam/Tamil, components, mobile card tables, dark mode. */
export const STYLE = raw(`<style>
@font-face{font-family:'Noto Sans Malayalam';font-style:normal;font-weight:100 900;font-display:swap;src:url(/vendor/fonts/noto-malayalam.woff2) format('woff2');unicode-range:U+0307,U+0323,U+0951-0952,U+0964-0965,U+0D00-0DFF,U+200C-200D,U+25CC}
@font-face{font-family:'Noto Sans Tamil';font-style:normal;font-weight:100 900;font-display:swap;src:url(/vendor/fonts/noto-tamil.woff2) format('woff2');unicode-range:U+0964-0965,U+0B82-0BFA,U+200C-200D,U+20B9,U+25CC}
:root{--brand:#14a38b;--brand-d:#0f8a76;--navy:#0b2a4a}
body{font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,'Noto Sans Malayalam','Noto Sans Tamil',sans-serif;-webkit-font-smoothing:antialiased}
html[lang=ml] body,html[lang=ta] body{line-height:1.6}
[x-cloak]{display:none!important}
@media (min-width:640px){.sm\\:hidden{display:none!important}}@media (min-width:768px){.md\\:hidden{display:none!important}}@media (min-width:1024px){.lg\\:hidden{display:none!important}}
.form-sec{background:#f7f9fc;border-color:#eef2f6}html.dark .form-sec{background:#0f1828!important;border-color:#1f2b42!important}
.brand-side{background:linear-gradient(180deg,#0b2a4a 0%,#0a2340 60%,#081c33 100%)}.brand-bar{background:linear-gradient(90deg,#0b2a4a,#0f4c75)}
.nav-a{display:flex;align-items:center;gap:.65rem;padding:.46rem .75rem;border-radius:.6rem;font-size:.86rem;color:#c3d3e6;transition:background .15s,color .15s}.nav-a:hover{background:rgba(255,255,255,.07);color:#fff}
.nav-a.on{background:linear-gradient(90deg,var(--brand),var(--brand-d));color:#fff;box-shadow:0 4px 14px -6px rgba(20,163,139,.7)}.nav-a svg{width:16px;height:16px;flex-shrink:0}
.nav-h{display:flex;align-items:center;justify-content:space-between;width:100%;padding:.85rem .75rem .3rem;font-size:.66rem;letter-spacing:.09em;text-transform:uppercase;color:#7b97b7;cursor:pointer;list-style:none}.nav-h::-webkit-details-marker{display:none}
details[open]>.nav-h .chev{transform:rotate(90deg)}.nav-h .chev{transition:transform .2s;width:12px;height:12px}
.inp{width:100%;border:1px solid #d5dde8;border-radius:.6rem;padding:.55rem .7rem;font-size:.875rem;background:#fff;color:#0f172a;transition:border-color .15s,box-shadow .15s}.inp:focus{outline:none;border-color:var(--brand);box-shadow:0 0 0 3px rgba(20,163,139,.18)}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:.4rem;border-radius:.6rem;padding:.52rem .95rem;font-size:.875rem;font-weight:500;transition:background .15s,box-shadow .15s,transform .05s;white-space:nowrap}.btn:active{transform:scale(.98)}.btn svg{width:16px;height:16px}.btn:disabled{opacity:.5}
.btn-p{background:linear-gradient(180deg,#139a83,#0f8572);color:#fff;box-shadow:0 1px 2px rgba(0,0,0,.08),inset 0 1px 0 rgba(255,255,255,.12)}.btn-p:hover{background:#0e7a68}
.btn-g{background:#fff;border:1px solid #d5dde8;color:#334155}.btn-g:hover{background:#f4f7fa}.btn-d{background:#e11d48;color:#fff}.btn-d:hover{background:#be123c}
.card{background:#fff;border:1px solid #e3e9f0;border-radius:1rem;box-shadow:0 1px 2px rgba(16,24,40,.04)}
.tbl{border-collapse:separate;border-spacing:0}.tbl th{position:sticky;top:0;z-index:1;font-size:.7rem;text-transform:uppercase;letter-spacing:.05em;color:#64748b;text-align:left;padding:.65rem .8rem;background:#f7f9fc;border-bottom:1px solid #e3e9f0;font-weight:600}
.tbl td{padding:.65rem .8rem;border-top:1px solid #eef2f6;font-size:.875rem;vertical-align:top}.tbl tbody tr:first-child td{border-top:0}.tbl tbody tr{transition:background .12s}.tbl tbody tr:hover{background:#f7fafc}
.chip{display:inline-flex;align-items:center;gap:.35rem;border-radius:999px;padding:.25rem .7rem;font-size:.78rem;font-weight:500;background:#f1f5f9;color:#475569;border:1px solid transparent}.chip.on{background:#e6f7f3;color:#0e7a68;border-color:#b5e6da}
.kpi{position:relative;overflow:hidden}.kpi::after{content:'';position:absolute;right:-30px;top:-30px;width:110px;height:110px;border-radius:999px;background:var(--k,#14a38b);opacity:.08}
.skel{background:linear-gradient(90deg,#eef2f6,#f8fafc,#eef2f6);background-size:200% 100%;animation:sk 1.2s infinite}@keyframes sk{to{background-position:-200% 0}}
@keyframes fadeup{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}main>*{animation:fadeup .35s ease both}
/* phones: tables marked .tbl-cards turn into stacked cards (td data-label shows the column name) */
@media (max-width:767px){
  .tbl-cards thead{display:none}.tbl-cards,.tbl-cards tbody,.tbl-cards tr,.tbl-cards td{display:block;width:100%}
  .tbl-cards tr{border-top:1px solid #eef2f6;padding:.6rem .8rem}.tbl-cards tbody tr:first-child{border-top:0}
  .tbl-cards td{border:0!important;padding:.15rem 0;display:flex;gap:.75rem;justify-content:space-between;text-align:right}
  .tbl-cards td::before{content:attr(data-label);font-size:.72rem;color:#64748b;text-align:left;flex-shrink:0;max-width:45%}
  .tbl-cards td:first-child{font-weight:600;font-size:.95rem;text-align:left}.tbl-cards td:first-child::before{display:none}
  .tbl-cards td:empty{display:none}
  main{padding-bottom:5.5rem!important}
}
/* ---------- dark mode ---------- */
html.dark{color-scheme:dark}
html.dark body,html.dark .bg-slate-50,html.dark .bg-slate-100{background:#0b1220!important}
html.dark .bg-white,html.dark .card,html.dark header.topbar{background:#111a2b!important}
html.dark header.topbar{border-color:#1e2a40!important;background:rgba(17,26,43,.92)!important}
html.dark .card,html.dark .border,html.dark .border-b,html.dark .border-t,html.dark .divide-y>*{border-color:#1f2b42!important}
html.dark .text-slate-900,html.dark .text-slate-800,html.dark h1,html.dark h2,html.dark h3,html.dark b,html.dark dd{color:#e6edf7!important}
html.dark .text-slate-700,html.dark .text-slate-600{color:#c3cfdf!important}html.dark .text-slate-500,html.dark .text-slate-400{color:#8a9bb4!important}
html.dark .inp,html.dark .btn-g{background:#0d1626!important;border-color:#26354f!important;color:#e6edf7!important}html.dark .btn-g:hover{background:#16233a!important}
html.dark .tbl th{background:#0f1828!important;color:#8a9bb4!important;border-color:#1f2b42!important}html.dark .tbl td{border-color:#18243a!important}html.dark .tbl tbody tr:hover,html.dark .hover\\:bg-slate-50:hover{background:#142036!important}
html.dark .bg-emerald-50,html.dark .bg-teal-50{background:rgba(16,185,129,.12)!important}html.dark .bg-amber-50{background:rgba(245,158,11,.12)!important}html.dark .bg-rose-50{background:rgba(244,63,94,.12)!important}html.dark .bg-sky-50{background:rgba(56,189,248,.12)!important}
html.dark .ring-slate-200,html.dark .ring-emerald-200,html.dark .ring-amber-200,html.dark .ring-rose-200,html.dark .ring-sky-200{--tw-ring-color:rgba(148,163,184,.18)!important}
html.dark .text-teal-700,html.dark .text-teal-800{color:#4fd1b5!important}html.dark .text-emerald-700,html.dark .text-emerald-800{color:#5ee0a8!important}html.dark .text-rose-700,html.dark .text-rose-800,html.dark .text-rose-600{color:#fb8aa0!important}html.dark .text-amber-700,html.dark .text-amber-800,html.dark .text-amber-600{color:#fbbf5c!important}
html.dark .chip{background:#16233a;color:#c3cfdf}html.dark .chip.on{background:rgba(20,163,139,.18);color:#5ee0c4;border-color:rgba(20,163,139,.4)}
html.dark .skel{background:linear-gradient(90deg,#16233a,#1c2b45,#16233a);background-size:200% 100%}
html.dark .bottomnav{background:rgba(17,26,43,.95)!important;border-color:#1e2a40!important}
html.dark .leaflet-tile{filter:brightness(.75) contrast(1.1) saturate(.8)}
.ws-tab{display:flex;align-items:center;gap:.4rem;border-radius:.6rem;padding:.35rem .7rem;font-size:.82rem;font-weight:600;color:#475569;white-space:nowrap;transition:background .15s}.ws-tab:not(.on):hover{background:#fff;color:var(--ws)}
html.dark .ws-tabs{background:#1b2638!important}html.dark .ws-tab:not(.on){color:#cbd5e1}html.dark .ws-tab:not(.on):hover{background:#111a2b}
.ch-swal{border-radius:1rem!important;font-family:inherit!important;padding:1.25rem!important}.ch-swal .swal2-title{font-size:1.15rem!important;font-weight:600!important;line-height:1.4}.ch-swal .swal2-html-container{font-size:.92rem!important}
.ch-swal-actions{gap:.5rem}.ch-swal-actions .btn{min-width:6rem}.ch-toast{padding:.6rem .9rem!important;box-shadow:0 10px 30px rgba(2,6,23,.18)!important}.ch-toast .swal2-title{font-size:.9rem!important;font-weight:500!important;margin:0 .4rem!important}
html.dark .ch-swal .btn-g{background:#1b2638;color:#e2e8f0;border-color:#2b3a52}html.dark .swal2-timer-progress-bar{background:#14a38b}
@media (max-width:767px){html.dark .tbl-cards tr{border-color:#1f2b42}}
</style>`);

// installable app: register the service worker; "Install app" shows when the browser offers it
const PWA_JS = raw(`<script>if('serviceWorker' in navigator){addEventListener('load',function(){navigator.serviceWorker.register('/sw.js').catch(function(){})})}
var chInstall=null;addEventListener('beforeinstallprompt',function(e){e.preventDefault();chInstall=e;document.querySelectorAll('.ch-install').forEach(function(x){x.classList.remove('hidden')})});
function chDoInstall(){if(chInstall){chInstall.prompt();chInstall=null;document.querySelectorAll('.ch-install').forEach(function(x){x.classList.add('hidden')})}}</script>`);

const THEME_JS = raw(`<script>function chTheme(){var d=document.documentElement.classList.toggle('dark');document.cookie='ch_theme='+(d?'dark':'light')+';path=/;max-age=31536000;samesite=lax';var m=document.querySelector('meta[name=theme-color]');if(m)m.content=d?'#0b1220':'#0b2a4a'}</script>`);

function Head({ title, app, head }: { title: string; app: App; head?: Child }) {
  return (
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      <title>{title} · {app.env.APP_NAME}</title>
      <link rel="stylesheet" href="/vendor/app.css" />
      <link rel="manifest" href="/manifest.webmanifest" />
      <meta name="theme-color" content={app.theme === 'dark' ? '#0b1220' : '#0b2a4a'} />
      <link rel="icon" type="image/png" href="/brand/favicon-32.png" />
      <link rel="apple-touch-icon" href="/brand/icon-192.png" />
      <script defer src="/vendor/alpine.min.js"></script>
      <script src="/vendor/lucide.min.js"></script>
      {STYLE}
      {THEME_JS}
      {PWA_JS}
      {raw(`<script>window.CH_T=${JSON.stringify({ yes: t('Yes'), cancel: t('Cancel'), ok: t('OK'), sure: t('Are you sure?') }).replace(/</g, '\\u003c')}</script>`)}
      <script defer src="/vendor/sweetalert2.min.js"></script>
      <script defer src="/vendor/dialogs.js"></script>
      {head}
    </head>
  );
}

function Messages({ app }: { app: App }) {
  const f = app.flash;
  const box = (tone: string, icon: string, body: Child) => (
    <div class={`mb-4 flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${tone}`} x-data="{s:true}" x-show="s">
      <i data-lucide={icon} class="mt-0.5 h-4 w-4 shrink-0"></i><div class="flex-1">{body}</div>
      <button type="button" class="opacity-50 hover:opacity-100" {...{ '@click': 's=false' }} aria-label={t('Close')}><i data-lucide="x" class="h-4 w-4"></i></button>
    </div>
  );
  const any = f.ok || f.warn || f.errors?.length;
  return (
    <div id="ch-flash">
      {any ? raw(`<script>window.CH_FLASH=${JSON.stringify({ ok: f.ok ?? null, warn: f.warn ?? null, errors: f.errors ?? [] }).replace(/</g, '\\u003c')}</script>`) : null}
      {f.ok ? box('border-emerald-200 bg-emerald-50 text-emerald-800', 'circle-check', f.ok) : null}
      {f.warn ? box('border-amber-200 bg-amber-50 text-amber-800', 'triangle-alert', f.warn) : null}
      {f.errors?.length ? box('border-rose-200 bg-rose-50 text-rose-800', 'circle-alert', <ul class="list-disc pl-4">{f.errors.map((e) => <li>{e}</li>)}</ul>) : null}
    </div>
  );
}

/** Language picker (posts to /lang, works signed in or out) */
export function LangSwitch({ app, dark = false, compact = false }: { app: App | { lang: Lang }; dark?: boolean; compact?: boolean }) {
  return (
    <div x-data="{o:false}" class="relative">
      <button type="button" {...{ '@click': 'o=!o' }} class={`flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm ${dark ? 'text-white/90 hover:bg-white/10' : 'btn btn-g !px-2.5 !py-1.5'}`} aria-label="Language / ഭാഷ / மொழி">
        <i data-lucide="languages" class="h-4 w-4"></i>{compact ? null : <span>{LANGS[app.lang]}</span>}
      </button>
      <form method="post" action="/lang" x-show="o" x-cloak {...{ '@click.outside': 'o=false' }} class="card absolute right-0 z-50 mt-2 w-44 p-1 text-slate-800 shadow-lg">
        {(Object.keys(LANGS) as Lang[]).map((l) => (
          <button name="lang" value={l} class={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50 ${app.lang === l ? 'font-semibold text-teal-700' : ''}`}>
            {LANGS[l]}{app.lang === l ? <i data-lucide="check" class="h-4 w-4"></i> : null}
          </button>
        ))}
      </form>
    </div>
  );
}

const ThemeToggle = ({ dark = false }: { dark?: boolean }) => (
  <button type="button" onclick="chTheme()" class={dark ? 'rounded-lg p-2 text-white/90 hover:bg-white/10' : 'btn btn-g !p-2'} aria-label={t('Dark mode')} title={t('Dark mode')}>
    <i data-lucide="moon" class="h-4 w-4 dark:hidden"></i><i data-lucide="sun" class="hidden h-4 w-4 dark:block"></i>
  </button>
);

type NavItem = [href: string, icon: string, text: string];

export function Layout({ app, title, children, head, scripts, unread = 0, pending = 0, pendingBy = {} }: { app: App; title: string; children: Child; head?: Child; scripts?: Child; unread?: number; pending?: number; pendingBy?: Record<number, number> }) {
  const u = app.user!;
  const a = app.access;
  const path = app.c?.req.path ?? '/';
  const isOn = (href: string) => (href === '/' ? path === '/' : path === href || path.startsWith(href + '/') || (href.startsWith('/m/') && path.startsWith(href)));
  const link = ([href, icon, text]: NavItem) => <a href={href} class={`nav-a ${isOn(href) ? 'on' : ''}`}><i data-lucide={icon}></i><span class="truncate">{t(text)}</span></a>;
  const section = (title: string, items: NavItem[]) => (
    <details open={items.some(([h]) => isOn(h)) || undefined} class="group">
      <summary class="nav-h"><span>{t(title)}</span><i data-lucide="chevron-right" class="chev"></i></summary>
      <div class="space-y-0.5">{items.map(link)}</div>
    </details>
  );
  const ws = a.workspace;
  const multi = a.allEntities.length > 1;
  const showSwitcher = multi || a.branches.length > 1;
  const care = !ws || !a.isAcademy;      // Tata Home Nursing / DearCare Services workspaces
  const acad = !ws || a.isAcademy;       // DearCare Academy workspace
  const wsColor = ws?.color ?? '#0f766e';
  // the workspace switcher: one button per entity, each with its own waiting-approvals count
  const WsTabs = () => (
    <form method="post" action="/scope" class="ws-tabs hidden items-center gap-1 rounded-xl bg-slate-100 p-1 md:flex">
      {a.allEntities.map((e) => (
        <button name="entity_id" value={e.id} class={`ws-tab ${ws?.id === e.id ? 'on' : ''}`} style={ws?.id === e.id ? `background:${e.color};color:#fff` : `--ws:${e.color}`} title={e.name}>
          <span class="h-2 w-2 shrink-0 rounded-full" style={`background:${ws?.id === e.id ? '#fff' : e.color}`}></span>
          <span class="hidden xl:inline">{e.name}</span><span class="xl:hidden">{e.code}</span>
          {pendingBy[e.id] && ws?.id !== e.id ? <span class="rounded-full bg-amber-500 px-1.5 text-[10px] font-semibold leading-4 text-white" title={t('Approvals')}>{pendingBy[e.id]}</span> : null}
        </button>
      ))}
    </form>
  );
  const BranchSel = ({ cls }: { cls: string }) => a.branches.length > 1 ? (
    <form method="post" action="/scope" class={cls}>
      <input type="hidden" name="entity_id" value={ws?.id ?? ''} />
      <select name="branch_id" class="inp !w-auto !py-1.5" onchange="this.form.submit()" aria-label={t('Branch')}>
        <option value="">{t('All branches')}</option>
        {a.branches.map((b) => <option value={b.id} selected={a.scopeBranchId === b.id}>{b.name}</option>)}
      </select>
    </form>
  ) : null;
  const roleName = t(ROLES[u.role] ?? u.role);

  // bottom navigation on phones: the four most used places for this role
  const bottom: NavItem[] = [['/', 'layout-dashboard', 'Home']];
  if (a.can('finance.approve')) bottom.push(['/finance/approvals', 'badge-check', 'Approvals']);
  if (care && a.can('care')) bottom.push(['/m/duties', 'calendar-check', 'Duties']);
  else if (acad && a.can('academy')) bottom.push(['/m/students', 'graduation-cap', 'Students']);
  else if (a.can('finance')) bottom.push(['/m/transactions', 'receipt-indian-rupee', 'Day book']);
  if (bottom.length < 3 && a.can('live')) bottom.push(['/live', 'map-pinned', 'Live']);
  bottom.push(['/alerts', 'bell', 'Alerts']);

  return (
    <html lang={app.lang} class={`h-full bg-slate-50 ${app.theme === 'dark' ? 'dark' : ''}`}>
      <Head title={title} app={app} head={head} />
      <body class="h-full text-slate-800" x-data="{nav:false}">
        <div class="min-h-full lg:flex">
          <aside x-bind:class="nav?'translate-x-0':'-translate-x-full'" class="fixed inset-y-0 left-0 z-40 flex w-[17rem] -translate-x-full transform flex-col brand-side transition lg:sticky lg:top-0 lg:h-screen lg:translate-x-0">
            <a href="/" class="flex items-center gap-3 border-b border-white/10 px-4 py-4">
              <span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white p-1 shadow"><img src="/brand/logo-mark.webp" alt="" class="h-full w-full object-contain" /></span>
              <span class="leading-tight"><span class="block text-[15px] font-bold tracking-wide text-white">PSGLOBAL<span class="text-[#2dd4bf]">HUB</span></span><span class="block text-[10px] uppercase tracking-[.14em] text-[#8fb3d6]">{t(app.env.APP_TAGLINE ?? 'Centralised ERP Platform')}</span></span>
            </a>
            {ws ? (
              <div class="mx-3 mt-3 rounded-xl px-3 py-2.5 text-white shadow-inner" style={`background:linear-gradient(135deg,${wsColor},${wsColor}cc)`}>
                <div class="text-[10px] uppercase tracking-[.14em] opacity-80">{t('Workspace')}</div>
                <div class="truncate text-[15px] font-semibold">{ws.name}</div>
                {multi ? <div class="mt-0.5 text-[11px] opacity-80">{t('Separate books, reports and staff')}</div> : null}
              </div>
            ) : null}
            <nav class="flex-1 space-y-0.5 overflow-y-auto p-3 pb-6">
              {link(['/', 'layout-dashboard', 'Dashboard'])}
              {multi && a.isOwner ? link(['/group', 'layout-grid', 'All three — side by side']) : null}
              {a.can('live') ? link(['/live', 'map-pinned', 'Live tracking']) : null}
              {link(['/alerts', 'bell', 'Alerts'])}
              {care && a.can('care') ? section('Care operations', [
                ['/m/enquiries', 'inbox', 'Enquiries'], ['/m/clients', 'users', 'Clients'], ['/m/staff', 'stethoscope', 'Staff / nurses'],
                ['/m/duties', 'calendar-check', 'Duties'], ['/match', 'user-search', 'Find a nurse'], ['/attendance-board', 'clipboard-check', 'Attendance board'],
                ['/staff-documents', 'file-badge', 'Staff documents'], ['/m/reviews', 'star', 'Reviews & complaints'],
              ]) : null}
              {a.can('reception') ? section('Front office', [['/m/calls', 'phone', 'Call log'], ['/m/visitors', 'door-open', 'Visitors'], ['/m/handovers', 'repeat', 'Shift handover']]) : null}
              {a.can('field') ? link(['/m/field-visits', 'route', 'Field visits']) : null}
              {a.can('finance') ? section('Finance', [
                ['/m/transactions', 'receipt-indian-rupee', 'Day book'], ['/finance/approvals', 'badge-check', 'Approvals'],
                ['/finance/transfer', 'arrow-left-right', 'Contra / inter-entity'], ['/m/invoices', 'file-text', 'Client invoices'], ['/m/accounts', 'landmark', 'Cash & bank'],
              ]) : null}
              {a.can('payroll') ? section('Payroll', [['/payroll', 'wallet', 'Payroll'], ['/m/salaries', 'banknote', 'Salary register'], ['/m/advances', 'hand-coins', 'Advances & loans']]) : null}
              {a.can('reports') ? section('Reports', [['/reports/profit-loss', 'chart-column', 'Profit & loss'], ...(care ? [['/reports/profit', 'trending-up', 'Profit by duty']] as NavItem[] : []), ['/reports/branches', 'git-compare', 'Branch comparison'],
                ['/risk', 'shield-alert', 'Risk & fraud checks'], ...(a.can('finance') ? [['/exports', 'file-spreadsheet', 'Tally / GST export']] as NavItem[] : [])]) : null}
              {acad && a.can('academy') ? section('DearCare Academy', [
                ['/m/courses', 'book-open', 'Courses'], ['/m/batches', 'layers', 'Batches'], ['/m/students', 'graduation-cap', 'Students'],
                ['/m/admissions', 'clipboard-list', 'Admissions & fees'], ['/academy/fees', 'indian-rupee', 'Fees due'], ['/m/faculty', 'presentation', 'Faculty'], ['/m/certificates', 'award', 'Certificates'],
                ['/m/placements', 'briefcase', 'Placements'], ['/academy/documents', 'file-check', 'Document verification'],
              ]) : null}
              {acad && a.can('website') ? section('Academy website', [
                ['/website', 'globe', 'Website overview'], ['/website/settings', 'settings-2', 'Pages & contact info'],
                ['/m/site-videos', 'clapperboard', 'Videos'], ['/m/site-posts', 'newspaper', 'News & updates'], ['/m/site-gallery', 'images', 'Gallery'],
                ['/m/site-testimonials', 'quote', 'Testimonials'], ['/m/site-faqs', 'circle-help', 'FAQs'], ['/m/site-partners', 'handshake', 'Partner logos'],
                ['/m/site-subscribers', 'mail', 'Subscribers'],
              ]) : null}
              {a.isOwner || a.can('users') ? section('Organisation', [
                ...(a.isOwner ? [['/m/entities', 'building-2', 'Entities'], ['/m/branches', 'network', 'Branches & zones']] as NavItem[] : []),
                ['/m/users', 'user-cog', 'Users & roles'],
                ...(a.isOwner ? [['/m/shifts', 'clock', 'Shifts'], ['/audit', 'scroll-text', 'Audit log'], ['/import', 'upload', 'Data import'], ['/backups', 'database-backup', 'Backups']] as NavItem[] : []),
              ]) : null}
            </nav>
            <div class="border-t border-white/10 p-3 text-[11px] text-[#7b97b7]">PSGlobalHub · {t('Centralised ERP Platform')}</div>
          </aside>
          <div x-show="nav" x-cloak {...{ '@click': 'nav=false' }} class="fixed inset-0 z-30 bg-black/40 backdrop-blur-sm lg:hidden"></div>

          <div class="min-w-0 flex-1">
            <header class="topbar sticky top-0 z-20 flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white/90 px-3 py-2 backdrop-blur sm:gap-3 sm:px-5" style={ws ? `border-top:3px solid ${wsColor}` : undefined}>
              <button class="btn btn-g !p-2 lg:hidden" {...{ '@click': 'nav=true' }} aria-label={t('Menu')}><i data-lucide="menu"></i></button>
              <a href="/" class="flex items-center gap-2 lg:hidden"><img src="/brand/logo-mark.webp" alt="" class="h-7 w-7" /></a>
              {multi ? <WsTabs /> : ws ? <span class="hidden items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm font-semibold text-white md:flex" style={`background:${wsColor}`}>{ws.name}</span> : null}
              <BranchSel cls="hidden md:block" />
              <div class="ml-auto flex items-center gap-1.5 sm:gap-2">
                <LangSwitch app={app} compact />
                <ThemeToggle />
                {a.can('finance.approve') ? <a href="/finance/approvals" class="btn btn-g relative !p-2" aria-label={t('Approvals')} title={t('Approvals')}><i data-lucide="badge-check"></i><span data-pending class="absolute -right-1 -top-1 rounded-full bg-amber-500 px-1.5 text-[10px] font-semibold text-white" style={pending ? '' : 'display:none'}>{pending > 99 ? '99+' : pending}</span></a> : null}
                <a href="/alerts" class="btn btn-g relative !p-2" aria-label={t('Alerts')}><i data-lucide="bell"></i>{unread ? <span class="absolute -right-1 -top-1 rounded-full bg-rose-600 px-1.5 text-[10px] font-semibold text-white">{unread > 99 ? '99+' : unread}</span> : null}</a>
                <div x-data="{o:false}" class="relative">
                  <button {...{ '@click': 'o=!o' }} class="flex items-center gap-2 rounded-lg p-1 text-sm hover:bg-slate-50">
                    <span class="grid h-8 w-8 place-items-center rounded-full bg-gradient-to-br from-teal-500 to-sky-600 font-semibold text-white">{u.name.slice(0, 1).toUpperCase()}</span>
                    <span class="hidden text-left leading-tight sm:block"><span class="block font-medium text-slate-800">{u.name}</span><span class="block text-xs text-slate-500">{roleName}</span></span>
                  </button>
                  <div x-show="o" x-cloak {...{ '@click.outside': 'o=false' }} class="card absolute right-0 z-50 mt-2 w-52 p-1 shadow-lg">
                    <div class="border-b px-3 py-2 sm:hidden"><b class="block text-sm">{u.name}</b><span class="text-xs text-slate-500">{roleName}</span></div>
                    <button type="button" onclick="chDoInstall()" class="ch-install hidden flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50"><i data-lucide="smartphone" class="h-4 w-4"></i>{t('Install app')}</button>
                    <a href="/password" class="flex items-center gap-2 rounded-lg px-3 py-2 text-sm hover:bg-slate-50"><i data-lucide="key-round" class="h-4 w-4"></i>{t('Change password')}</a>
                    <form method="post" action="/logout"><button class="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50"><i data-lucide="log-out" class="h-4 w-4"></i>{t('Sign out')}</button></form>
                  </div>
                </div>
              </div>
              {showSwitcher ? (
                <div class="flex w-full gap-2 md:hidden">
                  {multi ? (
                    <form method="post" action="/scope" class="flex-1">
                      <select name="entity_id" class="inp !py-1.5 font-semibold text-white" style={`background:${wsColor};border-color:${wsColor};color:#fff`} onchange="this.form.submit()" aria-label={t('Workspace')}>
                        {a.allEntities.map((e) => <option value={e.id} selected={ws?.id === e.id} style="color:#1e293b;background:#fff">{e.name}{pendingBy[e.id] && ws?.id !== e.id ? ` (${pendingBy[e.id]})` : ''}</option>)}
                      </select>
                    </form>
                  ) : null}
                  <BranchSel cls="flex-1 [&_select]:!w-full" />
                </div>
              ) : null}
            </header>
            <main class="mx-auto max-w-[1500px] p-4 sm:p-6">
              <Messages app={app} />
              {children}
            </main>
          </div>
        </div>
        <nav class="bottomnav fixed inset-x-0 bottom-0 z-30 grid border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden" style={`grid-template-columns:repeat(${bottom.length + 1},1fr)`}>
          {bottom.map(([h, i, l]) => (
            <a href={h} class={`relative flex flex-col items-center gap-0.5 py-2 text-[11px] ${isOn(h) ? 'font-semibold text-teal-700' : 'text-slate-500'}`}>
              <i data-lucide={i} class="h-5 w-5"></i><span class="max-w-full truncate px-1">{t(l)}</span>
              {h === '/alerts' && unread ? <span class="absolute right-[28%] top-1 h-2 w-2 rounded-full bg-rose-500"></span> : null}
              {h === '/finance/approvals' ? <span data-pending class="absolute right-[18%] top-0.5 rounded-full bg-amber-500 px-1 text-[10px] font-semibold leading-4 text-white" style={pending ? '' : 'display:none'}>{pending > 99 ? '99+' : pending}</span> : null}
            </a>
          ))}
          <button {...{ '@click': 'nav=true' }} class="flex flex-col items-center gap-0.5 py-2 text-[11px] text-slate-500"><i data-lucide="menu" class="h-5 w-5"></i>{t('Menu')}</button>
        </nav>
        <script>lucide.createIcons();</script>
        {scripts}
      </body>
    </html>
  );
}

export function MobileLayout({ app, title, children, scripts }: { app: App; title: string; children: Child; scripts?: Child }) {
  const u = app.user!;
  return (
    <html lang={app.lang} class={app.theme === 'dark' ? 'dark' : ''}>
      <Head title={title} app={app} />
      <body class="min-h-screen bg-slate-100 pb-10">
        <header class="brand-bar sticky top-0 z-20 flex items-center gap-3 px-4 py-3 text-white shadow">
          <span class="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white p-1"><img src="/brand/logo-mark.webp" alt="" class="h-full w-full object-contain" /></span>
          <div class="min-w-0 leading-tight"><div class="truncate font-semibold">{u.name}</div><div class="text-xs text-sky-100">{t(ROLES[u.role] ?? u.role)}</div></div>
          <div class="ml-auto flex items-center gap-1">
            <LangSwitch app={app} dark />
            <ThemeToggle dark />
            <div x-data="{o:false}" class="relative">
              <button type="button" {...{ '@click': 'o=!o' }} class="rounded-lg p-2 hover:bg-white/10" aria-label={t('Menu')}><i data-lucide="ellipsis-vertical" class="h-5 w-5"></i></button>
              <div x-show="o" x-cloak {...{ '@click.outside': 'o=false' }} class="card absolute right-0 z-50 mt-2 w-48 p-1 text-slate-800 shadow-lg">
                <button type="button" onclick="chDoInstall()" class="ch-install hidden w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50">{t('Install app')}</button>
                <a href="/password" class="block rounded-lg px-3 py-2 text-sm hover:bg-slate-50">{t('Change password')}</a>
                <form method="post" action="/logout"><button class="w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-50">{t('Sign out')}</button></form>
              </div>
            </div>
          </div>
        </header>
        <main class="mx-auto max-w-xl space-y-4 p-4">
          <Messages app={app} />
          {children}
        </main>
        <script>lucide.createIcons();</script>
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
        {STYLE}
        {raw('<style>main>*{animation:none}@media print{.noprint{display:none}body{background:#fff}} .sheet{max-width:800px;margin:20px auto;background:#fff;padding:36px;border:1px solid #e2e8f0} .sheet td,.sheet th{padding:6px 8px;border-bottom:1px solid #e2e8f0;text-align:left;font-size:14px}</style>')}
      </head>
      <body class="bg-slate-100">
        <div class="noprint mx-auto mt-4 flex max-w-[800px] justify-end"><button onclick="window.print()" class="rounded bg-teal-700 px-4 py-2 text-white">{t('Print / save PDF')}</button></div>
        <div class="sheet">{children}</div>
      </body>
    </html>
  );
}

/** Bare page for login / setup */
export function BarePage({ title, children, appName, lang = 'en' }: { title: string; children: Child; appName: string; lang?: Lang }) {
  return (
    <html lang={lang} class="h-full">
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
        {STYLE}
      </head>
      <body class="h-full">{children}</body>
    </html>
  );
}
