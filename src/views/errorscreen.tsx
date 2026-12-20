// Friendly error screens with an animated icon: 404 not found, 403 no access, 429/503 server busy, 500 error,
// offline. Used by app.onError / app.notFound (signed-in pages get the normal menu around it).
import { raw } from 'hono/html';
import type { Child } from 'hono/jsx';

const P = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"';
const ICONS: Record<string, string> = {
  notfound: `<svg ${P}><path d="m13.5 8.5-5 5"/><path d="m8.5 8.5 5 5"/><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>`,
  forbidden: `<svg ${P}><rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/><path d="M12 15v2"/></svg>`,
  busy: `<svg ${P}><rect width="20" height="8" x="2" y="2" rx="2"/><rect width="20" height="8" x="2" y="14" rx="2"/><path d="M6 6h.01"/><path d="M6 18h.01"/><path d="M15 6h3"/><path d="M15 18h3"/></svg>`,
  error: `<svg ${P}><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>`,
  offline: `<svg ${P}><path d="M12 20h.01"/><path d="M8.5 16.43a5 5 0 0 1 7 0"/><path d="M2 8.82a15 15 0 0 1 4.17-2.65"/><path d="M10.66 5c4.01-.36 8.14.9 11.34 3.76"/><path d="M16.85 11.25a10 10 0 0 1 2.22 1.68"/><path d="M5 13a10 10 0 0 1 5.24-2.76"/><path d="m2 2 20 20"/></svg>`,
  expired: `<svg ${P}><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`,
};
export type ErrKind = keyof typeof ICONS;

const LOOK: Record<string, { bg: string; fg: string; title: string; ml: string; text: string }> = {
  notfound: { bg: '#e0f2fe', fg: '#0284c7', title: 'Page not found', ml: 'പേജ് കണ്ടെത്തിയില്ല', text: 'The link may be old or typed wrongly, or the record was removed.' },
  forbidden: { bg: '#ede9fe', fg: '#7c3aed', title: 'No access to this page', ml: 'ഈ പേജ് തുറക്കാൻ അനുവാദമില്ല', text: 'Your role does not include this section. Ask the owner or a manager if you need it.' },
  busy: { bg: '#fef3c7', fg: '#d97706', title: 'Server is busy', ml: 'സെർവർ തിരക്കിലാണ്', text: 'Too many requests right now. Wait a minute and try again — nothing was lost.' },
  error: { bg: '#ffe4e6', fg: '#e11d48', title: 'Something went wrong', ml: 'എന്തോ പിശക് സംഭവിച്ചു', text: 'The server could not finish this page. Please try again.' },
  offline: { bg: '#fee2e2', fg: '#dc2626', title: 'No internet connection', ml: 'ഇന്റർനെറ്റ് കണക്ഷൻ ഇല്ല', text: 'Check mobile data or Wi-Fi and try again.' },
  expired: { bg: '#f1f5f9', fg: '#475569', title: 'Session expired', ml: 'സെഷൻ അവസാനിച്ചു', text: 'Please sign in again.' },
};

const CSS = raw(`<style>.es-ico{width:128px;height:128px;margin:0 auto;display:grid;place-items:center;border-radius:40px;position:relative;animation:esFloat 3.2s ease-in-out infinite}
.es-ico svg{width:62px;height:62px}.es-ico:after{content:"";position:absolute;inset:-10px;border-radius:48px;border:2px solid currentColor;opacity:.25;animation:esPing 2.4s ease-out infinite}
.es-code{font:800 64px/1 system-ui,sans-serif;letter-spacing:-2px;opacity:.12;margin-top:-6px}
@keyframes esFloat{50%{transform:translateY(-8px)}}@keyframes esPing{0%{transform:scale(.9);opacity:.35}100%{transform:scale(1.25);opacity:0}}
@media (prefers-reduced-motion:reduce){.es-ico,.es-ico:after{animation:none}}</style>`);

export function ErrorScreen({ kind, code, message, refNo, actions, detail }: { kind: ErrKind; code?: number | string; message?: string | null; refNo?: number | null; actions?: Child; detail?: Child }) {
  const L = LOOK[kind] ?? LOOK.error;
  return (
    <div class="mx-auto mt-8 max-w-lg px-4 pb-10 text-center">
      {CSS}
      <div class="es-ico" style={`background:${L.bg};color:${L.fg}`}>{raw(ICONS[kind] ?? ICONS.error)}</div>
      {code ? <div class="es-code" style={`color:${L.fg}`}>{code}</div> : <div class="h-6"></div>}
      <h1 class="text-xl font-bold text-slate-800">{L.title}</h1>
      <div class="text-sm text-slate-500">{L.ml}</div>
      <p class="mt-3 text-slate-600">{message && message !== L.title ? message : L.text}{refNo ? <> Reference <b>#{refNo}</b>.</> : null}</p>
      {detail}
      <div class="mt-6 flex flex-wrap justify-center gap-2">
        {actions ?? <>
          <a href="javascript:history.back()" class="btn btn-g">Back</a>
          {kind === 'busy' || kind === 'error' || kind === 'offline' ? <a href="javascript:location.reload()" class="btn btn-p"><i data-lucide="rotate-cw"></i>Try again</a> : <a href="/app" class="btn btn-p"><i data-lucide="house"></i>Home</a>}
        </>}
      </div>
      {kind === 'busy' ? raw(`<p class="mt-3 text-xs text-slate-400" id="es-auto">Retrying by itself in <b>20</b> s…</p><script>(function(){var n=20,b=document.querySelector('#es-auto b');var t=setInterval(function(){n--;if(b)b.textContent=n;if(n<=0){clearInterval(t);location.reload()}},1000)})()</script>`) : null}
    </div>
  );
}

/** Errors that mean "the database / platform is overloaded right now", not a bug */
export function isBusy(err: any): boolean {
  const m = String(err?.message ?? err ?? '');
  return /D1_ERROR.*(limit|overloaded|too many|7500|busy)|exceeded.*(limit|quota)|Too many requests|Network connection lost|storage operation exceeded|timed? ?out|reset because its code was updated/i.test(m);
}

export function kindFor(status: number): ErrKind {
  return status === 404 ? 'notfound' : status === 403 ? 'forbidden' : status === 429 || status === 503 ? 'busy' : status === 401 ? 'expired' : 'error';
}
