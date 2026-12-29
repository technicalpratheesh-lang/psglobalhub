// DearCare Academy website — Cloudflare Worker entry point.
// Pages are server-rendered from the shared D1 database; forms write enquiries/registrations straight into the dashboard.
import { Hono, type Context } from 'hono';
import { csrf } from 'hono/csrf';
import { secureHeaders } from 'hono/secure-headers';
import { HTTPException } from 'hono/http-exception';
import type { Child } from 'hono/jsx';
import { raw } from 'hono/html';
import { Db } from './db';
import { academy, COURSE_COLS, DOC_TYPES_ALLOWED, guard, IMAGE_TYPES, loadSettings, media, nextCode, nowUtc, officeAlert, phone10, storePrivate, websiteCourses, type Course, type Settings, type SiteEnv } from './lib';
import { Layout, type Meta } from './views';
import * as P from './pages';

type Vars = { db: Db; s: Settings };
const app = new Hono<{ Bindings: SiteEnv; Variables: Vars }>();

// One address for Google and visitors: once SITE_URL is the real domain, www.<domain> and the old workers.dev
// address answer with a permanent redirect to it (same path and query). Forms posted to the old address still work.
app.use('*', async (c, next) => {
  const want = c.env.SITE_URL ? new URL(c.env.SITE_URL) : null;
  const url = new URL(c.req.url);
  if (want && url.host !== want.host && c.req.method === 'GET' && (url.host === `www.${want.host}` || `www.${url.host}` === want.host || url.host.endsWith('.workers.dev'))) {
    return c.redirect(`${want.origin}${url.pathname}${url.search}`, 301);
  }
  await next();
});
app.use('*', secureHeaders({
  xFrameOptions: 'SAMEORIGIN',
  contentSecurityPolicy: {
    defaultSrc: ["'self'"], imgSrc: ["'self'", 'data:', 'https://i.ytimg.com'], mediaSrc: ["'self'"],
    frameSrc: ['https://www.youtube-nocookie.com', 'https://www.google.com', 'https://maps.google.com'],
    scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], fontSrc: ["'self'"], connectSrc: ["'self'"],
    formAction: ["'self'"], baseUri: ["'self'"], objectSrc: ["'none'"],
  },
}));
app.use('*', csrf());
app.use('*', async (c, next) => {
  const db = new Db(c.env.DB);
  c.set('db', db);
  c.set('s', await loadSettings(db));
  await next();
});

const site = (c: Context) => (c.env.SITE_URL || new URL(c.req.url).origin).replace(/\/$/, '');
const dash = (c: Context) => (c.env.DASHBOARD_URL || '').replace(/\/$/, '');

async function render(c: Context<{ Bindings: SiteEnv; Variables: Vars }>, meta: Meta, body: Child, status = 200, cache = true) {
  const res = await c.html(<>{raw('<!DOCTYPE html>')}<Layout s={c.get('s')} meta={meta} siteUrl={site(c)} dashboardUrl={dash(c)}>{body}</Layout></>, status as any);
  // short edge cache for pages; edits in the dashboard show within a minute
  res.headers.set('Cache-Control', cache && status === 200 ? 'public, max-age=0, s-maxage=60' : 'no-store');
  return res;
}
const published = (db: Db, table: string, limit = 100) => db.all(`SELECT * FROM ${table} WHERE published = 1 ORDER BY sort, id DESC LIMIT ${limit}`);
const postsQ = (db: Db, limit: number) => db.all(`SELECT id, title, slug, excerpt, cover_key, published_on, created_at FROM site_posts WHERE published = 1 ORDER BY COALESCE(published_on, created_at) DESC LIMIT ${limit}`);
const fields = (f: FormData, keys: string[]) => Object.fromEntries(keys.map((k) => [k, String(f.get(k) ?? '').trim().slice(0, 2000)]));

/* ---------------- pages ---------------- */

app.get('/', async (c) => {
  const db = c.get('db');
  const [courses, videos, testimonials, faqs, partners, posts] = await Promise.all([
    websiteCourses(db), published(db, 'site_videos', 6), published(db, 'site_testimonials', 9), published(db, 'site_faqs', 8), published(db, 'site_partners'), postsQ(db, 3),
  ]);
  return render(c, { path: '/' }, <P.HomePage s={c.get('s')} courses={courses} videos={videos} testimonials={testimonials} faqs={faqs} partners={partners} posts={posts} />);
});

app.get('/courses', async (c) => {
  const db = c.get('db');
  const [courses, faqs] = await Promise.all([websiteCourses(db), published(db, 'site_faqs', 8)]);
  return render(c, { path: '/courses', title: 'Courses', description: `Healthcare and nursing courses: ${courses.map((x) => x.name).join(', ')}.` }, <P.CoursesPage s={c.get('s')} courses={courses} faqs={faqs} />);
});

app.get('/courses/:slug', async (c) => {
  const db = c.get('db');
  const course = await db.first<Course>(`SELECT ${COURSE_COLS} FROM courses WHERE slug = ? AND show_on_website = 1`, c.req.param('slug'));
  if (!course) return render(c, { path: c.req.path, title: 'Not found', noindex: true }, <P.NotFound />, 404);
  const [videos, all] = await Promise.all([db.all('SELECT * FROM site_videos WHERE published = 1 AND course_id = ? ORDER BY sort', course.id), websiteCourses(db)]);
  const jsonld = { '@context': 'https://schema.org', '@type': 'Course', name: course.name, description: course.summary || course.tagline, provider: { '@type': 'Organization', name: c.get('s').site_name || 'DearCare Academy', sameAs: site(c) } };
  return render(c, { path: `/courses/${course.slug}`, title: course.name, description: course.summary || course.tagline || undefined, image: media(course.image_key), jsonld },
    <P.CoursePage s={c.get('s')} c={course} videos={videos} others={all.filter((x) => x.id !== course.id).slice(0, 3)} />);
});

app.get('/about', async (c) => {
  const db = c.get('db');
  const [testimonials, partners, gallery] = await Promise.all([published(db, 'site_testimonials', 6), published(db, 'site_partners'), published(db, 'site_gallery', 8)]);
  return render(c, { path: '/about', title: 'About us' }, <P.AboutPage s={c.get('s')} testimonials={testimonials} partners={partners} gallery={gallery} />);
});

app.get('/videos', async (c) => {
  const db = c.get('db');
  const [videos, gallery] = await Promise.all([published(db, 'site_videos'), published(db, 'site_gallery', 200)]);
  return render(c, { path: '/videos', title: 'Videos & gallery' }, <P.VideosPage s={c.get('s')} videos={videos} gallery={gallery} />);
});
app.get('/gallery', (c) => c.redirect('/videos#gallery', 301));

app.get('/news', async (c) => render(c, { path: '/news', title: 'News & updates' }, <P.NewsPage s={c.get('s')} posts={await postsQ(c.get('db'), 60)} />));
app.get('/news/:slug', async (c) => {
  const db = c.get('db');
  const p = await db.first<any>('SELECT * FROM site_posts WHERE slug = ? AND published = 1', c.req.param('slug'));
  if (!p) return render(c, { path: c.req.path, title: 'Not found', noindex: true }, <P.NotFound />, 404);
  const more = (await postsQ(db, 4)).filter((x: any) => x.id !== p.id).slice(0, 3);
  return render(c, { path: `/news/${p.slug}`, title: p.title, description: p.excerpt, image: media(p.cover_key) }, <P.PostPage s={c.get('s')} p={p} more={more} />);
});

app.get('/contact', async (c) => render(c, { path: '/contact', title: 'Contact us' }, <P.ContactPage s={c.get('s')} courses={await websiteCourses(c.get('db'))} done={c.req.query('sent') === '1'} />));

/* ---------------- course enquiry ---------------- */

app.get('/enquiry', async (c) => render(c, { path: '/enquiry', title: 'Course enquiry' },
  <P.EnquiryPage s={c.get('s')} courses={await websiteCourses(c.get('db'))} selected={c.req.query('course')} done={c.req.query('sent') === '1'} />, 200, false));

app.post('/enquiry', async (c) => {
  const db = c.get('db');
  const f = await c.req.formData();
  const v = fields(f, ['name', 'phone', 'email', 'age', 'gender', 'course', 'message']);
  const courses = await websiteCourses(db);
  const fail = (error: string) => render(c, { path: '/enquiry', title: 'Course enquiry', noindex: true }, <P.EnquiryPage s={c.get('s')} courses={courses} error={error} values={v} />, 422, false);
  const g = await guard(db, c.req.raw, 'enquiry', f);
  if (g === 'spam') return c.redirect('/enquiry?sent=1', 303);
  if (g) return fail(g);
  const phone = phone10(v.phone);
  if (!v.name || !phone) return fail('Please enter your name and a 10-digit mobile number.');
  const course = courses.find((x) => x.slug === v.course) ?? null;
  const a = await academy(db);
  // the same person enquiring again within a week updates their open enquiry instead of creating duplicates
  const since = new Date(Date.now() - 7 * 86400_000).toISOString().slice(0, 19).replace('T', ' ');
  const notes = [v.message, v.age ? `Age: ${v.age}` : '', v.gender ? `Gender: ${v.gender}` : '', course ? '' : v.course === 'other' ? 'Course: not decided' : ''].filter(Boolean).join('\n');
  const existing = await db.first<any>(`SELECT id, notes FROM enquiries WHERE phone = ? AND entity_id = ? AND source = 'website' AND created_at > ? AND status IN ('new','contacted','follow_up') ORDER BY id DESC`, phone, a.entity_id, since);
  if (existing) {
    await db.run('UPDATE enquiries SET course_id = COALESCE(?, course_id), email = COALESCE(NULLIF(?, \'\'), email), notes = ?, updated_at = ? WHERE id = ?', course?.id ?? null, v.email, [existing.notes, `— ${nowUtc().slice(0, 16)} (website) —`, notes].filter(Boolean).join('\n'), nowUtc(), existing.id);
  } else {
    const code = await nextCode(db, a.entity_id, 'EQ');
    const id = await db.insert('enquiries', {
      entity_id: a.entity_id, branch_id: a.branch_id, enquiry_code: code, name: v.name.slice(0, 120), phone, email: v.email || null,
      interest: 'academy_course', course_id: course?.id ?? null, source: 'website', status: 'new', notes: notes || null,
      created_at: nowUtc(), updated_at: nowUtc(),
    });
    await officeAlert(db, a.entity_id, a.branch_id, `Website enquiry: ${v.name}`, `${phone}${course ? ' · ' + course.name : ''}`, `/m/enquiries/${id}`);
  }
  const back = c.req.header('referer') ?? '';
  return c.redirect(back.includes('/contact') ? '/contact?sent=1' : '/enquiry?sent=1', 303);
});

/* ---------------- corporate / staffing enquiry (goes to DearCare Services) ---------------- */

app.get('/corporate', (c) => render(c, { path: '/corporate', title: 'Hire our graduates' }, <P.CorporatePage s={c.get('s')} done={c.req.query('sent') === '1'} />, 200, false));
app.get('/corporate-enquiry', (c) => c.redirect('/corporate', 301));

app.post('/corporate', async (c) => {
  const db = c.get('db');
  const f = await c.req.formData();
  const v = fields(f, ['org_type', 'org_name', 'name', 'designation', 'phone', 'email', 'staff_count', 'location', 'message']);
  const fail = (error: string) => render(c, { path: '/corporate', title: 'Hire our graduates', noindex: true }, <P.CorporatePage s={c.get('s')} error={error} values={v} />, 422, false);
  const g = await guard(db, c.req.raw, 'corporate', f);
  if (g === 'spam') return c.redirect('/corporate?sent=1', 303);
  if (g) return fail(g);
  const phone = phone10(v.phone);
  if (!v.org_name || !v.name || !phone) return fail('Please fill in the organisation, contact person and a 10-digit phone number.');
  // staffing requests belong to DearCare Services (care staff provider); fall back to the academy
  const svc = await db.first<any>(`SELECT e.id, (SELECT id FROM branches b WHERE b.entity_id = e.id ORDER BY id LIMIT 1) AS branch_id FROM entities e WHERE e.code = 'DCS' OR e.kind = 'services' ORDER BY e.id LIMIT 1`);
  const a = svc ? { entity_id: svc.id as number, branch_id: svc.branch_id as number | null } : await academy(db);
  const code = await nextCode(db, a.entity_id, 'EQ');
  const notes = [`Organisation: ${v.org_name} (${v.org_type})`, `Contact: ${v.name}, ${v.designation}`, `Staff needed: ${v.staff_count}`, v.message].filter(Boolean).join('\n');
  const id = await db.insert('enquiries', {
    entity_id: a.entity_id, branch_id: a.branch_id, enquiry_code: code, name: `${v.org_name} — ${v.name}`.slice(0, 160), phone, email: v.email || null,
    location: v.location || null, interest: 'care_service', service_type: 'nursing_assistance', source: 'website', campaign: 'corporate', status: 'new', notes,
    created_at: nowUtc(), updated_at: nowUtc(),
  });
  await officeAlert(db, a.entity_id, a.branch_id, `Staffing request: ${v.org_name}`, `${v.staff_count} staff · ${phone}`, `/m/enquiries/${id}`);
  return c.redirect('/corporate?sent=1', 303);
});

/* ---------------- online registration → student record ---------------- */

app.get('/register', async (c) => {
  const code = c.req.query('ref');
  return render(c, { path: '/register', title: 'Online registration' },
    <P.RegisterPage s={c.get('s')} courses={await websiteCourses(c.get('db'))} selected={c.req.query('course')} done={code ? { code } : undefined} />, 200, false);
});

const REG_FIELDS = ['course', 'name', 'dob', 'age', 'gender', 'marital_status', 'mother_tongue', 'languages', 'phone', 'email', 'address', 'pin', 'district', 'state', 'nationality', 'perm_address', 'perm_pin',
  'sslc_school', 'sslc_year', 'sslc_score', 'hsc_school', 'hsc_year', 'hsc_score', 'other_qualification', 'experience', 'guardian_name', 'guardian_relation', 'guardian_phone', 'health', 'heard_from', 'preferred_work'];

app.post('/register', async (c) => {
  const db = c.get('db');
  const f = await c.req.formData();
  const v = fields(f, REG_FIELDS);
  const courses = await websiteCourses(db);
  const fail = (error: string) => render(c, { path: '/register', title: 'Online registration', noindex: true }, <P.RegisterPage s={c.get('s')} courses={courses} error={error} values={v} />, 422, false);
  const g = await guard(db, c.req.raw, 'register', f, 4);
  if (g === 'spam') return c.redirect('/register?ref=received', 303);
  if (g) return fail(g);
  const phone = phone10(v.phone);
  const course = courses.find((x) => x.slug === v.course);
  const missing = ['name', 'dob', 'gender', 'address', 'pin', 'district', 'sslc_school', 'guardian_name', 'guardian_phone'].filter((k) => !v[k]);
  if (!course) return fail('Please choose a course.');
  if (!phone) return fail('Please enter a valid 10-digit mobile number.');
  if (missing.length) return fail('Please fill in all required fields.');
  if (!f.get('consent')) return fail('Please tick the confirmation box.');

  const a = await academy(db);
  const dup = await db.first<any>(`SELECT student_code FROM students WHERE phone = ? AND course_id = ? AND source = 'website' AND created_at > ?`, phone, course.id, new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 19).replace('T', ' '));
  if (dup) return c.redirect(`/register?ref=${encodeURIComponent(dup.student_code)}`, 303);

  let photoKey: string | null = null, docKey: string | null = null;
  try {
    photoKey = await storePrivate(c.env.FILES, 'student-photos', f.get('photo'), IMAGE_TYPES);
    docKey = await storePrivate(c.env.FILES, 'student-docs/online', f.get('documents'), DOC_TYPES_ALLOWED);
  } catch (e: any) {
    return fail(e.message);
  }
  if (!photoKey) return fail('Please upload a passport-size photo.');

  const code = await nextCode(db, a.entity_id, 'SD');
  const education = [v.hsc_school ? 'Plus Two' : 'SSLC', v.other_qualification].filter(Boolean).join(', ');
  const { course: _c, ...profile } = v;
  const id = await db.insert('students', {
    entity_id: a.entity_id, branch_id: a.branch_id, student_code: code, name: v.name.slice(0, 120), phone, email: v.email || null,
    gender: v.gender.toLowerCase() || null, dob: /^\d{4}-\d{2}-\d{2}$/.test(v.dob) ? v.dob : null, education, address: v.address, district: v.district,
    guardian_name: v.guardian_name, guardian_phone: phone10(v.guardian_phone) || v.guardian_phone, photo_key: photoKey,
    eligibility: 'pending', status: 'registered', course_id: course.id, source: 'website', profile_json: JSON.stringify({ ...profile, course: course.name }),
    notes: `Online registration for ${course.name}`, created_at: nowUtc(), updated_at: nowUtc(),
  });
  const docs = [['photo', photoKey], ['other', docKey]].filter(([, k]) => k).map(([t, k]) =>
    db.stmt('INSERT INTO student_documents (student_id, doc_type, file_key, status, remarks, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)', id, t, k, 'pending', 'Uploaded with online registration', nowUtc(), nowUtc()));
  if (docs.length) await db.batch(docs);
  await officeAlert(db, a.entity_id, a.branch_id, `Online registration: ${v.name}`, `${course.name} · ${phone}`, `/m/students/${id}`);
  return c.redirect(`/register?ref=${encodeURIComponent(code)}`, 303);
});

/* ---------------- newsletter ---------------- */

app.post('/subscribe', async (c) => {
  const db = c.get('db');
  const f = await c.req.formData();
  const email = String(f.get('email') ?? '').trim().toLowerCase();
  const g = await guard(db, c.req.raw, 'subscribe', f, 5);
  if (!g && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length < 200) {
    await db.run('INSERT OR IGNORE INTO site_subscribers (email, created_at, updated_at) VALUES (?, ?, ?)', email, nowUtc(), nowUtc());
  }
  return render(c, { path: '/subscribe', title: 'Subscribed', noindex: true },
    <section class="wrap max-w-xl py-24"><P.SubscribedNote ok={!g || g === 'spam'} /></section>, 200, false);
});

/* ---------------- certificate verification ---------------- */

app.get('/verify', (c) => {
  const code = (c.req.query('code') ?? '').toUpperCase().replace(/[^A-Z0-9-]/g, '');
  if (code) return c.redirect(`/verify/${code}`);
  return render(c, { path: '/verify', title: 'Verify a certificate' }, <P.VerifyPage />);
});

app.get('/verify/:code', async (c) => {
  const db = c.get('db');
  const code = c.req.param('code').toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 40);
  const cert = await db.first<any>(
    `SELECT t.id, t.certificate_no, t.title, t.grade, t.issued_on, t.status, t.revoke_reason, t.verify_count, s.name AS student_name, co.name AS course_name
       FROM certificates t JOIN students s ON s.id = t.student_id
       LEFT JOIN admissions ad ON ad.id = t.admission_id LEFT JOIN batches b ON b.id = ad.batch_id LEFT JOIN courses co ON co.id = b.course_id
      WHERE (t.verify_code = ? OR t.certificate_no = ?) AND t.status IN ('issued','revoked')`, code, code);
  if (cert) await db.run('UPDATE certificates SET verify_count = verify_count + 1 WHERE id = ?', cert.id);
  return render(c, { path: `/verify/${code}`, title: 'Certificate verification', noindex: true }, <P.VerifyPage code={code} cert={cert ? { ...cert, verify_count: cert.verify_count + 1 } : null} />, cert ? 200 : 404, false);
});

/* ---------------- media from R2 (public site/ folder only) ---------------- */

app.get('/media/*', async (c) => {
  const key = decodeURIComponent(c.req.path.slice('/media/'.length));
  if (!key.startsWith('site/') || key.includes('..')) return c.notFound();
  const range = c.req.header('range');
  let obj: R2ObjectBody | R2Object | null;
  let partial: { offset: number; length: number } | null = null;
  if (range) {
    const head = await c.env.FILES.head(key);
    if (!head) return c.notFound();
    const m = range.match(/bytes=(\d*)-(\d*)/);
    if (m) {
      const size = head.size;
      let start = m[1] ? Number(m[1]) : size - Number(m[2]);
      let end = m[1] && m[2] ? Number(m[2]) : size - 1;
      start = Math.max(0, start); end = Math.min(size - 1, end);
      if (start > end) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
      partial = { offset: start, length: end - start + 1 };
    }
    obj = await c.env.FILES.get(key, partial ? { range: partial } : undefined);
  } else obj = await c.env.FILES.get(key);
  if (!obj || !('body' in obj)) return c.notFound();
  const h = new Headers();
  obj.writeHttpMetadata(h);
  h.set('ETag', obj.httpEtag);
  h.set('Accept-Ranges', 'bytes');
  h.set('Cache-Control', 'public, max-age=31536000, immutable');
  h.set('X-Content-Type-Options', 'nosniff');
  if (partial) {
    h.set('Content-Range', `bytes ${partial.offset}-${partial.offset + partial.length - 1}/${obj.size}`);
    h.set('Content-Length', String(partial.length));
    return new Response(obj.body, { status: 206, headers: h });
  }
  h.set('Content-Length', String(obj.size));
  return new Response(obj.body, { headers: h });
});

/* ---------------- SEO files & old URLs ---------------- */

app.get('/robots.txt', (c) => c.text(`User-agent: *\nAllow: /\nDisallow: /verify/\nSitemap: ${site(c)}/sitemap.xml\n`));
app.get('/sitemap.xml', async (c) => {
  const db = c.get('db');
  const [courses, posts] = await Promise.all([websiteCourses(db), postsQ(db, 500)]);
  const urls = ['/', '/courses', '/about', '/videos', '/news', '/contact', '/enquiry', '/register', '/corporate', '/verify', ...courses.map((x) => `/courses/${x.slug}`), ...posts.map((p: any) => `/news/${p.slug}`)];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${site(c)}${u}</loc></url>`).join('')}</urlset>`;
  return c.body(xml, 200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
});
// pages of the old static site
const OLD: Record<string, string> = { '/index.html': '/', '/enquiry.html': '/enquiry', '/register.html': '/register', '/corporate-enquiry.html': '/corporate', '/sitemapindex.xml': '/sitemap.xml' };
app.get('/:file{.+\\.(html|xml)}', async (c) => {
  if (OLD[c.req.path]) return c.redirect(OLD[c.req.path], 301);
  const map: Record<string, string> = { '/agda.html': 'AGDA', '/dhca.html': 'AHCCT', '/anbc.html': 'ANBC' };
  if (map[c.req.path]) {
    const slug = await c.get('db').value<string>('SELECT slug FROM courses WHERE code = ? AND show_on_website = 1', map[c.req.path]);
    return c.redirect(slug ? `/courses/${slug}` : '/courses', 301);
  }
  return render(c, { path: c.req.path, title: 'Not found', noindex: true }, <P.NotFound />, 404);
});

app.notFound((c) => render(c as any, { path: c.req.path, title: 'Not found', noindex: true }, <P.NotFound />, 404));
app.onError((err, c) => {
  if (err instanceof HTTPException) return err.getResponse();
  console.error(err);
  return c.html('<!DOCTYPE html><html><body style="font-family:system-ui;text-align:center;padding:80px 20px"><h1>Something went wrong</h1><p>Please try again in a moment, or call us.</p><p><a href="/">Back to home</a></p></body></html>', 500);
});

export default app;
