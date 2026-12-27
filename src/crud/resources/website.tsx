// Academy website CMS: videos, testimonials, FAQs, partner logos, gallery, news posts, newsletter subscribers.
// Courses shown on the website are edited on the Courses screen (Website section). Text and contact details: /website/settings.
import { F } from '../fields';
import { resource } from '../types';
import type { App } from '../../lib/app';
import { UserError } from '../../lib/app';
import { dmy, today, truncate } from '../../lib/util';
import { Badge } from '../../views/ui';
import { t as tr } from '../../i18n';

const SITE = { module: 'website', hasEntity: false, hasBranch: false } as const;

export async function thumb(app: App, key: string | null | undefined, cls = 'h-12 w-16') {
  if (!key) return <span class={`grid ${cls} place-items-center rounded bg-slate-100 text-[10px] text-slate-400`}>none</span>;
  const url = await app.fileUrl(key);
  return <img src={url!} alt="" class={`${cls} rounded object-cover ring-1 ring-slate-200`} loading="lazy" />;
}

export function slugify(s: string) {
  return String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
}

const pub = (r: any) => <Badge v={r.published ? 'published' : 'hidden'} tone={r.published ? 'green' : 'slate'} />;
const order = () => F.number('sort', 'Display order', { integer: true, default: 0, help: 'Smaller numbers show first.' });
const published = () => F.bool('published', 'Show on website', { default: 1 });

export function youtubeId(url: string | null | undefined) {
  if (!url) return null;
  const m = String(url).match(/(?:youtu\.be\/|v=|\/embed\/|\/shorts\/|\/live\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : null;
}

/** Cover shown for an uploaded video that was given none. The website can only read files under site/, so the
    picture that ships here (public/brand/video-cover.jpg) is copied to storage the first time it is needed. */
export const DEFAULT_COVER = 'site/defaults/video-cover.jpg';
export async function ensureVideoCovers(app: App) {
  // YouTube videos without a cover keep their own YouTube thumbnail
  const bare = "(thumb_key IS NULL OR thumb_key = '') AND COALESCE(youtube_url, '') = ''";
  if (!(await app.db.value(`SELECT id FROM site_videos WHERE ${bare} LIMIT 1`))) return;
  if (!(await app.env.FILES.head(DEFAULT_COVER))) {
    const res = await app.env.ASSETS.fetch(new URL('/brand/video-cover.jpg', app.c!.req.url));
    if (!res.ok) return;
    await app.env.FILES.put(DEFAULT_COVER, await res.arrayBuffer(), { httpMetadata: { contentType: 'image/jpeg' } });
  }
  await app.db.run(`UPDATE site_videos SET thumb_key = ?, updated_at = CURRENT_TIMESTAMP WHERE ${bare}`, DEFAULT_COVER);
}

/** Uploaded videos still on the stand-in cover: the page takes a picture from each (public/vendor/video-covers.js) */
export async function coverJobs(app: App) {
  const list = await app.db.all<any>(`SELECT id, file_key FROM site_videos WHERE file_key LIKE 'site/%' AND COALESCE(youtube_url, '') = '' AND COALESCE(thumb_key, '') IN ('', ?) ORDER BY id DESC LIMIT 20`, DEFAULT_COVER);
  if (!list.length) return null;
  const urls = await Promise.all(list.map((v) => app.fileUrl(v.file_key)));
  return (
    <div data-cover-jobs class="mb-3 rounded-xl border border-teal-200 bg-teal-50 p-3 text-sm text-teal-900" style="display:none">
      {tr('Taking cover pictures from your videos. Keep this page open.')} <b data-status></b>
      {list.map((v, i) => <span data-id={v.id} data-url={urls[i]!}></span>)}
      <script defer src="/vendor/video-covers.js"></script>
    </div>
  );
}

export const siteVideos = resource({
  ...SITE, bulk: '/website/upload', slug: 'site-videos', table: 'site_videos', title: 'Website videos', singular: 'Video', orderBy: 't.sort, t.id DESC', search: ['t.title'],
  select: ', c.name AS course_name', joins: 'LEFT JOIN courses c ON c.id = t.course_id',
  fields: () => [
    F.text('title', 'Title', { help: 'Caption shown on the website. Leave empty for none.' }),
    F.textarea('description', 'Short description'),
    F.text('youtube_url', 'YouTube link', { help: 'Best for long videos. Paste any YouTube link (watch, youtu.be, shorts).' }),
    F.file('file_key', 'Or upload a video file', { media: 'video', help: 'MP4 or WebM, up to 95 MB. Used only when there is no YouTube link.' }),
    F.file('thumb_key', 'Cover image', { media: 'image', help: 'Optional. Without one, a picture is taken from the uploaded video; YouTube videos use their own.' }),
    F.select('course_id', 'Show on course page', async (app) => Object.fromEntries((await app.db.all("SELECT id, name FROM courses WHERE show_on_website = 1 ORDER BY website_order")).map((c: any) => [String(c.id), c.name]))),
    order(), published(),
    { type: 'custom', name: '_cover', label: '', render: (_app, rec) => <><span data-video-form data-keep={rec?.thumb_key && rec.thumb_key !== DEFAULT_COVER ? '1' : undefined}></span><script defer src="/vendor/video-covers.js"></script></> },
  ],
  summary: (app) => coverJobs(app),
  columns: [
    { key: 'thumb_key', label: '', render: async (r, app) => (r.thumb_key ? thumb(app, r.thumb_key) : youtubeId(r.youtube_url) ? <img src={`https://i.ytimg.com/vi/${youtubeId(r.youtube_url)}/mqdefault.jpg`} alt="" class="h-12 w-16 rounded object-cover" /> : thumb(app, null)) },
    { key: 'title', label: 'Video', render: (r) => <>{r.title || '—'}<div class="text-xs text-slate-500">{r.youtube_url ? 'YouTube' : r.file_key ? 'Uploaded file' : 'No video yet'}</div></> },
    { key: 'course_name', label: 'Course page' },
    { key: 'sort', label: 'Order' },
    { key: 'published', label: 'Status', render: pub },
  ],
  beforeSave: async (_app, d, rec) => {
    d.title = d.title ?? ''; // no caption is stored as empty text (the column cannot be null)
    if (d.youtube_url && !youtubeId(d.youtube_url)) throw new UserError(['That does not look like a YouTube link.']);
    if (!d.youtube_url && !d.file_key && !rec?.file_key) throw new UserError(['Add a YouTube link or upload a video file.']);
    // a video turned into a YouTube one shows the YouTube picture, not our stand-in
    if (d.youtube_url && !d.thumb_key && rec?.thumb_key === DEFAULT_COVER) d.thumb_key = null;
  },
  afterSave: (app) => ensureVideoCovers(app),
  canDelete: true,
  display: (r) => r.title || 'Video',
});

export const siteTestimonials = resource({
  ...SITE, slug: 'site-testimonials', table: 'site_testimonials', title: 'Testimonials', singular: 'Testimonial', orderBy: 't.sort, t.id DESC', search: ['t.name', 't.quote'],
  fields: () => [
    F.text('name', 'Student name', { required: true }),
    F.text('role', 'Course / current job', { placeholder: 'e.g. GDA graduate, now at ABC Hospital' }),
    F.textarea('quote', 'What they said', { required: true, maxLength: 600 }),
    F.file('photo_key', 'Photo', { media: 'image', help: 'Only use a photo of this student, with their permission. Leave empty to show initials.' }),
    F.number('rating', 'Stars (1–5)', { integer: true, min: 1, max: 5, default: 5 }),
    order(), published(),
  ],
  columns: [
    { key: 'photo_key', label: '', render: async (r, app) => thumb(app, r.photo_key, 'h-10 w-10 !rounded-full') },
    { key: 'name', label: 'Student', render: (r) => <>{r.name}<div class="text-xs text-slate-500">{r.role}</div></> },
    { key: 'quote', label: 'Quote', render: (r) => truncate(r.quote, 90) },
    { key: 'published', label: 'Status', render: pub },
  ],
  canDelete: true,
  display: (r) => r.name,
});

export const siteFaqs = resource({
  ...SITE, slug: 'site-faqs', table: 'site_faqs', title: 'FAQs', singular: 'FAQ', orderBy: 't.sort, t.id', search: ['t.question', 't.answer'],
  fields: () => [F.text('question', 'Question', { required: true, wide: true }), F.textarea('answer', 'Answer', { required: true }), order(), published()],
  columns: [
    { key: 'question', label: 'Question', render: (r) => <>{r.question}<div class="text-xs text-slate-500">{truncate(r.answer, 110)}</div></> },
    { key: 'sort', label: 'Order' }, { key: 'published', label: 'Status', render: pub },
  ],
  canDelete: true,
  display: (r) => r.question,
});

export const sitePartners = resource({
  ...SITE, slug: 'site-partners', table: 'site_partners', title: 'Partner logos', singular: 'Partner', orderBy: 't.sort, t.id', search: ['t.name'],
  fields: () => [
    F.text('name', 'Hospital / partner name', { required: true }),
    F.file('logo_key', 'Logo', { media: 'image', help: 'PNG/WebP/SVG with transparent background works best.' }),
    F.text('url', 'Website (optional)'),
    order(), published(),
  ],
  columns: [
    { key: 'logo_key', label: '', render: async (r, app) => thumb(app, r.logo_key, 'h-10 w-20 !object-contain bg-white') },
    { key: 'name', label: 'Partner' }, { key: 'sort', label: 'Order' }, { key: 'published', label: 'Status', render: pub },
  ],
  canDelete: true,
  display: (r) => r.name,
});

export const siteGallery = resource({
  ...SITE, bulk: '/website/upload', slug: 'site-gallery', table: 'site_gallery', title: 'Photo gallery', singular: 'Photo', orderBy: 't.sort, t.id DESC', search: ['t.title', 't.category'],
  fields: () => [
    F.file('image_key', 'Photo', { media: 'image', required: true }),
    F.text('title', 'Caption'),
    F.text('category', 'Album', { placeholder: 'e.g. Training, Events, Graduation' }),
    order(), published(),
  ],
  columns: [
    { key: 'image_key', label: '', render: async (r, app) => thumb(app, r.image_key, 'h-14 w-20') },
    { key: 'title', label: 'Caption', render: (r) => <>{r.title ?? '—'}<div class="text-xs text-slate-500">{r.category}</div></> },
    { key: 'sort', label: 'Order' }, { key: 'published', label: 'Status', render: pub },
  ],
  beforeSave: async (_a, d, rec) => { if (!d.image_key && !rec?.image_key) throw new UserError(['Choose a photo to upload.']); },
  canDelete: true,
  display: (r) => r.title ?? 'Photo',
});

export const sitePosts = resource({
  ...SITE, slug: 'site-posts', table: 'site_posts', title: 'News & updates', singular: 'Post', orderBy: 'COALESCE(t.published_on, t.created_at) DESC', search: ['t.title'], hasCreatedBy: true,
  fields: () => [
    F.text('title', 'Title', { required: true, wide: true }),
    F.text('slug', 'Web address', { help: 'Leave empty to create it from the title, e.g. /news/new-batch-starts' }),
    F.date('published_on', 'Date', { default: today() }),
    F.textarea('excerpt', 'Short summary', { maxLength: 300 }),
    F.textarea('body', 'Article', { help: 'Plain text. Leave a blank line between paragraphs. Lines starting with "## " become headings, "- " become bullet points.' }),
    F.file('cover_key', 'Cover image', { media: 'image' }),
    F.bool('published', 'Published', { default: 0 }),
  ],
  columns: [
    { key: 'cover_key', label: '', render: async (r, app) => thumb(app, r.cover_key) },
    { key: 'title', label: 'Post', render: (r) => <>{r.title}<div class="text-xs text-slate-500">/news/{r.slug}</div></> },
    { key: 'published_on', label: 'Date', render: (r) => dmy(r.published_on) },
    { key: 'published', label: 'Status', render: (r) => <Badge v={r.published ? 'published' : 'draft'} tone={r.published ? 'green' : 'amber'} /> },
  ],
  beforeSave: async (app, d, rec) => {
    d.slug = slugify(d.slug || d.title || rec?.title);
    if (!d.slug) throw new UserError(['Add a title.']);
    if (await app.db.value('SELECT id FROM site_posts WHERE slug = ? AND id != ?', d.slug, rec?.id ?? 0)) d.slug = `${d.slug}-${Date.now().toString(36).slice(-4)}`;
  },
  actions: (app, r) => (r.published && app.env.SITE_URL ? [{ label: 'View on website', href: `${app.env.SITE_URL.replace(/\/$/, '')}/news/${r.slug}`, blank: true }] : []),
  canDelete: true,
  display: (r) => r.title,
});

export const siteSubscribers = resource({
  ...SITE, slug: 'site-subscribers', table: 'site_subscribers', title: 'Newsletter subscribers', singular: 'Subscriber', search: ['t.email'],
  canCreate: false, canEdit: false, canDelete: true,
  fields: () => [F.email('email', 'Email', { required: true })],
  columns: [{ key: 'email', label: 'Email' }, { key: 'created_at', label: 'Joined', render: (r) => dmy(r.created_at, true) }],
  display: (r) => r.email,
});
