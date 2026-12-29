// Page bodies for the academy website. Data is loaded in index.tsx and passed in.
import type { Child } from 'hono/jsx';
import { fmtDate, initials, inr, lines, media, pairs, paragraphs, youtubeId, type Course, type Settings } from './lib';
import { CTA, Honeypot, Icon, Notice, PageHero, SectionHead } from './views';

const HIGHLIGHT_ICONS = ['award', 'steth', 'users', 'brief', 'shield', 'heart', 'cap', 'book'];

/* ---------- cards ---------- */
export function CourseCard({ c, i = 0 }: { c: Course; i?: number }) {
  return (
    <a href={`/courses/${c.slug}`} class="card lift img-zoom group flex flex-col overflow-hidden" style={`--d:${i * 0.08}s`}>
      <div class="relative aspect-[16/10] overflow-hidden bg-navy-50">
        {media(c.image_key) ? <img src={media(c.image_key)!} alt={c.name} loading="lazy" class="h-full w-full object-cover" /> : <div class="grid h-full place-items-center text-navy-200"><Icon n="cap" cls="h-14 w-14" /></div>}
        <span class="absolute left-4 top-4 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1 text-xs font-semibold text-navy-800 shadow"><Icon n="cal" cls="h-3.5 w-3.5 text-brand-600" />{c.duration_label || `${c.duration_days} days`}</span>
      </div>
      <div class="flex flex-1 flex-col p-6">
        <h3 class="text-xl leading-snug group-hover:text-navy-700">{c.name}</h3>
        <p class="mt-2 line-clamp-3 text-[15px] leading-relaxed text-slate-600">{c.summary || c.tagline}</p>
        <div class="mt-4 flex flex-wrap gap-2">
          {c.age_limit ? <span class="chip"><Icon n="users" cls="h-3.5 w-3.5" />{c.age_limit}</span> : null}
          {c.show_fee && c.fee ? <span class="chip">{inr(c.fee)}</span> : null}
        </div>
        <span class="mt-auto inline-flex items-center gap-1.5 pt-6 text-sm font-semibold text-brand-700">View course <span class="transition group-hover:translate-x-1"><Icon n="arrow" cls="h-4 w-4" /></span></span>
      </div>
    </a>
  );
}

export function VideoCard({ v }: { v: any }) {
  const yt = youtubeId(v.youtube_url);
  const thumb = media(v.thumb_key) || (yt ? `https://i.ytimg.com/vi/${yt}/hqdefault.jpg` : null);
  const attrs = yt ? { 'data-yt': yt } : { 'data-video': media(v.file_key) ?? '' };
  return (
    <button type="button" {...attrs} class="card lift img-zoom group block w-full overflow-hidden text-left" aria-label={`Play video: ${v.title}`}>
      <div class="relative aspect-video overflow-hidden bg-navy-900">
        {thumb ? <img src={thumb} alt="" loading="lazy" class="h-full w-full object-cover opacity-90" /> : <div class="navy-bg h-full w-full"></div>}
        <span class="absolute inset-0 bg-gradient-to-t from-navy-950/70 via-transparent"></span>
        <span class="absolute left-1/2 top-1/2 grid h-16 w-16 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white/95 text-navy-800 shadow-xl transition group-hover:scale-110"><Icon n="play" cls="ml-1 h-6 w-6" /></span>
      </div>
      <div class="p-5"><h3 class="text-base">{v.title}</h3>{v.description ? <p class="mt-1 line-clamp-2 text-sm text-slate-500">{v.description}</p> : null}</div>
    </button>
  );
}

function Testimonials({ items }: { items: any[] }) {
  if (!items.length) return null;
  return (
    <section class="bg-slate-50/70 py-24">
      <div class="wrap">
        <SectionHead eyebrow="Student stories" title="Careers that started here" text="What our graduates say about their training and placement." />
        <div class="mt-14 grid gap-6 md:grid-cols-2 lg:grid-cols-3" data-stagger>
          {items.map((t) => (
            <figure class="card lift relative flex flex-col p-7">
              <Icon n="quote" cls="h-9 w-9 text-brand-200" />
              <div class="mt-3 flex gap-0.5 text-amber-400">{Array.from({ length: Math.max(1, Math.min(5, t.rating || 5)) }).map(() => <Icon n="star" cls="h-4 w-4" />)}</div>
              <blockquote class="mt-4 flex-1 text-[15px] leading-relaxed text-slate-700">“{t.quote}”</blockquote>
              <figcaption class="mt-6 flex items-center gap-3 border-t border-slate-100 pt-5">
                {media(t.photo_key) ? <img src={media(t.photo_key)!} alt="" class="h-11 w-11 rounded-full object-cover" loading="lazy" /> : <span class="grid h-11 w-11 place-items-center rounded-full bg-gradient-to-br from-navy-600 to-brand-500 text-sm font-bold text-white">{initials(t.name)}</span>}
                <span><span class="block font-semibold text-navy-900">{t.name}</span><span class="block text-sm text-slate-500">{t.role}</span></span>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}

function Faqs({ items, title = 'Frequently asked questions' }: { items: any[]; title?: string }) {
  if (!items.length) return null;
  return (
    <div class="mx-auto max-w-3xl">
      <SectionHead eyebrow="FAQs" title={title} />
      <div class="mt-10 space-y-3" data-stagger>
        {items.map((f, i) => (
          <details class="card group overflow-hidden transition" open={i === 0}>
            <summary class="flex items-center justify-between gap-4 p-5 text-left text-[16px] font-semibold text-navy-900 sm:p-6">{f.question}<span class="chev grid h-8 w-8 shrink-0 place-items-center rounded-full bg-brand-50 text-brand-700"><Icon n="plus" cls="h-4 w-4" /></span></summary>
            <div class="-mt-1 px-5 pb-6 text-[15px] leading-relaxed text-slate-600 sm:px-6">{f.answer}</div>
          </details>
        ))}
      </div>
    </div>
  );
}

function Partners({ items }: { items: any[] }) {
  if (!items.length) return null;
  const row = items.map((p) => {
    const img = <img src={media(p.logo_key) ?? ''} alt={p.name} loading="lazy" class="h-12 w-auto max-w-[150px] object-contain opacity-70 grayscale transition hover:opacity-100 hover:grayscale-0" />;
    return <li class="flex shrink-0 items-center px-8">{p.url ? <a href={p.url} target="_blank" rel="noopener">{img}</a> : img}</li>;
  });
  return (
    <section class="border-y border-slate-100 py-12">
      <p class="reveal text-center text-sm font-semibold uppercase tracking-[.18em] text-slate-400">Training & placement partners</p>
      <div class="relative mt-8 overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_12%,#000_88%,transparent)]">
        <ul class="marquee">{row}{row}</ul>
      </div>
    </section>
  );
}

/* ---------- home ---------- */
export function HomePage({ s, courses, videos, testimonials, faqs, partners, posts }: { s: Settings; courses: Course[]; videos: any[]; testimonials: any[]; faqs: any[]; partners: any[]; posts: any[] }) {
  const stats = pairs(s.stats);
  const why = pairs(s.why_points);
  const featured = courses.filter((c) => c.featured).length ? courses.filter((c) => c.featured) : courses;
  return (
    <>
      <section class="hero-bg relative overflow-hidden">
        <div class="dots pointer-events-none absolute inset-0 [mask-image:radial-gradient(600px_400px_at_70%_40%,#000,transparent)]"></div>
        <span class="blob" style="width:520px;height:520px;background:#cfe9bd;top:-200px;right:-120px"></span>
        <span class="blob" style="width:420px;height:420px;background:#bfdbfe;bottom:-220px;left:-140px;animation-delay:-9s"></span>
        <div class="wrap relative grid items-center gap-12 py-14 lg:grid-cols-[1.1fr_1fr] lg:py-20">
          <div>
            {s.hero_badge ? <span class="rise inline-flex items-center gap-2 rounded-full bg-white px-4 py-1.5 text-sm font-medium text-navy-800 shadow-sm ring-1 ring-slate-200"><span class="relative flex h-2 w-2"><span class="absolute inline-flex h-full w-full animate-ping rounded-full bg-brand-400 opacity-75"></span><span class="relative inline-flex h-2 w-2 rounded-full bg-brand-500"></span></span>{s.hero_badge}</span> : null}
            <h1 class="rise mt-6 text-[2.6rem] leading-[1.06] sm:text-6xl" style="--d:.08s">{heroTitle(s.hero_title || 'Start your career in healthcare today')}</h1>
            <p class="rise mt-6 max-w-xl text-lg leading-relaxed text-slate-600" style="--d:.16s">{s.hero_subtitle}</p>
            <div class="rise mt-9 flex flex-wrap gap-3" style="--d:.24s">
              <a href="/courses" class="btn btn-primary">Explore courses <Icon n="arrow" /></a>
              <a href="/enquiry" class="btn btn-ghost">Talk to admissions</a>
            </div>
            <div class="rise mt-10 grid max-w-lg grid-cols-2 gap-3 sm:grid-cols-2" style="--d:.32s">
              <a href="/enquiry" class="group flex items-center gap-3 rounded-2xl bg-white/80 p-3 ring-1 ring-slate-200 backdrop-blur transition hover:ring-brand-300"><span class="grid h-11 w-11 place-items-center rounded-xl bg-brand-50 text-brand-700"><Icon n="cap" /></span><span class="text-sm"><b class="block text-navy-900">Student enquiry</b><span class="text-slate-500">Start your journey</span></span></a>
              <a href="/corporate" class="group flex items-center gap-3 rounded-2xl bg-white/80 p-3 ring-1 ring-slate-200 backdrop-blur transition hover:ring-brand-300"><span class="grid h-11 w-11 place-items-center rounded-xl bg-navy-50 text-navy-700"><Icon n="build" /></span><span class="text-sm"><b class="block text-navy-900">Hospitals</b><span class="text-slate-500">Hire our graduates</span></span></a>
            </div>
          </div>
          <div class="relative mx-auto w-full max-w-lg">
            <div class="ring-spin absolute inset-6 rounded-full border-2 border-dashed border-brand-200"></div>
            <div class="absolute inset-12 rounded-full bg-gradient-to-br from-brand-100 via-white to-sky-100"></div>
            {media(s.hero_image) ? <img src={media(s.hero_image)!} alt="DearCare Academy nursing students" class="floaty relative mx-auto w-full max-w-md drop-shadow-2xl" fetchpriority="high" width="600" height="600" /> : null}
            <div class="rise absolute -left-2 top-16 hidden rounded-2xl bg-white p-3.5 shadow-xl ring-1 ring-slate-100 sm:flex sm:items-center sm:gap-3" style="--d:.5s"><span class="grid h-10 w-10 place-items-center rounded-xl bg-brand-500 text-white"><Icon n="shield" /></span><span class="text-sm"><b class="block text-navy-900">Verified certificates</b><span class="text-slate-500">Check online anytime</span></span></div>
            <div class="rise absolute -right-2 bottom-20 hidden rounded-2xl bg-white p-3.5 shadow-xl ring-1 ring-slate-100 sm:flex sm:items-center sm:gap-3" style="--d:.65s"><span class="grid h-10 w-10 place-items-center rounded-xl bg-navy-700 text-white"><Icon n="brief" /></span><span class="text-sm"><b class="block text-navy-900">Placement support</b><span class="text-slate-500">Hospitals & home care</span></span></div>
          </div>
        </div>
        {stats.length ? (
          <div class="wrap relative pb-16">
            <div class="reveal grid grid-cols-2 gap-px overflow-hidden rounded-3xl bg-slate-200/70 ring-1 ring-slate-200/70 md:grid-cols-4">
              {stats.map(([n, t]) => { const m = n.match(/^(\d+)(.*)$/); return <div class="bg-white/90 p-6 text-center backdrop-blur"><div class="text-3xl font-extrabold text-navy-900 sm:text-4xl">{m ? <span data-count={m[1]} data-suffix={m[2]}>{n}</span> : n}</div><div class="mt-1 text-sm text-slate-500">{t}</div></div>; })}
            </div>
          </div>
        ) : null}
      </section>

      <section class="py-24" id="courses">
        <div class="wrap">
          <div class="flex flex-wrap items-end justify-between gap-6">
            <SectionHead center={false} eyebrow="Our courses" title="Career-focused healthcare training" text="Practical programmes built with hospitals and care providers, so you are job-ready from day one." />
            <a href="/courses" class="reveal btn btn-ghost">All courses <Icon n="arrow" /></a>
          </div>
          <div class="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3" data-stagger>{featured.map((c, i) => <CourseCard c={c} i={i} />)}</div>
        </div>
      </section>

      <section class="relative overflow-hidden bg-slate-50/70 py-24">
        <div class="wrap grid items-center gap-14 lg:grid-cols-2">
          <div class="reveal reveal-l relative">
            {media(s.about_image) ? <img src={media(s.about_image)!} alt="" loading="lazy" class="aspect-[4/3] w-full rounded-[2rem] object-cover shadow-2xl" /> : null}
            <div class="absolute -bottom-6 -right-4 hidden rounded-2xl bg-white p-5 shadow-xl sm:block"><div class="text-3xl font-extrabold text-brand-600">100%</div><div class="text-sm text-slate-500">practical-first training</div></div>
          </div>
          <div class="reveal reveal-r">
            <span class="eyebrow"><Icon n="spark" cls="h-3.5 w-3.5" />About us</span>
            <h2 class="h-section">{s.about_title}</h2>
            <div class="prose-site mt-5 text-[16px]">{paragraphs(s.about_text).map((p) => <p>{p}</p>)}</div>
            <a href="/about" class="btn btn-primary mt-8">More about us <Icon n="arrow" /></a>
          </div>
        </div>
      </section>

      {why.length ? (
        <section class="py-24">
          <div class="wrap">
            <SectionHead eyebrow="Why DearCare" title="Training that gets you hired" />
            <div class="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4" data-stagger>
              {why.map(([t, x], i) => (
                <div class="card lift p-7">
                  <span class="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-navy-700 to-brand-500 text-white shadow-lg shadow-brand-500/20"><Icon n={HIGHLIGHT_ICONS[i % HIGHLIGHT_ICONS.length]} /></span>
                  <h3 class="mt-5 text-lg">{t}</h3><p class="mt-2 text-[15px] leading-relaxed text-slate-600">{x}</p>
                </div>
              ))}
            </div>
          </div>
        </section>
      ) : null}

      {videos.length ? (
        <section class="navy-bg relative overflow-hidden py-24 text-white">
          <div class="wrap">
            <div class="flex flex-wrap items-end justify-between gap-6">
              <div class="reveal max-w-2xl"><span class="eyebrow !bg-white/10 !text-brand-200 !ring-white/15">Inside the academy</span><h2 class="h-section !text-white">See our students in action</h2></div>
              <a href="/videos" class="reveal btn bg-white/10 text-white ring-1 ring-white/20 hover:bg-white/20">All videos <Icon n="arrow" /></a>
            </div>
            <div class="mt-12 grid gap-6 md:grid-cols-2 lg:grid-cols-3 [&_.card]:bg-white/5 [&_.card]:ring-white/10 [&_h3]:text-white [&_p]:text-slate-300" data-stagger>{videos.slice(0, 3).map((v) => <VideoCard v={v} />)}</div>
          </div>
        </section>
      ) : null}

      <Partners items={partners} />
      <Testimonials items={testimonials} />

      {posts.length ? (
        <section class="py-24">
          <div class="wrap">
            <div class="flex flex-wrap items-end justify-between gap-6"><SectionHead center={false} eyebrow="News" title="Latest from the academy" /><a href="/news" class="reveal btn btn-ghost">All news <Icon n="arrow" /></a></div>
            <div class="mt-12 grid gap-6 md:grid-cols-3" data-stagger>{posts.map((p) => <PostCard p={p} />)}</div>
          </div>
        </section>
      ) : null}

      <section class="py-24"><div class="wrap"><Faqs items={faqs} /></div></section>
      <CTA s={s} />
    </>
  );
}

/** Colour the last two words of the hero title */
function heroTitle(t: string): Child {
  const w = t.trim().split(/\s+/);
  if (w.length < 3) return <span class="text-shimmer">{t}</span>;
  return <>{w.slice(0, -2).join(' ')} <span class="text-shimmer">{w.slice(-2).join(' ')}</span></>;
}

/* ---------- courses ---------- */
export function CoursesPage({ s, courses, faqs }: { s: Settings; courses: Course[]; faqs: any[] }) {
  return (
    <>
      <PageHero crumbs={[['/courses', 'Courses']]} eyebrow="Courses" title="Find the right healthcare course for you" text="Every course combines classroom learning with supervised practice in hospitals and care centres, followed by placement support." />
      <section class="wrap py-20"><div class="grid gap-6 md:grid-cols-2 lg:grid-cols-3" data-stagger>{courses.map((c, i) => <CourseCard c={c} i={i} />)}</div>
        {!courses.length ? <p class="text-center text-slate-500">Courses will be announced soon. <a class="text-brand-700 underline" href="/enquiry">Leave an enquiry</a> and we will call you.</p> : null}</section>
      <section class="bg-slate-50/70 py-24"><div class="wrap"><Faqs items={faqs} /></div></section>
      <CTA s={s} />
    </>
  );
}

export function CoursePage({ s, c, videos, others }: { s: Settings; c: Course; videos: any[]; others: Course[] }) {
  const hl = pairs(c.highlights);
  const mods = pairs(c.curriculum);
  const careers = lines(c.careers);
  const tabs: [string, string][] = [['overview', 'Overview'], ...(mods.length ? [['curriculum', 'Curriculum'] as [string, string]] : []), ['eligibility', 'Eligibility'], ...(careers.length ? [['careers', 'Careers'] as [string, string]] : [])];
  return (
    <>
      <section class="hero-bg relative overflow-hidden">
        <span class="blob" style="width:420px;height:420px;background:#cfe9bd;top:-160px;right:-80px"></span>
        <div class="wrap relative grid items-center gap-10 py-14 lg:grid-cols-[1.15fr_1fr] lg:py-20">
          <div>
            <nav class="rise mb-5 flex items-center gap-1.5 text-sm text-slate-500" aria-label="Breadcrumb"><a href="/" class="hover:text-navy-900">Home</a><span class="opacity-40">/</span><a href="/courses" class="hover:text-navy-900">Courses</a></nav>
            <h1 class="rise text-4xl leading-[1.1] sm:text-5xl" style="--d:.05s">{c.name}</h1>
            {c.tagline ? <p class="rise mt-4 text-xl text-slate-600" style="--d:.1s">{c.tagline}</p> : null}
            <div class="rise mt-7 flex flex-wrap gap-3" style="--d:.15s">
              <span class="inline-flex items-center gap-2 rounded-2xl bg-white px-4 py-2.5 text-sm font-medium text-navy-800 ring-1 ring-slate-200"><Icon n="cal" cls="h-4 w-4 text-brand-600" />{c.duration_label || `${c.duration_days} days`}</span>
              {c.age_limit ? <span class="inline-flex items-center gap-2 rounded-2xl bg-white px-4 py-2.5 text-sm font-medium text-navy-800 ring-1 ring-slate-200"><Icon n="users" cls="h-4 w-4 text-brand-600" />{c.age_limit}</span> : null}
              <span class="inline-flex items-center gap-2 rounded-2xl bg-white px-4 py-2.5 text-sm font-medium text-navy-800 ring-1 ring-slate-200"><Icon n="award" cls="h-4 w-4 text-brand-600" />Certificate + placement support</span>
              {c.show_fee && c.fee ? <span class="inline-flex items-center gap-2 rounded-2xl bg-white px-4 py-2.5 text-sm font-semibold text-navy-800 ring-1 ring-slate-200">Fee {inr(c.fee)}</span> : null}
            </div>
            <div class="rise mt-8 flex flex-wrap gap-3" style="--d:.2s"><a href={`/register?course=${c.slug}`} class="btn btn-primary">Apply for this course <Icon n="arrow" /></a><a href={`/enquiry?course=${c.slug}`} class="btn btn-ghost">Ask a question</a></div>
          </div>
          {media(c.image_key) ? <img src={media(c.image_key)!} alt={c.name} class="rise aspect-[4/3] w-full rounded-[2rem] object-cover shadow-2xl ring-8 ring-white" style="--d:.15s" fetchpriority="high" /> : null}
        </div>
      </section>

      <div class="sticky top-[74px] z-30 border-b border-slate-100 bg-white/90 backdrop-blur">
        <nav class="wrap flex gap-7 overflow-x-auto py-3.5 text-[15px] font-medium text-slate-500" aria-label="Course sections">
          {tabs.map(([id, t]) => <a href={`#${id}`} data-spy class="nav-link shrink-0 hover:text-navy-900 [&.on]:text-navy-900">{t}</a>)}
        </nav>
      </div>

      <div class="wrap grid gap-12 py-16 lg:grid-cols-[1fr_360px]">
        <div class="min-w-0 space-y-20">
          <section id="overview" class="scroll-mt-36">
            <h2 class="reveal text-3xl">Overview</h2>
            <div class="reveal prose-site mt-5 text-[17px]">{paragraphs(c.description).map((p) => <p>{p}</p>)}</div>
            {hl.length ? <div class="mt-10 grid gap-4 sm:grid-cols-2" data-stagger>{hl.map(([t, x], i) => (
              <div class="flex gap-4 rounded-2xl bg-slate-50 p-5 ring-1 ring-slate-100"><span class="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white text-brand-600 shadow-sm"><Icon n={HIGHLIGHT_ICONS[i % HIGHLIGHT_ICONS.length]} /></span><div><h3 class="text-base">{t}</h3><p class="mt-1 text-sm leading-relaxed text-slate-600">{x}</p></div></div>
            ))}</div> : null}
          </section>

          {mods.length ? (
            <section id="curriculum" class="scroll-mt-36">
              <h2 class="reveal text-3xl">Curriculum</h2>
              <p class="reveal mt-3 text-slate-600">{mods.length} modules covering theory and hands-on practice.</p>
              <ol class="mt-8 space-y-3" data-stagger>
                {mods.map(([t, x], i) => (
                  <li><details class="card overflow-hidden" open={i < 2}>
                    <summary class="flex items-center gap-4 p-5"><span class="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-navy-50 text-sm font-bold text-navy-700">{String(i + 1).padStart(2, '0')}</span><span class="flex-1 font-semibold text-navy-900">{t}</span>{x ? <span class="chev grid h-8 w-8 place-items-center rounded-full bg-brand-50 text-brand-700"><Icon n="plus" cls="h-4 w-4" /></span> : null}</summary>
                    {x ? <ul class="grid gap-2 px-5 pb-5 pl-[4.75rem] text-[15px] text-slate-600 sm:grid-cols-2">{x.split(';').map((p) => p.trim()).filter(Boolean).map((p) => <li class="flex gap-2"><Icon n="check" cls="mt-1 h-4 w-4 shrink-0 text-brand-500" />{p}</li>)}</ul> : null}
                  </details></li>
                ))}
              </ol>
            </section>
          ) : null}

          <section id="eligibility" class="scroll-mt-36">
            <h2 class="reveal text-3xl">Eligibility</h2>
            <div class="reveal mt-6 grid gap-4 sm:grid-cols-2">
              <div class="rounded-2xl bg-brand-50 p-6 ring-1 ring-brand-100"><Icon n="book" cls="h-6 w-6 text-brand-600" /><h3 class="mt-3 text-base">Who can apply</h3><p class="mt-1.5 text-[15px] leading-relaxed text-slate-700">{c.eligibility || 'Contact us for eligibility details.'}</p></div>
              <div class="rounded-2xl bg-navy-50 p-6 ring-1 ring-navy-100"><Icon n="users" cls="h-6 w-6 text-navy-600" /><h3 class="mt-3 text-base">Age</h3><p class="mt-1.5 text-[15px] text-slate-700">{c.age_limit || 'Contact us'}</p><h3 class="mt-4 text-base">Duration</h3><p class="mt-1.5 text-[15px] text-slate-700">{c.duration_label || `${c.duration_days} days`}</p></div>
            </div>
          </section>

          {careers.length ? (
            <section id="careers" class="scroll-mt-36">
              <h2 class="reveal text-3xl">Career opportunities</h2>
              <ul class="mt-6 grid gap-3 sm:grid-cols-2" data-stagger>{careers.map((x) => <li class="flex items-center gap-3 rounded-2xl bg-white p-4 ring-1 ring-slate-200"><span class="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-500 text-white"><Icon n="check" cls="h-4 w-4" /></span><span class="font-medium text-navy-900">{x}</span></li>)}</ul>
            </section>
          ) : null}

          {videos.length ? (
            <section><h2 class="reveal text-3xl">Videos</h2><div class="mt-6 grid gap-5 sm:grid-cols-2" data-stagger>{videos.map((v) => <VideoCard v={v} />)}</div></section>
          ) : null}
        </div>

        <aside class="lg:sticky lg:top-40 lg:self-start">
          <div class="card reveal overflow-hidden">
            <div class="navy-bg p-6 text-white"><h3 class="text-xl text-white">Interested in this course?</h3><p class="mt-1 text-sm text-slate-300">Leave your number — our admissions team will call you.</p></div>
            <form method="post" action="/enquiry" data-site-form class="space-y-3 p-6">
              <input type="hidden" name="course" value={c.slug} /><Honeypot />
              <input name="name" required placeholder="Your name" class="inp" autocomplete="name" />
              <input name="phone" required inputmode="tel" placeholder="Mobile number" class="inp" autocomplete="tel" />
              <button type="submit" class="btn btn-primary w-full">Request a call back</button>
              <p class="text-center text-xs text-slate-400">Or call {s.phone}</p>
            </form>
          </div>
          {others.length ? <div class="mt-6"><h3 class="mb-3 text-sm font-semibold uppercase tracking-wider text-slate-400">Other courses</h3><div class="space-y-3">{others.map((o) => (
            <a href={`/courses/${o.slug}`} class="card lift flex items-center gap-3 p-3">{media(o.image_key) ? <img src={media(o.image_key)!} alt="" class="h-14 w-16 rounded-xl object-cover" loading="lazy" /> : null}<span class="text-sm font-semibold text-navy-900">{o.name}<span class="block text-xs font-normal text-slate-500">{o.duration_label}</span></span></a>
          ))}</div></div> : null}
        </aside>
      </div>
      <CTA s={s} />
    </>
  );
}

/* ---------- about ---------- */
export function AboutPage({ s, testimonials, partners, gallery }: { s: Settings; testimonials: any[]; partners: any[]; gallery: any[] }) {
  const why = pairs(s.why_points);
  return (
    <>
      <PageHero crumbs={[['/about', 'About']]} eyebrow="About us" title={s.about_title || 'About DearCare Academy'} />
      <section class="wrap grid items-center gap-14 py-20 lg:grid-cols-2">
        <div class="reveal reveal-l prose-site text-[17px]">{paragraphs(s.about_text).map((p) => <p>{p}</p>)}</div>
        {media(s.about_image) ? <img src={media(s.about_image)!} alt="" class="reveal reveal-r aspect-[4/3] w-full rounded-[2rem] object-cover shadow-2xl" loading="lazy" /> : null}
      </section>
      {why.length ? <section class="bg-slate-50/70 py-20"><div class="wrap grid gap-5 sm:grid-cols-2 lg:grid-cols-4" data-stagger>{why.map(([t, x], i) => (
        <div class="card p-7"><span class="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-navy-700 to-brand-500 text-white"><Icon n={HIGHLIGHT_ICONS[i % HIGHLIGHT_ICONS.length]} /></span><h3 class="mt-5 text-lg">{t}</h3><p class="mt-2 text-[15px] text-slate-600">{x}</p></div>
      ))}</div></section> : null}
      {gallery.length ? <section class="wrap py-20"><SectionHead eyebrow="Gallery" title="Life at the academy" /><Gallery items={gallery.slice(0, 8)} /><div class="mt-8 text-center"><a href="/videos#gallery" class="btn btn-ghost">See all photos <Icon n="arrow" /></a></div></section> : null}
      <Partners items={partners} />
      <Testimonials items={testimonials} />
      <CTA s={s} />
    </>
  );
}

function Gallery({ items }: { items: any[] }) {
  return (
    <div class="mt-12 columns-2 gap-4 md:columns-3 lg:columns-4 [&>*]:mb-4" data-stagger>
      {items.map((g) => (
        <button type="button" data-photo={media(g.image_key)} class="img-zoom group relative block w-full overflow-hidden rounded-2xl" aria-label={g.title || 'Open photo'}>
          <img src={media(g.image_key)!} alt={g.title ?? ''} loading="lazy" class="w-full" />
          {g.title ? <span class="absolute inset-x-0 bottom-0 bg-gradient-to-t from-navy-950/80 to-transparent p-3 pt-10 text-left text-sm font-medium text-white opacity-0 transition group-hover:opacity-100">{g.title}</span> : null}
        </button>
      ))}
    </div>
  );
}

export function VideosPage({ s, videos, gallery }: { s: Settings; videos: any[]; gallery: any[] }) {
  return (
    <>
      <PageHero crumbs={[['/videos', 'Videos & gallery']]} eyebrow="Videos & gallery" title="Inside DearCare Academy" text="Training sessions, clinical practice and student life." />
      <section class="wrap py-20">
        {videos.length ? <div class="grid gap-6 md:grid-cols-2 lg:grid-cols-3" data-stagger>{videos.map((v) => <VideoCard v={v} />)}</div> : <p class="text-center text-slate-500">Videos coming soon.</p>}
      </section>
      {gallery.length ? <section id="gallery" class="scroll-mt-24 bg-slate-50/70 py-20"><div class="wrap"><SectionHead eyebrow="Gallery" title="Photos" /><Gallery items={gallery} /></div></section> : null}
      <CTA s={s} />
    </>
  );
}

/* ---------- news ---------- */
export function PostCard({ p }: { p: any }) {
  return (
    <a href={`/news/${p.slug}`} class="card lift img-zoom group flex flex-col overflow-hidden">
      <div class="aspect-[16/9] overflow-hidden bg-navy-50">{media(p.cover_key) ? <img src={media(p.cover_key)!} alt="" loading="lazy" class="h-full w-full object-cover" /> : <div class="navy-bg grid h-full place-items-center"><Icon n="file" cls="h-10 w-10 text-white/40" /></div>}</div>
      <div class="flex flex-1 flex-col p-6"><time class="text-xs font-semibold uppercase tracking-wider text-brand-700">{fmtDate(p.published_on || p.created_at)}</time><h3 class="mt-2 text-lg leading-snug group-hover:text-navy-700">{p.title}</h3><p class="mt-2 line-clamp-3 text-sm text-slate-600">{p.excerpt}</p></div>
    </a>
  );
}

export function NewsPage({ s, posts }: { s: Settings; posts: any[] }) {
  return (
    <>
      <PageHero crumbs={[['/news', 'News']]} eyebrow="News & updates" title="What's happening at the academy" text="New batches, events, achievements and announcements." />
      <section class="wrap py-20">{posts.length ? <div class="grid gap-6 md:grid-cols-2 lg:grid-cols-3" data-stagger>{posts.map((p) => <PostCard p={p} />)}</div> : <p class="text-center text-slate-500">No news yet — check back soon.</p>}</section>
      <CTA s={s} />
    </>
  );
}

export function PostPage({ s, p, more }: { s: Settings; p: any; more: any[] }) {
  const blocks = paragraphs(p.body);
  return (
    <>
      <PageHero crumbs={[['/news', 'News'], [`/news/${p.slug}`, p.title]]} title={p.title} text={p.excerpt}>
        <span class="chip !bg-white ring-1 ring-slate-200"><Icon n="cal" cls="h-3.5 w-3.5" />{fmtDate(p.published_on || p.created_at)}</span>
      </PageHero>
      <article class="wrap max-w-3xl py-16">
        {media(p.cover_key) ? <img src={media(p.cover_key)!} alt="" class="reveal mb-10 aspect-[16/9] w-full rounded-3xl object-cover shadow-xl" /> : null}
        <div class="prose-site reveal text-[17px]">
          {blocks.map((b) => {
            if (b.startsWith('## ')) return <h2>{b.slice(3)}</h2>;
            const ls = b.split('\n');
            if (ls.every((l) => l.trim().startsWith('- '))) return <ul>{ls.map((l) => <li>{l.trim().slice(2)}</li>)}</ul>;
            return <p class="whitespace-pre-line">{b}</p>;
          })}
        </div>
      </article>
      {more.length ? <section class="bg-slate-50/70 py-16"><div class="wrap"><h2 class="text-2xl">More news</h2><div class="mt-8 grid gap-6 md:grid-cols-3">{more.map((m) => <PostCard p={m} />)}</div></div></section> : null}
      <CTA s={s} />
    </>
  );
}

/* ---------- contact & forms ---------- */
function ContactSide({ s }: { s: Settings }) {
  return (
    <div class="space-y-4">
      {s.phone ? <a href={`tel:${s.phone.replace(/[^\d+]/g, '')}`} class="card lift flex items-center gap-4 p-5"><span class="grid h-12 w-12 place-items-center rounded-2xl bg-brand-50 text-brand-700"><Icon n="phone" /></span><span><span class="block text-sm text-slate-500">Call admissions</span><span class="font-semibold text-navy-900">{s.phone}</span></span></a> : null}
      {s.whatsapp ? <a href={`https://wa.me/${s.whatsapp.replace(/\D/g, '')}`} target="_blank" rel="noopener" class="card lift flex items-center gap-4 p-5"><span class="grid h-12 w-12 place-items-center rounded-2xl bg-[#25d366]/10 text-[#128c4a]"><Icon n="wa" /></span><span><span class="block text-sm text-slate-500">WhatsApp</span><span class="font-semibold text-navy-900">Chat with us</span></span></a> : null}
      {s.email ? <a href={`mailto:${s.email}`} class="card lift flex items-center gap-4 p-5"><span class="grid h-12 w-12 place-items-center rounded-2xl bg-navy-50 text-navy-700"><Icon n="mail" /></span><span class="min-w-0"><span class="block text-sm text-slate-500">Email</span><span class="block truncate font-semibold text-navy-900">{s.email}</span></span></a> : null}
      {s.hours ? <div class="flex items-center gap-3 px-2 text-sm text-slate-500"><Icon n="clock" cls="h-4 w-4" />{s.hours}</div> : null}
    </div>
  );
}

export function ContactPage({ s, courses, done, error }: { s: Settings; courses: Course[]; done?: boolean; error?: string }) {
  return (
    <>
      <PageHero crumbs={[['/contact', 'Contact']]} eyebrow="Contact" title="We'd love to hear from you" text="Questions about courses, admissions or hiring our graduates — reach us any way you like." />
      <section class="wrap grid gap-10 py-20 lg:grid-cols-[1fr_1.3fr]">
        <div class="reveal reveal-l space-y-8">
          <ContactSide s={s} />
          <div class="grid gap-4 sm:grid-cols-2">{[s.address_head, s.address_study].filter(Boolean).map((a) => { const l = lines(a); return <div class="rounded-2xl bg-slate-50 p-5 ring-1 ring-slate-100"><Icon n="pin" cls="h-5 w-5 text-brand-600" /><h3 class="mt-3 text-base">{l[0]}</h3><p class="mt-1 text-sm leading-relaxed text-slate-600">{l.slice(1).map((x, i) => <>{i ? <br /> : null}{x}</>)}</p></div>; })}</div>
        </div>
        <div class="reveal reveal-r"><EnquiryForm courses={courses} done={done} error={error} /></div>
      </section>
      {s.map_embed ? <section class="wrap pb-20"><iframe src={s.map_embed} title="Map" class="reveal h-[380px] w-full rounded-3xl border-0 ring-1 ring-slate-200" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe></section> : null}
    </>
  );
}

export function EnquiryForm({ courses, selected, done, error, values = {} }: { courses: Course[]; selected?: string; done?: boolean; error?: string; values?: Record<string, string> }) {
  if (done) return <div class="card p-8"><Notice kind="ok" title="Thank you — we have your enquiry.">Our admissions team will call you shortly. For anything urgent, call or WhatsApp us.</Notice><a href="/courses" class="btn btn-ghost mt-6">Browse courses</a></div>;
  return (
    <form method="post" action="/enquiry" data-site-form class="card space-y-4 p-6 sm:p-8">
      <div><h2 class="text-2xl">Course enquiry</h2><p class="mt-1 text-sm text-slate-500">Fill in your details and we will get back to you shortly.</p></div>
      {error ? <Notice kind="err" title="Please check the form">{error}</Notice> : null}
      <Honeypot />
      <div class="grid gap-4 sm:grid-cols-2">
        <label class="sm:col-span-2"><span class="lbl">Your name *</span><input name="name" required value={values.name ?? ''} class="inp" autocomplete="name" /></label>
        <label><span class="lbl">Mobile number *</span><input name="phone" required inputmode="tel" value={values.phone ?? ''} class="inp" autocomplete="tel" placeholder="10-digit mobile" /></label>
        <label><span class="lbl">Email</span><input name="email" type="email" value={values.email ?? ''} class="inp" autocomplete="email" /></label>
        <label><span class="lbl">Age</span><input name="age" type="number" min="14" max="80" value={values.age ?? ''} class="inp" /></label>
        <label><span class="lbl">Gender</span><select name="gender" class="inp"><option value="">Select</option>{['Female', 'Male', 'Other'].map((g) => <option selected={values.gender === g}>{g}</option>)}</select></label>
        <label class="sm:col-span-2"><span class="lbl">Course *</span><select name="course" required class="inp"><option value="">Select a course</option>{courses.map((c) => <option value={c.slug} selected={(values.course ?? selected) === c.slug}>{c.name}</option>)}<option value="other" selected={values.course === 'other'}>Not sure yet / other</option></select></label>
        <label class="sm:col-span-2"><span class="lbl">Your question</span><textarea name="message" rows={4} class="inp">{values.message ?? ''}</textarea></label>
      </div>
      <button type="submit" class="btn btn-primary w-full sm:w-auto">Send enquiry <Icon n="arrow" /></button>
      <p class="text-xs text-slate-400">We use your details only to contact you about admissions.</p>
    </form>
  );
}

export function EnquiryPage({ s, courses, selected, done, error, values }: { s: Settings; courses: Course[]; selected?: string; done?: boolean; error?: string; values?: Record<string, string> }) {
  return (
    <>
      <PageHero crumbs={[['/enquiry', 'Enquiry']]} eyebrow="Admissions" title="Start your healthcare career" text="Tell us a little about yourself and the course you are interested in." />
      <section class="wrap grid gap-10 py-16 lg:grid-cols-[1.4fr_1fr]">
        <div class="reveal"><EnquiryForm courses={courses} selected={selected} done={done} error={error} values={values} /></div>
        <div class="reveal reveal-r"><ContactSide s={s} /><div class="mt-6 rounded-2xl bg-brand-50 p-6 ring-1 ring-brand-100"><h3 class="text-base">Ready to join?</h3><p class="mt-1 text-sm text-slate-600">Skip the enquiry and fill the full registration form.</p><a href="/register" class="btn btn-primary mt-4">Register online</a></div></div>
      </section>
    </>
  );
}

export function CorporatePage({ s, done, error, values = {} }: { s: Settings; done?: boolean; error?: string; values?: Record<string, string> }) {
  return (
    <>
      <PageHero crumbs={[['/corporate', 'Hire our graduates']]} eyebrow="For hospitals & care homes" title="Hire trained healthcare staff" text="Partner with DearCare for nursing assistants, caregivers and home-care staff trained to your standards." />
      <section class="wrap grid gap-10 py-16 lg:grid-cols-[1.4fr_1fr]">
        <div class="reveal">
          {done ? <div class="card p-8"><Notice kind="ok" title="Thank you — request received.">Our team will contact you shortly to discuss your staffing needs.</Notice></div> : (
            <form method="post" action="/corporate" data-site-form class="card space-y-4 p-6 sm:p-8">
              <h2 class="text-2xl">Staffing enquiry</h2>
              {error ? <Notice kind="err" title="Please check the form">{error}</Notice> : null}
              <Honeypot />
              <div class="grid gap-4 sm:grid-cols-2">
                <label><span class="lbl">Organisation type *</span><select name="org_type" required class="inp"><option value="">Select</option>{['Hospital', 'Old age home', 'Clinic', 'Palliative care', 'Care home', 'Rehabilitation centre', 'Other'].map((o) => <option selected={values.org_type === o}>{o}</option>)}</select></label>
                <label><span class="lbl">Organisation name *</span><input name="org_name" required value={values.org_name ?? ''} class="inp" /></label>
                <label><span class="lbl">Contact person *</span><input name="name" required value={values.name ?? ''} class="inp" /></label>
                <label><span class="lbl">Designation *</span><input name="designation" required value={values.designation ?? ''} class="inp" /></label>
                <label><span class="lbl">Phone *</span><input name="phone" required inputmode="tel" value={values.phone ?? ''} class="inp" /></label>
                <label><span class="lbl">Email *</span><input name="email" type="email" required value={values.email ?? ''} class="inp" /></label>
                <label><span class="lbl">Staff needed *</span><input name="staff_count" type="number" min="1" required value={values.staff_count ?? ''} class="inp" /></label>
                <label><span class="lbl">Location</span><input name="location" value={values.location ?? ''} class="inp" /></label>
                <label class="sm:col-span-2"><span class="lbl">Requirements</span><textarea name="message" rows={4} class="inp" placeholder="Roles, shifts, start date…">{values.message ?? ''}</textarea></label>
              </div>
              <button type="submit" class="btn btn-primary">Send request <Icon n="arrow" /></button>
            </form>
          )}
        </div>
        <div class="reveal reveal-r space-y-4">
          {[['steth', 'Trained & assessed', 'Every candidate completes supervised clinical practice.'], ['shield', 'Verified certificates', 'Check any certificate online in seconds.'], ['users', 'Flexible numbers', 'From one caregiver to a full team.']].map(([i, t, x]) => (
            <div class="flex gap-4 rounded-2xl bg-slate-50 p-5 ring-1 ring-slate-100"><span class="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-white text-brand-600 shadow-sm"><Icon n={i} /></span><div><h3 class="text-base">{t}</h3><p class="mt-1 text-sm text-slate-600">{x}</p></div></div>
          ))}
          <ContactSide s={s} />
        </div>
      </section>
    </>
  );
}

const sel = (name: string, opts: string[], v: Record<string, string>, req = false) => <select name={name} required={req} class="inp"><option value="">Select</option>{opts.map((o) => <option selected={v[name] === o}>{o}</option>)}</select>;
const inp = (name: string, label: string, v: Record<string, string>, o: { req?: boolean; type?: string; span?: boolean; ph?: string; mode?: string } = {}) => (
  <label class={o.span ? 'sm:col-span-2' : ''}><span class="lbl">{label}{o.req ? ' *' : ''}</span><input name={name} type={o.type ?? 'text'} required={o.req} value={v[name] ?? ''} placeholder={o.ph} inputmode={o.mode as any} class="inp" /></label>
);
const Fieldset = ({ n, title, children }: { n: number; title: string; children: Child }) => (
  <fieldset class="card reveal p-6 sm:p-8"><legend class="contents"><span class="mb-6 flex items-center gap-3"><span class="grid h-9 w-9 place-items-center rounded-full bg-gradient-to-br from-navy-700 to-brand-500 text-sm font-bold text-white">{n}</span><span class="text-lg font-bold text-navy-900">{title}</span></span></legend><div class="grid gap-4 sm:grid-cols-2">{children}</div></fieldset>
);

export function RegisterPage({ s, courses, selected, done, error, values = {} }: { s: Settings; courses: Course[]; selected?: string; done?: { code: string }; error?: string; values?: Record<string, string> }) {
  void s;
  if (done) return (
    <>
      <PageHero crumbs={[['/register', 'Registration']]} title="Registration received" />
      <section class="wrap max-w-2xl py-16"><Notice kind="ok" title={`Thank you! Your registration number is ${done.code}.`}>Our admissions team will review your application and call you to confirm the next batch. Keep this number for reference.</Notice><div class="mt-6 flex gap-3"><a href="/" class="btn btn-ghost">Back to home</a><a href="/courses" class="btn btn-primary">Browse courses</a></div></section>
    </>
  );
  return (
    <>
      <PageHero crumbs={[['/register', 'Registration']]} eyebrow="Online registration" title="Apply to DearCare Academy" text="Fill in your details carefully. Fields marked * are required. It takes about 5 minutes." />
      <section class="wrap max-w-4xl py-14">
        {error ? <div class="mb-6"><Notice kind="err" title="Please check the form">{error}</Notice></div> : null}
        <form method="post" action="/register" enctype="multipart/form-data" data-site-form class="space-y-6">
          <Honeypot />
          <Fieldset n={1} title="Course & personal details">
            <label class="sm:col-span-2"><span class="lbl">Course *</span><select name="course" required class="inp"><option value="">Select a course</option>{courses.map((c) => <option value={c.slug} selected={(values.course ?? selected) === c.slug}>{c.name}</option>)}</select></label>
            {inp('name', 'Full name (as in certificates)', values, { req: true, span: true })}
            {inp('dob', 'Date of birth', values, { req: true, type: 'date' })}
            {inp('age', 'Age', values, { req: true, type: 'number' })}
            <label><span class="lbl">Gender *</span>{sel('gender', ['Female', 'Male', 'Other'], values, true)}</label>
            <label><span class="lbl">Marital status</span>{sel('marital_status', ['Single', 'Married', 'Separated', 'Widowed'], values)}</label>
            <label><span class="lbl">Mother tongue</span>{sel('mother_tongue', ['Malayalam', 'English', 'Hindi', 'Tamil', 'Kannada', 'Telugu', 'Bengali', 'Other'], values)}</label>
            {inp('languages', 'Other languages known', values, { ph: 'e.g. English, Hindi' })}
          </Fieldset>
          <Fieldset n={2} title="Contact & address">
            {inp('phone', 'Mobile number', values, { req: true, mode: 'tel', ph: '10-digit mobile' })}
            {inp('email', 'Email', values, { type: 'email' })}
            <label class="sm:col-span-2"><span class="lbl">Current address *</span><textarea name="address" required rows={2} class="inp">{values.address ?? ''}</textarea></label>
            {inp('pin', 'PIN code', values, { req: true, mode: 'numeric' })}
            {inp('district', 'District / city', values, { req: true })}
            {inp('state', 'State', { state: 'Kerala', ...values }, { req: true })}
            {inp('nationality', 'Nationality', { nationality: 'Indian', ...values })}
            <label class="flex items-center gap-2 text-sm text-slate-600 sm:col-span-2"><input type="checkbox" id="same_addr" class="h-4 w-4 accent-[#68af43]" /> Permanent address is the same</label>
            <label class="sm:col-span-2"><span class="lbl">Permanent address</span><textarea name="perm_address" rows={2} class="inp">{values.perm_address ?? ''}</textarea></label>
            {inp('perm_pin', 'Permanent PIN code', values, { mode: 'numeric' })}
          </Fieldset>
          <Fieldset n={3} title="Education">
            {inp('sslc_school', 'SSLC — school', values, { req: true })}
            <div class="grid grid-cols-2 gap-4">{inp('sslc_year', 'Year', values, { req: true, mode: 'numeric' })}{inp('sslc_score', '% / grade', values, { req: true })}</div>
            {inp('hsc_school', 'Plus Two — school', values)}
            <div class="grid grid-cols-2 gap-4">{inp('hsc_year', 'Year', values, { mode: 'numeric' })}{inp('hsc_score', '% / grade', values)}</div>
            {inp('other_qualification', 'Other qualification (GDA, GNM, degree…)', values, { span: true })}
            {inp('experience', 'Work experience (organisation, role, months)', values, { span: true })}
          </Fieldset>
          <Fieldset n={4} title="Guardian">
            {inp('guardian_name', 'Guardian name', values, { req: true })}
            {inp('guardian_relation', 'Relationship', values, { req: true, ph: 'Father, mother, spouse…' })}
            {inp('guardian_phone', 'Guardian phone', values, { req: true, mode: 'tel' })}
            {inp('health', 'Health conditions we should know about (optional)', values)}
          </Fieldset>
          <Fieldset n={5} title="Documents & preferences">
            <label><span class="lbl">Passport-size photo * <span class="font-normal text-slate-400">(JPG/PNG, max 5 MB)</span></span><input type="file" name="photo" accept="image/jpeg,image/png,image/webp" required class="inp file:mr-3 file:rounded-full file:border-0 file:bg-brand-50 file:px-3 file:py-1 file:text-sm file:font-medium file:text-brand-700" /></label>
            <label><span class="lbl">ID & certificates <span class="font-normal text-slate-400">(PDF/JPG, max 5 MB)</span></span><input type="file" name="documents" accept="application/pdf,image/*" class="inp file:mr-3 file:rounded-full file:border-0 file:bg-brand-50 file:px-3 file:py-1 file:text-sm file:font-medium file:text-brand-700" /></label>
            <p class="-mt-1 text-xs text-slate-500 sm:col-span-2">Documents are stored privately and seen only by the academy office.</p>
            <label><span class="lbl">How did you hear about us? *</span>{sel('heard_from', ['Facebook', 'Instagram', 'WhatsApp', 'Google', 'Newspaper', 'Friend / family', 'Justdial', 'Other'], values, true)}</label>
            <label><span class="lbl">Preferred work after the course</span>{sel('preferred_work', ['Hospital care', 'Home care', 'Elderly / old-age home', 'Delivery & baby care', 'ICU home care', 'Clinic assistant', 'Any'], values)}</label>
          </Fieldset>
          <div class="reveal flex flex-col items-start gap-4 rounded-3xl bg-slate-50 p-6 ring-1 ring-slate-100 sm:flex-row sm:items-center">
            <label class="flex flex-1 items-start gap-2 text-sm text-slate-600"><input type="checkbox" name="consent" value="1" required class="mt-0.5 h-4 w-4 accent-[#68af43]" />I confirm the details are correct and agree to be contacted by DearCare Academy about my application.</label>
            <button type="submit" class="btn btn-primary">Submit application <Icon n="arrow" /></button>
          </div>
        </form>
      </section>
    </>
  );
}

/* ---------- certificate verification ---------- */
export function VerifyPage({ code, cert }: { code?: string; cert?: any | null }) {
  return (
    <>
      <PageHero crumbs={[['/verify', 'Verify a certificate']]} eyebrow="Certificate verification" title="Verify a DearCare Academy certificate" text="Enter the verification code or certificate number printed on the certificate, or scan its QR code." />
      <section class="wrap max-w-3xl py-14">
        <form action="/verify" method="get" class="reveal card flex flex-col gap-3 p-3 sm:flex-row">
          <div class="relative flex-1"><span class="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"><Icon n="search" /></span><input name="code" value={code ?? ''} required placeholder="e.g. 7KQ2M9XA4C or DCA-CERT-2026-00012" class="inp !border-0 !bg-transparent !pl-12 !ring-0 uppercase" autocomplete="off" /></div>
          <button class="btn btn-primary">Verify</button>
        </form>
        {code !== undefined && cert === null ? <div class="mt-8"><Notice kind="err" title="No certificate found">Check the code and try again. If you still cannot find it, contact the academy office.</Notice></div> : null}
        {cert ? (
          <div class={`rise mt-8 overflow-hidden rounded-3xl ring-1 ${cert.status === 'issued' ? 'ring-brand-200' : 'ring-rose-200'}`}>
            <div class={`flex items-center gap-4 p-6 ${cert.status === 'issued' ? 'bg-gradient-to-r from-brand-500 to-brand-600 text-white' : 'bg-rose-600 text-white'}`}>
              <span class="grid h-14 w-14 place-items-center rounded-full bg-white/20"><Icon n={cert.status === 'issued' ? 'verify' : 'ban'} cls="h-8 w-8" /></span>
              <div><p class="text-sm font-medium uppercase tracking-wider opacity-90">{cert.status === 'issued' ? 'Verified' : 'Not valid'}</p><p class="text-2xl font-bold">{cert.status === 'issued' ? 'Genuine certificate' : 'This certificate has been revoked'}</p></div>
            </div>
            <dl class="grid gap-x-8 gap-y-4 bg-white p-6 sm:grid-cols-2">
              {[['Student', cert.student_name], ['Certificate', cert.title], ['Course', cert.course_name], ['Grade', cert.grade], ['Certificate no.', cert.certificate_no], ['Issued on', fmtDate(cert.issued_on)]].filter(([, v]) => v).map(([k, v]) => <div><dt class="text-xs font-semibold uppercase tracking-wider text-slate-400">{k}</dt><dd class="mt-1 text-[16px] font-semibold text-navy-900">{v}</dd></div>)}
              {cert.status === 'revoked' && cert.revoke_reason ? <div class="sm:col-span-2"><dt class="text-xs font-semibold uppercase tracking-wider text-slate-400">Reason</dt><dd class="mt-1 text-rose-700">{cert.revoke_reason}</dd></div> : null}
            </dl>
            <p class="border-t border-slate-100 bg-slate-50 px-6 py-3 text-xs text-slate-500">Issued by DearCare Academy, Kozhikode. Verified {cert.verify_count ? `${cert.verify_count} time(s)` : 'now'}.</p>
          </div>
        ) : null}
      </section>
    </>
  );
}

export function NotFound() {
  return (
    <section class="hero-bg relative overflow-hidden">
      <div class="wrap py-28 text-center">
        <p class="text-shimmer text-8xl font-extrabold">404</p>
        <h1 class="mt-4 text-3xl">Page not found</h1>
        <p class="mt-3 text-slate-600">The page you are looking for has moved or does not exist.</p>
        <div class="mt-8 flex justify-center gap-3"><a href="/" class="btn btn-primary">Go home</a><a href="/courses" class="btn btn-ghost">See courses</a></div>
      </div>
    </section>
  );
}

export function SubscribedNote({ ok }: { ok: boolean }) {
  return ok
    ? <><Notice kind="ok" title="You're subscribed.">We will email you about new batches and academy news. You can ask us to remove you any time.</Notice><a href="/" class="btn btn-ghost mt-6">Back to home</a></>
    : <><Notice kind="err" title="Please try again later.">Too many requests from this connection.</Notice><a href="/" class="btn btn-ghost mt-6">Back to home</a></>;
}
