// Academy website: overview of what the site shows + what came in from it, and the site-wide text/contact settings.
import { router, need, form } from './_shared';
import { page } from '../lib/render';
import { UploadError } from '../lib/files';
import { dmy, label } from '../lib/util';
import { Badge, Card, Stat } from '../views/ui';
import { coverJobs, DEFAULT_COVER, ensureVideoCovers, thumb } from '../crud/resources/website';
import { t } from '../i18n';

const r = router();

type S = { key: string; label: string; type?: 'text' | 'textarea' | 'image' | 'url'; help?: string; rows?: number };
const GROUPS: [string, string, S[]][] = [
  ['Brand & announcement', 'palette', [
    { key: 'site_name', label: 'Website name' },
    { key: 'logo', label: 'Logo', type: 'image', help: 'Transparent PNG/WebP/SVG, wide format.' },
    { key: 'announcement', label: 'Announcement bar', help: 'Optional line shown at the very top of every page, e.g. "New GDA batch starts 5 January — apply now". Leave empty to hide.' },
  ]],
  ['Home page — hero', 'sparkles', [
    { key: 'hero_badge', label: 'Small badge above the title' },
    { key: 'hero_title', label: 'Main title' },
    { key: 'hero_subtitle', label: 'Text under the title', type: 'textarea', rows: 3 },
    { key: 'hero_image', label: 'Hero picture', type: 'image', help: 'A cut-out (transparent PNG/WebP) looks best.' },
    { key: 'stats', label: 'Numbers strip', type: 'textarea', rows: 4, help: 'One per line:  45+ | Days of training' },
  ]],
  ['Home page — about & why us', 'info', [
    { key: 'about_title', label: 'About title' },
    { key: 'about_text', label: 'About text', type: 'textarea', rows: 6, help: 'Blank line = new paragraph.' },
    { key: 'about_image', label: 'About picture', type: 'image' },
    { key: 'why_points', label: 'Why choose us', type: 'textarea', rows: 4, help: 'One per line:  Title | short text' },
    { key: 'cta_title', label: 'Call-to-action title' },
    { key: 'cta_text', label: 'Call-to-action text' },
  ]],
  ['Contact details', 'phone', [
    { key: 'phone', label: 'Phone (as shown)' },
    { key: 'whatsapp', label: 'WhatsApp number', help: 'Digits with country code, e.g. 919645400039. Shows the WhatsApp button.' },
    { key: 'email', label: 'Email' },
    { key: 'hours', label: 'Opening hours' },
    { key: 'address_head', label: 'Address 1', type: 'textarea', rows: 4, help: 'First line is the heading, e.g. Head Office.' },
    { key: 'address_study', label: 'Address 2', type: 'textarea', rows: 4 },
    { key: 'map_embed', label: 'Google Maps embed link', type: 'url', help: 'Google Maps → Share → Embed a map → copy only the src="…" link.' },
  ]],
  ['Social media', 'share-2', [
    { key: 'facebook', label: 'Facebook page', type: 'url' }, { key: 'instagram', label: 'Instagram', type: 'url' },
    { key: 'youtube', label: 'YouTube channel', type: 'url' }, { key: 'linkedin', label: 'LinkedIn', type: 'url' },
  ]],
  ['Search engines & footer', 'search', [
    { key: 'seo_title', label: 'Google title', help: 'About 60 characters.' },
    { key: 'seo_description', label: 'Google description', type: 'textarea', rows: 2, help: 'About 155 characters.' },
    { key: 'footer_text', label: 'Footer text', type: 'textarea', rows: 2 },
  ]],
];
const KEYS = GROUPS.flatMap(([, , f]) => f);

async function settings(db: any): Promise<Record<string, string>> {
  return Object.fromEntries((await db.all('SELECT key, value FROM site_settings')).map((x: any) => [x.key, x.value ?? '']));
}

r.get('/website', need('website'), async (c) => {
  const app = c.get('app');
  const site = (app.env.SITE_URL ?? '').replace(/\/$/, '');
  await ensureVideoCovers(app); // videos added before there was a default cover
  const n = async (sql: string) => Number(await app.db.value(sql));
  const [courses, videos, posts, testis, subs] = await Promise.all([
    n('SELECT COUNT(*) FROM courses WHERE show_on_website = 1'), n('SELECT COUNT(*) FROM site_videos WHERE published = 1'),
    n('SELECT COUNT(*) FROM site_posts WHERE published = 1'), n('SELECT COUNT(*) FROM site_testimonials WHERE published = 1'), n('SELECT COUNT(*) FROM site_subscribers'),
  ]);
  const enq = await app.db.all(`SELECT e.*, c.name AS course_name FROM enquiries e LEFT JOIN courses c ON c.id = e.course_id WHERE e.source = 'website' ORDER BY e.id DESC LIMIT 12`);
  const regs = await app.db.all(`SELECT s.*, c.name AS course_name FROM students s LEFT JOIN courses c ON c.id = s.course_id WHERE s.source = 'website' ORDER BY s.id DESC LIMIT 12`);
  const list = await app.db.all('SELECT id, name, slug, image_key, featured, website_order FROM courses WHERE show_on_website = 1 ORDER BY website_order, name');
  const thumbs = await Promise.all(list.map((x: any) => thumb(app, x.image_key, 'h-10 w-14')));
  const covers = await coverJobs(app);
  const body = (
    <div class="space-y-5">
      {covers}
      <div class="flex flex-wrap items-center gap-3">
        <div><h1 class="text-xl font-semibold">Academy website</h1><p class="text-sm text-slate-500">Everything on the public website is edited here. Changes show on the site immediately.</p></div>
        <div class="ml-auto flex gap-2">
          {site ? <a href={site} target="_blank" class="btn btn-g"><i data-lucide="external-link"></i>Open website</a> : null}
          <a href="/website/settings" class="btn btn-p"><i data-lucide="settings-2"></i>Pages & contact info</a>
        </div>
      </div>
      <div class="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Courses on site" value={courses} href="/m/courses" />
        <Stat label="Videos" value={videos} href="/m/site-videos" />
        <Stat label="News posts" value={posts} href="/m/site-posts" />
        <Stat label="Testimonials" value={testis} href="/m/site-testimonials" />
        <Stat label="Subscribers" value={subs} href="/m/site-subscribers" />
      </div>
      <div class="grid gap-5 lg:grid-cols-2">
        <Card title="Enquiries from the website" right={<a class="text-sm text-teal-700" href="/m/enquiries?source=website">All →</a>}>
          {enq.length ? <table class="tbl w-full"><tbody>{enq.map((e: any) => (
            <tr><td><a class="font-medium text-teal-800 hover:underline" href={`/m/enquiries/${e.id}`}>{e.name}</a><div class="text-xs text-slate-500">{e.phone}{e.email ? ` · ${e.email}` : ''}</div></td>
              <td class="text-xs">{e.course_name ?? label(e.interest)}</td><td class="text-xs text-slate-500">{dmy(e.created_at, true)}</td><td><Badge v={e.status} /></td></tr>))}</tbody></table>
            : <p class="p-4 text-sm text-slate-500">No website enquiries yet.</p>}
        </Card>
        <Card title="Online registrations" right={<a class="text-sm text-teal-700" href="/m/students?source=website">All →</a>}>
          {regs.length ? <table class="tbl w-full"><tbody>{regs.map((s: any) => (
            <tr><td><a class="font-medium text-teal-800 hover:underline" href={`/m/students/${s.id}`}>{s.name}</a><div class="text-xs text-slate-500">{s.phone}</div></td>
              <td class="text-xs">{s.course_name ?? '—'}</td><td class="text-xs text-slate-500">{dmy(s.created_at, true)}</td><td><Badge v={s.eligibility} /></td></tr>))}</tbody></table>
            : <p class="p-4 text-sm text-slate-500">No online registrations yet.</p>}
        </Card>
      </div>
      <Card title="Courses on the website" right={<a class="text-sm text-teal-700" href="/m/courses">Manage courses →</a>}>
        <div class="divide-y">{list.map((x: any, i: number) => (
          <div class="flex items-center gap-3 px-4 py-2.5">{thumbs[i]}<div class="min-w-0 flex-1"><a class="font-medium hover:underline" href={`/m/courses/${x.id}/edit`}>{x.name}</a><div class="text-xs text-slate-500">/courses/{x.slug}</div></div>
            {x.featured ? <Badge v="featured" tone="blue" /> : null}{site ? <a class="text-xs text-teal-700 underline" target="_blank" href={`${site}/courses/${x.slug}`}>view</a> : null}</div>))}
          {!list.length ? <p class="p-4 text-sm text-slate-500">No course is shown yet. Edit a course and tick “Show this course on the website”.</p> : null}</div>
      </Card>
    </div>
  );
  return page(app, 'Academy website', body);
});

r.get('/website/settings', need('website'), async (c) => {
  const app = c.get('app');
  const v = await settings(app.db);
  const urls: Record<string, string | null> = {};
  for (const f of KEYS.filter((k) => k.type === 'image')) urls[f.key] = v[f.key] ? await app.fileUrl(v[f.key]) : null;
  const body = (
    <form method="post" action="/website/settings" enctype="multipart/form-data" class="mx-auto max-w-4xl space-y-5">
      <div class="flex items-center gap-3"><div><h1 class="text-xl font-semibold">Pages & contact info</h1><p class="text-sm text-slate-500">Text, pictures and contact details used across the academy website.</p></div>
        <button class="btn btn-p ml-auto"><i data-lucide="save"></i>Save changes</button></div>
      {GROUPS.map(([title, icon, fields]) => (
        <section class="card p-5">
          <h2 class="mb-4 flex items-center gap-2 font-semibold text-slate-800"><i data-lucide={icon} class="h-4 w-4 text-teal-600"></i>{title}</h2>
          <div class="grid gap-4 sm:grid-cols-2">
            {fields.map((f) => (
              <label class={`block ${f.type === 'textarea' || f.type === 'image' || f.type === 'url' ? 'sm:col-span-2' : ''}`}>
                <span class="mb-1 block text-sm font-medium text-slate-700">{f.label}</span>
                {f.type === 'textarea' ? <textarea name={f.key} rows={f.rows ?? 3} class="inp">{v[f.key] ?? ''}</textarea>
                  : f.type === 'image' ? (
                    <div class="flex items-center gap-4">
                      {urls[f.key] ? <img src={urls[f.key]!} alt="" class="h-16 max-w-[180px] rounded border bg-[repeating-conic-gradient(#f1f5f9_0_25%,#fff_0_50%)] bg-[length:16px_16px] object-contain p-1" /> : <span class="grid h-16 w-28 place-items-center rounded border text-xs text-slate-400">no image</span>}
                      <div class="flex-1"><input type="file" name={f.key} accept="image/*" class="inp" />
                        {v[f.key] ? <span class="mt-1 flex items-center gap-1.5 text-xs text-slate-500"><input type="checkbox" name={`${f.key}__clear`} value="1" /> Remove picture</span> : null}</div>
                    </div>)
                  : <input name={f.key} value={v[f.key] ?? ''} type={f.type === 'url' ? 'url' : 'text'} class="inp" />}
                {f.help ? <span class="mt-1 block text-xs text-slate-500">{f.help}</span> : null}
              </label>
            ))}
          </div>
        </section>
      ))}
      <div class="flex justify-end"><button class="btn btn-p"><i data-lucide="save"></i>Save changes</button></div>
    </form>
  );
  return page(app, 'Website settings', body);
});

r.post('/website/settings', need('website'), async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const before = await settings(app.db);
  const stmts: D1PreparedStatement[] = [];
  const changed: Record<string, [string, string]> = {};
  try {
    for (const k of KEYS) {
      let val: string | null;
      if (k.type === 'image') {
        const key = await app.upload('settings', f.get(k.key), { media: 'image' });
        val = key ?? (f.get(`${k.key}__clear`) ? '' : before[k.key] ?? '');
      } else {
        val = String(f.get(k.key) ?? '').replace(/\r\n/g, '\n').trim();
        if (k.type === 'url' && val && !/^https?:\/\//i.test(val)) return app.back({ errors: [`${k.label}: enter a full link starting with https://`] });
      }
      if ((before[k.key] ?? '') !== val) changed[k.key] = [before[k.key] ?? '', val ?? ''];
      stmts.push(app.db.stmt(`INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`, k.key, val, app.now()));
    }
  } catch (e) {
    if (e instanceof UploadError) return app.back({ errors: [e.message] });
    throw e;
  }
  await app.db.batch(stmts);
  if (Object.keys(changed).length) await app.audit('updated', 'site_settings', 0, Object.fromEntries(Object.entries(changed).map(([k, [a]]) => [k, a])), Object.fromEntries(Object.entries(changed).map(([k, [, b]]) => [k, b])));
  return app.back({ ok: Object.keys(changed).length ? `Saved. ${Object.keys(changed).length} item(s) updated on the website.` : 'No changes.' }, '/website/settings');
});

/* Many photos and videos at once. The page sends one file per request (public/vendor/bulk-upload.js);
   without JavaScript the same form posts them together. */
r.get('/website/upload', need('website'), async (c) => {
  const app = c.get('app');
  await ensureVideoCovers(app);
  const covers = await coverJobs(app);
  const albums = await app.db.all("SELECT DISTINCT category FROM site_gallery WHERE category IS NOT NULL AND category != '' ORDER BY category");
  return page(app, 'Add photos & videos', (
    <div class="mx-auto max-w-2xl space-y-4">
      <div><h1 class="text-xl font-semibold">{t('Add photos & videos')}</h1><p class="text-sm text-slate-500">{t('Choose as many as you like. Photos go to the website Gallery, videos to the website Videos.')}</p></div>
      {covers}
      <form method="post" action="/website/upload" enctype="multipart/form-data" class="card space-y-4 p-5" data-bulk data-no-draft>
        <label class="block text-sm font-medium">{t('Photos and videos')}<input type="file" name="files" multiple required accept="image/*,video/mp4,video/webm" class="inp mt-1" /></label>
        <label class="block text-sm font-medium">{t('Album')}<input name="album" list="albums" maxlength={60} placeholder={t('e.g. Classroom, Practical lab, Events')} class="inp mt-1" /><datalist id="albums">{albums.map((a: any) => <option value={a.category} />)}</datalist></label>
        <p class="text-xs text-slate-500">{t('Only use pictures of people who agreed to be shown on the website. Videos up to 95 MB; put longer ones on YouTube and add the link under Videos.')}</p>
        <button class="btn btn-p w-full">{t('Upload')}</button>
        <ul class="space-y-1 text-sm" data-bulk-list aria-live="polite"></ul>
      </form>
      <div class="flex gap-2"><a class="btn btn-g" href="/m/site-gallery">{t('See the gallery')}</a><a class="btn btn-g" href="/m/site-videos">{t('See the videos')}</a></div>
      <script defer src="/vendor/video-covers.js"></script>
      <script defer src="/vendor/bulk-upload.js"></script>
    </div>
  ));
});

r.post('/website/upload', need('website'), async (c) => {
  const app = c.get('app');
  const f = await c.req.formData();
  const album = String(f.get('album') ?? '').trim().slice(0, 60) || null;
  const files = (f.getAll('files') as unknown as (File | string)[]).filter((x): x is File => typeof x !== 'string' && x.size > 0).slice(0, 60);
  let photos = 0, videos = 0;
  const failed: string[] = [];
  for (const file of files) {
    const video = file.type.startsWith('video/');
    try {
      const key = await app.upload(video ? 'site-videos' : 'site-gallery', file, { media: video ? 'video' : 'image' });
      if (video) {
        const cover = f.get('thumb') as unknown; // taken from the video by the upload page
        const thumbKey = cover ? await app.upload('site-videos', cover, { media: 'image' }) : null;
        await app.insert('site_videos', { title: album ?? '' /* never the file name: it would show as the caption */, file_key: key, thumb_key: thumbKey, sort: 0, published: 1 }); videos++;
      }
      else { await app.insert('site_gallery', { image_key: key, category: album, sort: 0, published: 1 }); photos++; }
    } catch (e) {
      if (!(e instanceof UploadError)) throw e;
      failed.push(`${file.name}: ${e.message}`);
    }
  }
  if (videos) await ensureVideoCovers(app);
  if (c.req.header('accept') === 'application/json') return c.json({ ok: !failed.length && !!files.length, error: failed.join(' ') || (files.length ? '' : 'No file received.') });
  if (!files.length) return app.back({ errors: ['Choose at least one photo or video.'] }, '/website/upload');
  return app.back(failed.length ? { warn: `${photos} photo(s), ${videos} video(s) added. ${failed.join(' ')}` } : { ok: `${photos} photo(s), ${videos} video(s) added.` }, '/website/upload');
});

// a picture the browser took from an already uploaded video; a cover someone chose is never replaced
r.post('/website/video-cover/:id{[0-9]+}', need('website'), async (c) => {
  const app = c.get('app');
  const v = await app.db.find('site_videos', Number(c.req.param('id')));
  if (!v || v.youtube_url || (v.thumb_key && v.thumb_key !== DEFAULT_COVER)) return c.json({ ok: false });
  try {
    const key = await app.upload('site-videos', (await c.req.formData()).get('cover') as unknown, { media: 'image' });
    if (key) await app.patch('site_videos', v.id, { thumb_key: key }, v);
    return c.json({ ok: !!key });
  } catch (e) {
    if (!(e instanceof UploadError)) throw e;
    return c.json({ ok: false });
  }
});

export default r;
