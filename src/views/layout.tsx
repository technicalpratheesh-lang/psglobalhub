// Page shells: office layout (sidebar + top bar + mobile bottom nav), mobile layout (field app / student portal),
// print layout and the bare page used for sign-in. All labels go through t() so they follow the user's language.
import { entLogos } from './docs';
import type { Child } from 'hono/jsx';
import { raw } from 'hono/html';
import type { App } from '../lib/app';
import { ROLES } from '../lib/config';
import { shows, visibleMenu } from '../lib/menu';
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
.brand-bar{background:linear-gradient(90deg,#0b2a4a,#0f4c75)}
/* ---------- side menu: light, simple; icon headers; shrinks to an icon rail on desktop ---------- */
.side{background:#fff;border-right:1px solid #e6ebf1;--ws:#14a38b}
.side-search{width:100%;border:1px solid #e3e9f0;border-radius:.7rem;background:#f6f8fb;padding:.5rem .7rem .5rem 2.1rem;font-size:.85rem;color:#0f172a;outline:none;transition:border-color .15s,background .15s}.side-search:focus{background:#fff;border-color:var(--ws)}
.nav-a{position:relative;display:flex;align-items:center;gap:.7rem;padding:.5rem .7rem;border-radius:.65rem;font-size:.875rem;font-weight:500;color:#475569;transition:background .15s,color .15s}
.nav-a:hover{background:#f1f5f9;color:#0f172a}.nav-a svg{width:18px;height:18px;flex-shrink:0;color:#94a3b8;transition:color .15s}.nav-a:hover svg{color:#475569}
.nav-a.on{background:color-mix(in srgb,var(--ws) 11%,#fff);color:color-mix(in srgb,var(--ws) 80%,#000);font-weight:600}.nav-a.on svg{color:var(--ws)}
.nav-a.on::before{content:'';position:absolute;left:-.75rem;top:.45rem;bottom:.45rem;width:3px;border-radius:0 3px 3px 0;background:var(--ws)}
.nav-badge{margin-left:auto;min-width:1.25rem;border-radius:999px;padding:0 .4rem;text-align:center;font-size:.68rem;font-weight:700;line-height:1.15rem;color:#fff;background:#f59e0b}
.nav-h{display:flex;align-items:center;gap:.6rem;width:100%;margin-top:.35rem;padding:.5rem .7rem;border-radius:.65rem;font-size:.8rem;font-weight:600;color:#334155;cursor:pointer;list-style:none;user-select:none}.nav-h:hover{background:#f6f8fb}
.nav-h::-webkit-details-marker{display:none}.nav-h>svg:first-child{width:18px;height:18px;color:#64748b}.nav-h .chev{margin-left:auto;width:14px;height:14px;color:#94a3b8;transition:transform .2s}details[open]>.nav-h .chev{transform:rotate(90deg)}
.nav-sub{margin:.1rem 0 .2rem 1.05rem;padding-left:.55rem;border-left:1px solid #e6ebf1}.nav-sub .nav-a{padding:.4rem .6rem;font-size:.84rem}.nav-sub .nav-a.on::before{left:-.62rem}
.side-ws{display:flex;align-items:center;gap:.55rem;border-radius:.7rem;padding:.5rem .65rem;background:color-mix(in srgb,var(--ws) 9%,#fff);border:1px solid color-mix(in srgb,var(--ws) 22%,#fff)}
.side-user{display:flex;align-items:center;gap:.6rem;border-radius:.7rem;padding:.45rem .5rem}.side-user:hover{background:#f6f8fb}
@media (min-width:1024px){
  html.nav-mini .side{width:4.6rem}html.nav-mini .side .nav-label,html.nav-mini .side .chev,html.nav-mini .side .nav-badge,html.nav-mini .side .side-hide{display:none!important}
  html.nav-mini .side .nav-a,html.nav-mini .side .nav-h{justify-content:center;padding:.55rem}html.nav-mini .side .nav-sub{margin:0;padding:0;border:0}
  html.nav-mini .side .nav-h{pointer-events:none;margin-top:.5rem;height:1px;padding:0;background:#e6ebf1;border-radius:0}html.nav-mini .side .nav-h svg{display:none}
  html.nav-mini .side details>.nav-sub{display:block!important}html.nav-mini .side .side-ws,html.nav-mini .side .side-user{justify-content:center}
  html.nav-mini .side .nav-a.on::before{left:-.55rem}html.nav-mini .side .mini-flip{transform:rotate(180deg)}
}
html.dark .side{background:#0d1626;border-color:#1c2940}html.dark .side-search{background:#111c2f;border-color:#22314b;color:#e6edf7}
html.dark .nav-a{color:#b7c4d6}html.dark .nav-a:hover,html.dark .nav-h:hover,html.dark .side-user:hover{background:#16233a;color:#fff}html.dark .nav-h{color:#d5deea}
html.dark .nav-a.on{background:color-mix(in srgb,var(--ws) 22%,#0d1626);color:#fff}html.dark .nav-sub{border-color:#1f2d47}
html.dark .side-ws{background:color-mix(in srgb,var(--ws) 16%,#0d1626);border-color:color-mix(in srgb,var(--ws) 35%,#0d1626)}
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
  main .grid>*{min-width:0}main .btn{white-space:normal}
  .tbl-cards td{min-width:0;overflow-wrap:anywhere}.tbl-cards .td-v{min-width:0;flex:1}.tbl-cards td:not([data-label]){justify-content:flex-start;text-align:left}.tbl-cards td:not([data-label])::before{display:none}
  .tbl-cards .whitespace-nowrap{white-space:normal}.tbl-cards .font-mono{white-space:nowrap}.tbl-cards td input:not([type=checkbox]):not([type=radio]),.tbl-cards td select{max-width:60vw}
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
// words used by public/vendor/docscan.js (attachment preview and reading)
const DOC_WORDS = ['Preview', 'Preview not available.', 'Open file', 'Close', 'Reading the document… the first time takes a little longer.', 'Filled from the document — please check before saving', 'The document shows something different from what you typed', 'No details could be read. Please type them.', 'Reference / UTR', 'Amount (₹)', 'Date', 'Actual payment time', 'Payment sent by / GPay name', 'Mode'];
const PWA_JS = raw(`<script>if('serviceWorker' in navigator){addEventListener('load',function(){navigator.serviceWorker.register('/sw.js').catch(function(){})})}
var chInstall=null;addEventListener('beforeinstallprompt',function(e){e.preventDefault();chInstall=e;document.querySelectorAll('.ch-install').forEach(function(x){x.classList.remove('hidden')})});
function chDoInstall(){if(chInstall){chInstall.prompt();chInstall=null;document.querySelectorAll('.ch-install').forEach(function(x){x.classList.add('hidden')})}}</script>`);

const THEME_JS = raw(`<script>function chTheme(){var d=document.documentElement.classList.toggle('dark');document.cookie='ch_theme='+(d?'dark':'light')+';path=/;max-age=31536000;samesite=lax';var m=document.querySelector('meta[name=theme-color]');if(m)m.content=d?'#0b1220':'#0b2a4a'}</script>`);

const BOOT = raw(`<style>html.psg-boot body{overflow:hidden}html.psg-boot::before{content:attr(data-psg-t);position:fixed;inset:0;z-index:9998;display:grid;place-items:center;padding-top:150px;box-sizing:border-box;font:600 16px system-ui,-apple-system,Segoe UI,sans-serif;color:#0f172a;background:var(--psg-logo,url('/brand/logo-mark.webp')) no-repeat center calc(50% - 20px)/40px,rgba(248,250,252,.86);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}html.dark.psg-boot::before{color:#e2e8f0;background:var(--psg-logo,url('/brand/logo-mark.webp')) no-repeat center calc(50% - 20px)/40px,rgba(11,18,32,.86)}html.psg-boot::after{content:"";position:fixed;left:50%;top:50%;width:84px;height:84px;margin:-62px 0 0 -42px;z-index:9999;border-radius:50%;background:conic-gradient(from 0deg,transparent 0 25%,var(--psg-c,#14a38b) 75%,transparent);-webkit-mask:radial-gradient(farthest-side,transparent calc(100% - 7px),#000 calc(100% - 6px));mask:radial-gradient(farthest-side,transparent calc(100% - 7px),#000 calc(100% - 6px));animation:psgSpin .9s linear infinite}@keyframes psgSpin{to{transform:rotate(360deg)}}</style><script>(function(){try{var j=JSON.parse(sessionStorage.getItem('psgLoad')||'null');if(j&&Date.now()-j.at<30000&&j.boot){var h=document.documentElement;h.classList.add('psg-boot');h.setAttribute('data-psg-t',j.t+' …');if(j.c)h.style.setProperty('--psg-c',j.c);setTimeout(function(){h.classList.remove('psg-boot')},20000)}}catch(e){}})()</script>`);

/** Staff, nurses and customers belong to one business: their screens carry that business's logo, not PSGlobalHub's. */
const OWN_BRAND = ['nurse', 'staff', 'field_coordinator', 'client'];
export function ownBrand(app: App) {
  const u: any = app.user;
  if (!u) return null;
  // office users: the open business's logo everywhere; the owner's side-by-side /group page keeps PSGlobalHub
  if (!OWN_BRAND.includes(u.role)) {
    const path = (() => { try { return new URL(app.c!.req.url).pathname; } catch { return ''; } })();
    const ws: any = app.access.workspace;
    return ws && !path.startsWith('/group') ? entLogos(ws) : null;
  }
  const e = app.access.allEntities.find((x: any) => x.id === u.entity_id) ?? app.access.entities.find((x: any) => x.id === u.entity_id) ?? app.access.entities[0];
  return e ? entLogos(e) : null;
}
const htmlBrand = (app: App) => { const b = ownBrand(app); return b ? { 'data-logo': b.mark, style: `--psg-logo:url('${b.mark}')` } : {}; };

function Head({ title, app, head }: { title: string; app: App; head?: Child }) {
  return (
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
      {BOOT}
      <title>{title} · {ownBrand(app)?.name ?? app.env.APP_NAME}</title>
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
      {raw(`<script>window.CH_T=${JSON.stringify({ yes: t('Yes'), cancel: t('Cancel'), ok: t('OK'), sure: t('Are you sure?'), 'Filter this list — name, phone, code…': t('Filter this list — name, phone, code…') }).replace(/</g, '\\u003c')}</script>`)}
      <script defer src="/vendor/sweetalert2.min.js"></script>
      <script defer src="/vendor/dialogs.js"></script>
      {raw(`<script>window.PSG_T=${JSON.stringify({ restored: t('Your unsaved entry was restored. Check it and tap Save.'), discard: t('Discard') }).replace(/</g, '\\u003c')}</script>`)}
      <script defer src="/vendor/ux.js"></script>
      {raw(`<script>window.DOC_T=${JSON.stringify(Object.fromEntries(DOC_WORDS.map((k) => [k, t(k)]))).replace(/</g, '\\u003c')}</script>`)}
      <script defer src="/vendor/docscan.js"></script>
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
  const badge = (href: string) => (href === '/finance/approvals' && pending ? pending : href === '/alerts' && unread ? unread : 0);
  const link = ([href, icon, text]: NavItem) => (
    <a href={href} title={t(text)} class={`nav-a ${isOn(href) ? 'on' : ''}`}><i data-lucide={icon}></i><span class="nav-label truncate">{t(text)}</span>
      {badge(href) ? <span class="nav-badge" style={href === '/alerts' ? 'background:#e11d48' : ''}>{badge(href) > 99 ? '99+' : badge(href)}</span> : null}</a>
  );
  const SEC_ICON: Record<string, string> = { 'Care operations': 'heart-handshake', 'DearCare Academy': 'graduation-cap', 'Front office': 'phone', Finance: 'wallet-cards', Payroll: 'banknote', Reports: 'chart-column', 'Academy website': 'globe', Organisation: 'building-2' };
  const section = (title: string, items: NavItem[], first: boolean) => (
    <details open={items.some(([h]) => isOn(h)) || first || undefined} data-k={title} class="nav-sec">
      <summary class="nav-h" title={t(title)}><i data-lucide={SEC_ICON[title] ?? 'folder'}></i><span class="nav-label">{t(title)}</span><i data-lucide="chevron-right" class="chev"></i></summary>
      <div class="nav-sub space-y-0.5">{items.map(link)}</div>
    </details>
  );
  const ws = a.workspace;
  const multi = a.allEntities.length > 1;
  const showSwitcher = multi || a.openBranches.length > 1;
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
  const canSearch = a.can('care') || a.can('academy') || a.can('reception');
  const BranchSel = ({ cls }: { cls: string }) => a.openBranches.length > 1 ? (
    <form method="post" action="/scope" class={cls}>
      <input type="hidden" name="entity_id" value={ws?.id ?? ''} />
      <select name="branch_id" class="inp !w-auto !py-1.5" onchange="this.form.submit()" aria-label={t('Branch')}>
        <option value="">{t('All branches')}</option>
        {a.openBranches.map((b) => <option value={b.id} selected={a.scopeBranchId === b.id}>{b.name}</option>)}
      </select>
    </form>
  ) : null;
  const roleName = t(ROLES[u.role] ?? u.role);

  // bottom navigation on phones: the four most used places for this role
  const bottom: NavItem[] = [['/app', 'house', 'Home']];
  if (care && a.can('care')) bottom.push(['/attendance-board', 'clipboard-check', 'Attendance']);
  if (a.can('finance.approve')) bottom.push(['/finance/approvals', 'badge-check', 'Approvals']);
  else if (a.can('finance.check')) bottom.push(['/daybook-check', 'check-check', 'Office check']);
  if (care && shows(a, 'duties')) bottom.push(['/m/duties', 'calendar-check', 'Duties']);
  else if (acad && shows(a, 'students')) bottom.push(['/m/students', 'graduation-cap', 'Students']);
  else if (shows(a, 'daybook')) bottom.push(['/m/transactions', 'receipt-indian-rupee', 'Day book']);
  if (bottom.length < 3 && shows(a, 'live')) bottom.push(['/live', 'map-pinned', 'Live']);
  bottom.splice(4);
  bottom.push(['/alerts', 'bell', 'Alerts']);

  return (
    <html lang={app.lang} class={`h-full bg-slate-50 ${app.theme === 'dark' ? 'dark' : ''}`} {...htmlBrand(app)}>
      <Head title={title} app={app} head={head} />
      <body class="h-full text-slate-800" x-data="{nav:false}">
        {raw(`<script>try{if(localStorage.getItem('navMini')==='1')document.documentElement.classList.add('nav-mini')}catch(e){}
function chMini(){var h=document.documentElement;h.classList.toggle('nav-mini');try{localStorage.setItem('navMini',h.classList.contains('nav-mini')?'1':'0')}catch(e){}}
addEventListener('DOMContentLoaded',function(){document.querySelectorAll('aside details[data-k]').forEach(function(d){var k='navSec:'+d.dataset.k,v=null;try{v=localStorage.getItem(k)}catch(e){}
if(v==='1')d.open=true;if(v==='0'&&!d.querySelector('.on'))d.open=false;d.addEventListener('toggle',function(){try{localStorage.setItem(k,d.open?'1':'0')}catch(e){}})})});</script>`)}
        <div class="min-h-full lg:flex">
          <aside x-bind:class="nav?'translate-x-0':'-translate-x-full'" class="side fixed inset-y-0 left-0 z-40 flex w-[16.5rem] -translate-x-full transform flex-col transition-[transform,width] duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0" style={`--ws:${wsColor}`}>
            <div class="flex items-center gap-2.5 px-4 pb-3 pt-4">
              <a href="/" class="flex min-w-0 items-center gap-2.5">
                <img src={ownBrand(app)?.mark ?? '/brand/logo-mark.webp'} alt="" class="h-9 w-9 shrink-0 rounded-xl object-contain" />
                {ownBrand(app) ? <span class="nav-label leading-tight"><span class="block text-[15px] font-extrabold text-slate-900 dark:text-white">{ownBrand(app)!.name}</span></span> : <span class="nav-label leading-tight"><span class="block text-[15px] font-extrabold tracking-wide text-slate-900 dark:text-white">PSGLOBAL<span style="color:var(--ws)">HUB</span></span><span class="block truncate text-[10px] font-medium uppercase tracking-[.12em] text-slate-400">{t(app.env.APP_TAGLINE ?? 'Centralised ERP Platform')}</span></span>}
              </a>
              <button type="button" class="ml-auto rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 lg:hidden" {...{ '@click': 'nav=false' }} aria-label={t('Close')}><i data-lucide="x" class="h-5 w-5"></i></button>
            </div>
            {ws ? (
              <div class="px-3">
                <div class="side-ws" title={ws.name}>
                  <span class="h-2.5 w-2.5 shrink-0 rounded-full" style="background:var(--ws)"></span>
                  <span class="nav-label min-w-0"><span class="block truncate text-[13px] font-semibold text-slate-800 dark:text-white">{ws.name}</span>{a.scopeBranchId ? <span class="block truncate text-[11px] text-slate-500">{a.branchById(a.scopeBranchId)?.name}</span> : a.openBranches.length > 1 ? <span class="block text-[11px] text-slate-500">{t('All branches')}</span> : null}</span>
                </div>
              </div>
            ) : null}
            {canSearch ? (
              <form method="get" action="/search" role="search" class="side-hide relative mx-3 mt-3">
                <i data-lucide="search" class="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"></i>
                <input id="gsearch" name="q" autocomplete="off" aria-label={t('Search')} placeholder={t('Search people, duties…  /')} class="side-search" />
              </form>
            ) : null}
            <nav class="flex-1 space-y-0.5 overflow-y-auto px-3 pb-4 pt-3">
              {(() => { let n = 0; return visibleMenu(a).map((sec) => sec.title ? section(sec.title, sec.items.map((x) => [x.href, x.icon, x.label] as NavItem), n++ === 0) : <div class="space-y-0.5">{sec.items.map((x) => link([x.href, x.icon, x.label]))}</div>); })()}
              {a.isOwner && ws ? <a href={`/entities/${ws.id}/menu`} title={t('Customise this menu')} class="nav-a mt-3 !text-xs !font-normal opacity-70"><i data-lucide="sliders-horizontal"></i><span class="nav-label truncate">{t('Customise menu for {name}', { name: ws.code })}</span></a> : null}
            </nav>
            <div class="flex items-center gap-1 border-t border-slate-100 p-2 dark:border-slate-800">
              <a href="/password" class="side-user min-w-0 flex-1" title={`${u.name} · ${roleName}`}>
                <span class="grid h-8 w-8 shrink-0 place-items-center rounded-full font-semibold text-white" style="background:var(--ws)">{u.name.slice(0, 1).toUpperCase()}</span>
                <span class="nav-label min-w-0 leading-tight"><span class="block truncate text-[13px] font-semibold text-slate-800 dark:text-white">{u.name}</span><span class="block truncate text-[11px] text-slate-500">{roleName}</span></span>
              </a>
              <button type="button" onclick="chMini()" class="hidden rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 lg:block" title={t('Shrink / expand menu')} aria-label={t('Shrink / expand menu')}><i data-lucide="panel-left-close" class="mini-flip h-[18px] w-[18px]"></i></button>
            </div>
          </aside>
          <div x-show="nav" x-cloak {...{ '@click': 'nav=false' }} class="fixed inset-0 z-30 bg-black/40 backdrop-blur-sm lg:hidden"></div>

          <div class="min-w-0 flex-1">
            <header class="topbar sticky top-0 z-20 flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white/90 px-3 py-2 backdrop-blur sm:gap-3 sm:px-5" style={ws ? `border-top:3px solid ${wsColor}` : undefined}>
              <button class="btn btn-g !p-2 lg:hidden" {...{ '@click': 'nav=true' }} aria-label={t('Menu')}><i data-lucide="menu"></i></button>
              <a href="/" class="flex items-center gap-2 lg:hidden"><img src={ownBrand(app)?.mark ?? '/brand/logo-mark.webp'} alt="" class="h-7 w-7 object-contain" /></a>
              {multi ? <WsTabs /> : ws ? <span class="hidden items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm font-semibold text-white md:flex" style={`background:${wsColor}`}>{ws.name}</span> : null}
              <BranchSel cls="hidden md:block" />
              <div class="ml-auto flex items-center gap-1.5 sm:gap-2">
                {canSearch ? <a href="/search" class="btn btn-g !p-2 lg:hidden" aria-label={t('Search')} title={t('Search')}><i data-lucide="search"></i></a> : null}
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
  const path = app.c ? new URL(app.c.req.url).pathname : '';
  // bottom bar for the staff app (nurses, internal staff, field coordinators)
  const staffNav: [string, string, string][] | null = ['nurse', 'staff', 'field_coordinator'].includes(u.role)
    ? [['/field', 'house', 'Home'], ...(u.role === 'nurse' ? [['/jobs', 'briefcase-medical', 'Duties'] as [string, string, string]] : []),
       ...(u.role === 'staff' ? [['/worklog', 'clipboard-pen', 'Daily work'] as [string, string, string]] : []),
       ['/my-reports', 'file-heart', 'Reports'], ['/me', 'user-round', 'Profile']]
    : u.role === 'client' ? [['/family', 'house', 'Home'], ['/family/reports', 'file-heart', 'Reports'], ['/family/activity', 'calendar-check', 'Activity'], ['/family/payments', 'wallet', 'Payments']]
    : null;
  return (
    <html lang={app.lang} class={app.theme === 'dark' ? 'dark' : ''} {...htmlBrand(app)}>
      <Head title={title} app={app} />
      <body class="min-h-screen bg-slate-100 pb-10">
        <header class="brand-bar sticky top-0 z-20 flex items-center gap-3 px-4 py-3 text-white shadow">
          <span class="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-white p-1"><img src={ownBrand(app)?.mark ?? '/brand/logo-mark.webp'} alt="" class="h-full w-full object-contain" /></span>
          <div class="min-w-0 leading-tight"><div class="truncate font-semibold">{u.name}</div>
            {app.access.roles.length > 1 ? (
              <form method="post" action="/scope" class="mt-0.5"><select name="entity_id" onchange="this.form.submit()" class="max-w-[11rem] truncate rounded bg-white/15 px-1 py-0.5 text-xs text-white" aria-label={t('Business')}>
                {app.access.roles.map((r) => { const e = app.access.allEntities.find((x) => x.id === r.entity_id); return e ? <option value={e.id} selected={app.access.workspace?.id === e.id} class="text-slate-800">{e.name} · {t(ROLES[r.role] ?? r.role)}</option> : null; })}
              </select></form>
            ) : <div class="text-xs text-sky-100">{t(ROLES[u.role] ?? u.role)}</div>}</div>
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
        <main class={`mx-auto max-w-xl space-y-4 p-4 ${staffNav ? 'pb-24' : ''}`}>
          <Messages app={app} />
          {children}
        </main>
        {staffNav ? (
          <nav class="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 backdrop-blur dark:bg-slate-900/95" style="padding-bottom:env(safe-area-inset-bottom)">
            <div class="mx-auto grid max-w-xl" style={`grid-template-columns:repeat(${staffNav.length},minmax(0,1fr))`}>
              {staffNav.map(([href, icon, lbl]) => (
                <a href={href} class={`flex flex-col items-center gap-0.5 py-2 text-[11px] ${path === href ? 'font-semibold text-teal-700' : 'text-slate-500'}`}><i data-lucide={icon} class="h-5 w-5"></i>{t(lbl)}</a>
              ))}
            </div>
          </nav>
        ) : null}
        <script>lucide.createIcons();</script>
        {scripts}
      </body>
    </html>
  );
}

export function PrintLayout({ title, children, color }: { title: string; children: Child; color?: string }) {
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
        <div class="noprint mx-auto mt-4 flex max-w-[800px] justify-end"><button onclick="window.print()" class="rounded bg-teal-700 px-4 py-2 text-white" style={color ? `background:${color}` : undefined}>{t('Print / save PDF')}</button></div>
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
        <script defer src="/vendor/ux.js"></script>
        {raw(`<script>window.DOC_T=${JSON.stringify(Object.fromEntries(DOC_WORDS.map((k) => [k, t(k)]))).replace(/</g, '\\u003c')}</script>`)}
        <script defer src="/vendor/docscan.js"></script>
        {STYLE}
      </head>
      <body class="h-full">{children}</body>
    </html>
  );
}
