// Layout and shared components for the academy website.
import type { Child } from 'hono/jsx';
import { raw } from 'hono/html';
import { lines, media, type Settings } from './lib';

/* ---------- icons (stroke icons, lucide-style) ---------- */
const P: Record<string, string> = {
  phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z"/>',
  mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
  clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
  pin: '<path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
  arrow: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  checkc: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
  play: '<path d="M7 4v16l13-8z" fill="currentColor"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  cap: '<path d="M22 10 12 5 2 10l10 5 10-5Z"/><path d="M6 12v5c3 3 9 3 12 0v-5"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
  award: '<circle cx="12" cy="8" r="6"/><path d="M15.48 12.89 17 22l-5-3-5 3 1.52-9.11"/>',
  steth: '<path d="M4.8 2.3A.3.3 0 1 0 5 2H4a2 2 0 0 0-2 2v5a6 6 0 0 0 6 6 6 6 0 0 0 6-6V4a2 2 0 0 0-2-2h-1a.2.2 0 1 0 .3.3"/><path d="M8 15v1a6 6 0 0 0 6 6 6 6 0 0 0 6-6v-4"/><circle cx="20" cy="10" r="2"/>',
  heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/>',
  shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
  cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
  book: '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
  brief: '<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>',
  star: '<path d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01z" fill="currentColor"/>',
  quote: '<path d="M3 21c3 0 7-1 7-8V5c0-1.25-.76-2-2-2H4c-1.25 0-2 .75-2 2v6c0 1.25.75 2 2 2h3c0 4-1 5-4 5zm12 0c3 0 7-1 7-8V5c0-1.25-.76-2-2-2h-4c-1.25 0-2 .75-2 2v6c0 1.25.75 2 2 2h3c0 4-1 5-4 5z"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
  spark: '<path d="M12 3l1.9 5.8L20 10l-6.1 1.2L12 17l-1.9-5.8L4 10l6.1-1.2z"/>',
  build: '<rect x="4" y="2" width="16" height="20" rx="2"/><path d="M9 22v-4h6v4M8 6h.01M16 6h.01M12 6h.01M12 10h.01M12 14h.01M16 10h.01M16 14h.01M8 10h.01M8 14h.01"/>',
  login: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><path d="m10 17 5-5-5-5"/><path d="M15 12H3"/>',
  file: '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><path d="M14 2v6h6M16 13H8M16 17H8M10 9H8"/>',
  verify: '<path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z"/><path d="m9 12 2 2 4-4"/>',
  alert: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',
  ban: '<circle cx="12" cy="12" r="10"/><path d="m4.9 4.9 14.2 14.2"/>',
  wa: '<path fill="currentColor" stroke="none" d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35zM12.05 21.8h-.01a9.87 9.87 0 0 1-5.03-1.38l-.36-.21-3.74.98 1-3.65-.24-.37a9.86 9.86 0 0 1-1.51-5.26c0-5.45 4.44-9.88 9.9-9.88 2.64 0 5.12 1.03 6.99 2.9a9.82 9.82 0 0 1 2.89 6.99c0 5.45-4.44 9.88-9.89 9.88zm8.41-18.3A11.82 11.82 0 0 0 12.05 0C5.5 0 .16 5.34.16 11.89c0 2.1.55 4.14 1.59 5.95L.06 24l6.3-1.65a11.9 11.9 0 0 0 5.68 1.45h.01c6.55 0 11.89-5.34 11.89-11.89 0-3.18-1.24-6.16-3.48-8.41z"/>',
  fb: '<path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z"/>',
  ig: '<rect x="2" y="2" width="20" height="20" rx="5"/><circle cx="12" cy="12" r="4"/><path d="M17.5 6.5h.01"/>',
  yt: '<path d="M2.5 17a24.12 24.12 0 0 1 0-10 2 2 0 0 1 1.4-1.4 49.56 49.56 0 0 1 16.2 0A2 2 0 0 1 21.5 7a24.12 24.12 0 0 1 0 10 2 2 0 0 1-1.4 1.4 49.55 49.55 0 0 1-16.2 0A2 2 0 0 1 2.5 17"/><path d="m10 15 5-3-5-3z"/>',
  li: '<path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z"/><rect x="2" y="9" width="4" height="12"/><circle cx="4" cy="4" r="2"/>',
};
export const Icon = ({ n, cls = 'h-5 w-5' }: { n: string; cls?: string }) =>
  raw(`<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[n] ?? ''}</svg>`);

/* ---------- page shell ---------- */
export type Meta = { title?: string; description?: string; image?: string | null; path: string; noindex?: boolean; jsonld?: object };

const NAV: [string, string][] = [['/', 'Home'], ['/courses', 'Courses'], ['/about', 'About'], ['/videos', 'Videos'], ['/news', 'News'], ['/contact', 'Contact']];

export function Layout({ s, meta, children, siteUrl, dashboardUrl }: { s: Settings; meta: Meta; children: Child; siteUrl: string; dashboardUrl: string }) {
  const name = s.site_name || 'DearCare Academy';
  const title = meta.title ? `${meta.title} | ${name}` : s.seo_title || name;
  const desc = meta.description || s.seo_description || '';
  const canonical = siteUrl + meta.path;
  const img = meta.image ? (meta.image.startsWith('http') ? meta.image : siteUrl + meta.image) : siteUrl + (media(s.hero_image) ?? '/assets/brand/academy-logo.webp');
  const logo = media(s.logo) ?? '/assets/brand/academy-logo.webp';
  const wa = (s.whatsapp || '').replace(/\D/g, '');
  const org = {
    '@context': 'https://schema.org', '@type': 'EducationalOrganization', name, url: siteUrl, logo: siteUrl + logo,
    telephone: s.phone || undefined, email: s.email || undefined,
    address: s.address_head ? { '@type': 'PostalAddress', streetAddress: lines(s.address_head).slice(1).join(', '), addressLocality: 'Kozhikode', addressRegion: 'Kerala', addressCountry: 'IN' } : undefined,
    sameAs: [s.facebook, s.instagram, s.youtube, s.linkedin].filter(Boolean),
  };
  const on = (href: string) => (href === '/' ? meta.path === '/' : meta.path === href || meta.path.startsWith(href + '/'));
  const socials: [string, string][] = ([['facebook', 'fb'], ['instagram', 'ig'], ['youtube', 'yt'], ['linkedin', 'li']] as [string, string][]).filter(([k]) => s[k]);
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
        <title>{title}</title>
        <meta name="description" content={desc} />
        <link rel="canonical" href={canonical} />
        {meta.noindex ? <meta name="robots" content="noindex" /> : null}
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content={name} />
        <meta property="og:title" content={title} />
        <meta property="og:description" content={desc} />
        <meta property="og:url" content={canonical} />
        <meta property="og:image" content={img} />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="theme-color" content="#0b2f57" />
        <link rel="icon" type="image/png" href="/assets/brand/favicon.png" />
        <link rel="apple-touch-icon" href="/assets/brand/apple-touch-icon.png" />
        <link rel="preload" href="/assets/fonts/jakarta.woff2" as="font" type="font/woff2" crossorigin="" />
        <link rel="stylesheet" href="/assets/site.css" />
        {raw(`<script type="application/ld+json">${JSON.stringify(org).replace(/</g, '\\u003c')}</script>`)}
        {meta.jsonld ? raw(`<script type="application/ld+json">${JSON.stringify(meta.jsonld).replace(/</g, '\\u003c')}</script>`) : null}
      </head>
      <body>
        <a href="#main" class="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[90] focus:rounded-lg focus:bg-white focus:px-4 focus:py-2">Skip to content</a>
        {s.announcement ? <div class="bg-gradient-to-r from-navy-800 via-navy-700 to-brand-600 px-4 py-2 text-center text-[13px] font-medium text-white">{s.announcement} <a href="/enquiry" class="ml-1 underline decoration-white/50 underline-offset-2 hover:decoration-white">Enquire now →</a></div> : null}
        <header class="site-head sticky top-0 z-50">
          <div class="wrap flex h-[74px] items-center gap-6">
            <a href="/" class="flex shrink-0 items-center" aria-label={`${name} home`}><img src={logo} alt={name} class="h-12 w-auto sm:h-[54px]" width="196" height="54" /></a>
            <nav class="ml-auto hidden items-center gap-7 text-[15px] font-medium text-slate-600 lg:flex">
              {NAV.map(([h, t]) => <a href={h} class={`nav-link hover:text-navy-900 ${on(h) ? 'on text-navy-900' : ''}`}>{t}</a>)}
            </nav>
            <div class="ml-auto hidden items-center gap-2 lg:ml-0 lg:flex">
              <a href={`${dashboardUrl}/login`} class="btn btn-ghost !px-4 !py-2.5 text-sm"><Icon n="login" cls="h-4 w-4" />Student login</a>
              <a href="/register" class="btn btn-primary !px-5 !py-2.5 text-sm">Apply now</a>
            </div>
            <button data-menu aria-label="Menu" aria-expanded="false" aria-controls="mnav" class="ml-auto grid h-11 w-11 place-items-center rounded-full ring-1 ring-slate-200 lg:hidden"><Icon n="menu" /></button>
          </div>
          <div id="mnav" class="hidden border-t border-slate-100 bg-white lg:hidden">
            <nav class="wrap flex flex-col py-3 text-[17px] font-medium">
              {NAV.map(([h, t]) => <a href={h} class={`flex items-center justify-between rounded-xl px-3 py-3 ${on(h) ? 'bg-brand-50 text-brand-700' : 'text-navy-900'}`}>{t}<Icon n="arrow" cls="h-4 w-4 opacity-40" /></a>)}
              <a href="/verify" class="rounded-xl px-3 py-3 text-navy-900">Verify a certificate</a>
              <div class="mt-3 grid grid-cols-2 gap-2 pb-2">
                <a href={`${dashboardUrl}/login`} class="btn btn-ghost">Student login</a>
                <a href="/register" class="btn btn-primary">Apply now</a>
              </div>
            </nav>
          </div>
        </header>

        <main id="main">{children}</main>

        <footer class="navy-bg relative overflow-hidden text-slate-300">
          <div class="wrap grid gap-10 py-16 md:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1.2fr_1.2fr]">
            <div>
              <span class="inline-flex rounded-2xl bg-white px-4 py-3"><img src={logo} alt={name} class="h-10 w-auto" loading="lazy" /></span>
              <p class="mt-5 max-w-xs text-sm leading-relaxed text-slate-300/90">{s.footer_text}</p>
              {socials.length ? <div class="mt-5 flex gap-2">{socials.map(([k, ic]) => <a href={s[k]} target="_blank" rel="noopener" aria-label={k} class="grid h-10 w-10 place-items-center rounded-full bg-white/10 transition hover:-translate-y-0.5 hover:bg-brand-500"><Icon n={ic} cls="h-[18px] w-[18px]" /></a>)}</div> : null}
            </div>
            <div>
              <h4 class="text-sm font-semibold uppercase tracking-wider text-white">Explore</h4>
              <ul class="mt-4 space-y-2.5 text-sm">
                {[['/courses', 'All courses'], ['/about', 'About us'], ['/videos', 'Videos & gallery'], ['/news', 'News & updates'], ['/corporate', 'Hire our graduates'], ['/verify', 'Verify a certificate']].map(([h, t]) => <li><a href={h} class="transition hover:text-brand-300">{t}</a></li>)}
              </ul>
            </div>
            <div>
              <h4 class="text-sm font-semibold uppercase tracking-wider text-white">Visit us</h4>
              <div class="mt-4 space-y-4 text-sm">
                {[s.address_head, s.address_study].filter(Boolean).map((a) => { const l = lines(a); return <div class="flex gap-3"><Icon n="pin" cls="mt-0.5 h-4 w-4 shrink-0 text-brand-300" /><p><span class="font-semibold text-white">{l[0]}</span><br />{l.slice(1).map((x, i) => <>{i ? <br /> : null}{x}</>)}</p></div>; })}
              </div>
            </div>
            <div>
              <h4 class="text-sm font-semibold uppercase tracking-wider text-white">Talk to us</h4>
              <ul class="mt-4 space-y-3 text-sm">
                {s.phone ? <li><a href={`tel:${s.phone.replace(/[^\d+]/g, '')}`} class="flex items-center gap-3 hover:text-brand-300"><Icon n="phone" cls="h-4 w-4 text-brand-300" />{s.phone}</a></li> : null}
                {s.email ? <li><a href={`mailto:${s.email}`} class="flex items-center gap-3 break-all hover:text-brand-300"><Icon n="mail" cls="h-4 w-4 shrink-0 text-brand-300" />{s.email}</a></li> : null}
                {s.hours ? <li class="flex items-center gap-3"><Icon n="clock" cls="h-4 w-4 text-brand-300" />{s.hours}</li> : null}
              </ul>
              <form method="post" action="/subscribe" data-site-form class="mt-6">
                <label for="nl" class="text-sm font-semibold text-white">Course updates by email</label>
                <div class="mt-2 flex rounded-full bg-white/10 p-1 ring-1 ring-white/15 focus-within:ring-brand-300">
                  <input id="nl" name="email" type="email" required placeholder="Your email" class="min-w-0 flex-1 bg-transparent px-4 text-sm text-white placeholder-slate-400 focus:outline-none" />
                  <input type="text" name="company_website" tabindex={-1} autocomplete="off" class="hidden" aria-hidden="true" /><input type="hidden" name="_t" />
                  <button type="submit" class="rounded-full bg-brand-500 px-4 py-2 text-sm font-semibold text-white transition hover:bg-brand-400">Join</button>
                </div>
              </form>
            </div>
          </div>
          <div class="border-t border-white/10">
            <div class="wrap flex flex-col items-center justify-between gap-2 py-5 text-xs text-slate-400 sm:flex-row">
              <p>© <span data-year></span> {name}. All rights reserved.</p>
              <p>Part of the PSGlobalHub group</p>
            </div>
          </div>
        </footer>

        {wa ? (
          <a href={`https://wa.me/${wa}?text=${encodeURIComponent('Hi, I would like to know more about your courses.')}`} target="_blank" rel="noopener" aria-label="Chat on WhatsApp"
            class="wa-pulse fixed bottom-5 right-5 z-40 grid h-14 w-14 place-items-center rounded-full bg-[#25d366] text-white shadow-xl transition hover:scale-105"><Icon n="wa" cls="h-7 w-7" /></a>
        ) : null}

        <div id="lb" class="lb" role="dialog" aria-modal="true" aria-label="Media viewer">
          <button data-lb-close aria-label="Close" class="absolute right-4 top-4 grid h-11 w-11 place-items-center rounded-full bg-white/10 text-white hover:bg-white/20"><Icon n="x" /></button>
          <div id="lb-box" class="flex w-full max-w-5xl justify-center"></div>
        </div>
        <script src="/assets/site.js" defer></script>
      </body>
    </html>
  );
}

/* ---------- reusable blocks ---------- */
export const Honeypot = () => <><input type="text" name="company_website" tabindex={-1} autocomplete="off" class="hidden" aria-hidden="true" /><input type="hidden" name="_t" /></>;

export function SectionHead({ eyebrow, title, text, center = true }: { eyebrow?: string; title: Child; text?: Child; center?: boolean }) {
  return (
    <div class={`reveal ${center ? 'mx-auto max-w-2xl text-center' : 'max-w-2xl'}`}>
      {eyebrow ? <span class="eyebrow"><Icon n="spark" cls="h-3.5 w-3.5" />{eyebrow}</span> : null}
      <h2 class="h-section">{title}</h2>
      {text ? <p class="lead">{text}</p> : null}
    </div>
  );
}

export function PageHero({ eyebrow, title, text, crumbs, children }: { eyebrow?: string; title: Child; text?: Child; crumbs?: [string, string][]; children?: Child }) {
  return (
    <section class="hero-bg relative overflow-hidden">
      <span class="blob" style="width:420px;height:420px;background:#cfe9bd;top:-160px;right:-80px"></span>
      <span class="blob" style="width:360px;height:360px;background:#bae6fd;bottom:-200px;left:-100px;animation-delay:-7s"></span>
      <div class="wrap relative py-16 sm:py-20">
        {crumbs ? <nav class="rise mb-5 flex flex-wrap items-center gap-1.5 text-sm text-slate-500" aria-label="Breadcrumb">{[['/', 'Home'] as [string, string], ...crumbs].map(([h, t], i, a) => <>{i ? <span class="opacity-40">/</span> : null}{i === a.length - 1 ? <span class="text-navy-800">{t}</span> : <a href={h} class="hover:text-navy-900">{t}</a>}</>)}</nav> : null}
        {eyebrow ? <span class="eyebrow rise">{eyebrow}</span> : null}
        <h1 class="rise mt-4 max-w-3xl text-4xl leading-[1.1] sm:text-5xl" style="--d:.06s">{title}</h1>
        {text ? <p class="rise mt-5 max-w-2xl text-lg leading-relaxed text-slate-600" style="--d:.12s">{text}</p> : null}
        {children ? <div class="rise mt-8" style="--d:.18s">{children}</div> : null}
      </div>
    </section>
  );
}

export function CTA({ s }: { s: Settings }) {
  return (
    <section class="wrap py-20">
      <div class="reveal navy-bg relative overflow-hidden rounded-[2rem] px-6 py-14 text-center sm:px-14">
        <span class="blob" style="width:300px;height:300px;background:#68af43;top:-120px;left:10%;opacity:.4"></span>
        <div class="relative mx-auto max-w-2xl">
          <h2 class="text-3xl text-white sm:text-4xl">{s.cta_title || 'Ready to start your healthcare career?'}</h2>
          <p class="mt-4 text-lg text-slate-300">{s.cta_text}</p>
          <div class="mt-8 flex flex-wrap justify-center gap-3">
            <a href="/register" class="btn btn-light">Apply online <Icon n="arrow" /></a>
            <a href="/enquiry" class="btn bg-white/10 text-white ring-1 ring-white/25 hover:bg-white/20">Ask a question</a>
          </div>
        </div>
      </div>
    </section>
  );
}

export function Notice({ kind, title, children }: { kind: 'ok' | 'err'; title: string; children?: Child }) {
  return (
    <div class={`rise flex gap-3 rounded-2xl p-4 ring-1 ${kind === 'ok' ? 'bg-brand-50 text-brand-800 ring-brand-200' : 'bg-rose-50 text-rose-800 ring-rose-200'}`} role={kind === 'err' ? 'alert' : 'status'}>
      <Icon n={kind === 'ok' ? 'checkc' : 'alert'} cls="mt-0.5 h-5 w-5 shrink-0" />
      <div><p class="font-semibold">{title}</p>{children ? <div class="mt-1 text-sm opacity-90">{children}</div> : null}</div>
    </div>
  );
}
