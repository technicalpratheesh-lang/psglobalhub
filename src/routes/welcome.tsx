// One-time sign-in link for staff (/welcome/<token>) and the public "get the app" page (/get-app), plus the owner's
// app download settings (Play Store link and / or an uploaded APK served at /get-app/android.apk).
import { router, role, form, notFound } from './_shared';
import { UserError } from '../lib/app';
import { BarePage } from '../views/layout';
import { dmy } from '../lib/util';
import * as W from '../services/welcome';
import { t } from '../i18n';
import { publicBrand } from '../lib/pubbrand';

const r = router();
const noStore = (c: any) => { c.header('Cache-Control', 'no-store'); c.header('X-Robots-Tag', 'noindex'); c.header('Referrer-Policy', 'same-origin'); };
const setting = async (app: any, key: string) => String((await app.db.value(`SELECT value FROM app_settings WHERE key = ?`, key).catch(() => null)) ?? '');
const APK_KEY = 'app/psglobalhub.apk';

function Shell({ app, title, children, brand }: { app: any; title: string; children: any; brand?: any }) {
  return <BarePage title={title} appName={brand?.name ?? 'PSGlobalHub'} lang={app.lang}>
    <div class="mx-auto max-w-md p-4">
      <div class="mb-3 flex justify-end gap-1">{[['en', 'English'], ['ml', 'മലയാളം'], ['ta', 'தமிழ்']].map(([k, l]) => <form method="post" action="/lang"><input type="hidden" name="lang" value={k} /><button class={`rounded-full px-3 py-1 text-xs ${app.lang === k ? 'bg-slate-800 text-white' : 'bg-white ring-1 ring-slate-200'}`}>{l}</button></form>)}</div>
      {children}
    </div>
  </BarePage>;
}

r.get('/welcome/:token', async (c) => {
  const app = c.get('app');
  const link = await W.findLink(app, c.req.param('token'));
  noStore(c);
  const bad = !link || link.used_at || link.expires_at <= new Date().toISOString().slice(0, 19).replace('T', ' ') || !link.is_active;
  const brand = await publicBrand(c, app, link?.entity_id ?? null);
  return c.html(<Shell app={app} title="Welcome" brand={brand}>
    <div class="card p-6 text-center">
      <img src={brand?.full ?? '/brand/icon-192.png'} alt="" class={brand ? 'mx-auto max-h-20 max-w-[220px] object-contain' : 'mx-auto h-16 w-16 rounded-2xl'} />
      {bad ? <>
        <h1 class="mt-3 text-lg font-semibold">{t('This sign-in link has expired or was already used')}</h1>
        <p class="mt-1 text-sm text-slate-600">{t('Sign in with your mobile number and password, or ask the office for a new link.')}</p>
        <a href="/login" class="btn btn-p mt-4 w-full">{t('Sign in')}</a>
      </> : <>
        <h1 class="mt-3 text-lg font-semibold">{t('Welcome, {name}', { name: link.name })}</h1>
        <p class="mt-1 text-sm text-slate-600">{t('Your app login is ready. Tap Continue to sign in once and choose your own password.')}</p>
        <form method="post" class="mt-4"><button class="btn btn-p w-full !py-3">{t('Continue')}</button></form>
        <p class="mt-2 text-xs text-slate-400">{t('This link works one time only, until {date}.', { date: dmy(link.expires_at.slice(0, 10)) })}</p>
      </>}
    </div>
  </Shell>, bad ? 410 : 200);
});

r.post('/welcome/:token', async (c) => {
  const app = c.get('app');
  const link = await W.findLink(app, c.req.param('token'));
  if (!link) throw notFound();
  try { await W.useLink(app, c, link); } catch (e) { if (e instanceof UserError) return c.redirect(`/welcome/${c.req.param('token')}`, 303); throw e; }
  return c.redirect('/password?first=1', 303);
});

r.get('/get-app', async (c) => {
  const app = c.get('app');
  const [play, apk] = await Promise.all([setting(app, 'android_play_url'), app.env.FILES.head(APK_KEY).catch(() => null)]);
  noStore(c);
  const brand = await publicBrand(c, app, (app.user as any)?.entity_id ?? null);
  return c.html(<Shell app={app} title="Get the app" brand={brand}>
    <div class="card space-y-4 p-6">
      {brand ? <img src={brand.full} alt={brand.name} class="mx-auto max-h-20 max-w-[220px] object-contain" /> : null}
      <h1 class="text-lg font-semibold">{c.req.query('welcome') ? t('All set! Now install the app') : t('Install the PSGlobalHub app')}</h1>
      {play ? <a href={play} class="btn btn-p w-full !py-3" rel="noopener">▶ {t('Get it on Google Play')}</a> : null}
      {apk ? <a href="/get-app/android.apk" class="btn btn-p w-full !py-3">⬇ {t('Download the Android app')}</a> : null}
      {apk ? <p class="text-xs text-slate-500">{t('After downloading, open the file. If Android asks, allow installing from this source, then tap Install.')}</p> : null}
      <div class="rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
        <div class="font-medium">{play || apk ? t('Or add it from the browser') : t('Add it from the browser')}</div>
        <p class="mt-1">{t('Android: open this page in Chrome → ⋮ menu → Add to Home screen. iPhone: Safari → Share → Add to Home Screen.')}</p>
      </div>
      <p class="text-sm text-slate-600">{t('Sign in with your mobile number and your password.')}</p>
      <a href="/login" class="btn btn-g w-full">{t('Sign in')}</a>
    </div>
  </Shell>);
});

r.get('/get-app/android.apk', async (c) => {
  const obj = await c.env.FILES.get(APK_KEY);
  if (!obj) throw notFound();
  return new Response(obj.body, { headers: { 'Content-Type': 'application/vnd.android.package-archive', 'Content-Disposition': 'attachment; filename="psglobalhub.apk"', 'Cache-Control': 'public, max-age=300' } });
});

r.post('/android-app/download', role('owner'), async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const url = String(f.get('play_url') ?? '').trim();
  if (url && !/^https:\/\/play\.google\.com\//.test(url)) throw new UserError('The Play Store link must start with https://play.google.com/');
  await app.db.run(`INSERT INTO app_settings (key, value, updated_at) VALUES ('android_play_url', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`, url);
  const file: any = f.get('apk');
  if (file && typeof file === 'object' && file.size) {
    if (!/\.apk$/i.test(file.name ?? '') || file.size > 60 * 1024 * 1024) throw new UserError('Choose the .apk file (up to 60 MB) from the "psglobalhub-android" download.');
    await app.env.FILES.put(APK_KEY, await file.arrayBuffer(), { httpMetadata: { contentType: 'application/vnd.android.package-archive' } });
  }
  if (f.get('remove_apk')) await app.env.FILES.delete(APK_KEY);
  await app.audit('app_download', 'app_settings', 0, null, { play: !!url, apk: !!file?.size }, null);
  return app.back({ ok: 'App download saved. Staff see it at /get-app.' });
});

export default r;
