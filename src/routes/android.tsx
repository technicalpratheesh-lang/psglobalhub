// Android app (Trusted Web Activity): the APK in /android opens PSGlobalHub full screen. Android only hides the browser
// bar when this site lists the app's signing certificate in /.well-known/assetlinks.json — the owner pastes that
// SHA-256 fingerprint on the "Android app" page.
import { t } from '../i18n';
import { router, form, role } from './_shared';
import { page } from '../lib/render';
import { UserError } from '../lib/app';

const r = router();
export const ANDROID_PACKAGE = 'com.psglobalhub.app';
const REPO = 'https://github.com/technicalpratheesh-lang/psglobalhub';

const prints = async (app: any): Promise<string[]> =>
  String((await app.db.value(`SELECT value FROM app_settings WHERE key = 'android_sha256'`).catch(() => null)) ?? '')
    .split(/[\s,]+/).map((x) => x.trim().toUpperCase()).filter(Boolean);

r.get('/.well-known/assetlinks.json', async (c) => {
  const fp = await prints(c.get('app'));
  return c.json(fp.length ? [{ relation: ['delegate_permission/common.handle_all_urls'], target: { namespace: 'android_app', package_name: ANDROID_PACKAGE, sha256_cert_fingerprints: fp } }] : [], 200, { 'cache-control': 'public, max-age=300' });
});

r.get('/android-app', role('owner'), async (c) => {
  const app = c.get('app');
  const fp = await prints(app);
  const play = String((await app.db.value(`SELECT value FROM app_settings WHERE key = 'android_play_url'`).catch(() => null)) ?? '');
  const hasApk = !!(await app.env.FILES.head('app/psglobalhub.apk').catch(() => null));
  const code = (s: string) => <pre class="mt-1 overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs text-slate-100">{s}</pre>;
  return page(app, 'Android app', (
    <div class="mx-auto max-w-3xl space-y-4">
      <div><h1 class="text-xl font-semibold">{t('Android app')}</h1>
        <p class="text-sm text-slate-500">{t('The PSGlobalHub app for admin and staff phones. It opens this dashboard full screen, so it is always up to date — no separate app to maintain. Package')}: <code>{ANDROID_PACKAGE}</code></p></div>
      <div class={`card p-4 ${fp.length ? 'border-emerald-200 bg-emerald-50' : 'border-amber-200 bg-amber-50'}`}>
        <div class="font-semibold">{fp.length ? t('App link verified for {n} signing key(s)', { n: fp.length }) : t('Signing fingerprint not added yet')}</div>
        <p class="text-sm text-slate-600">{fp.length ? t('Installed apps signed with this key open without a browser bar.') : t('Until it is added, the app still works but shows a thin browser bar at the top.')}</p>
      </div>
      <div class="card space-y-3 p-4 text-sm">
        <h2 class="font-semibold">{t('1. One time: create the signing key (on your Mac)')}</h2>
        {code(`brew install openjdk
cd ~ && /opt/homebrew/opt/openjdk/bin/keytool -genkeypair -v -keystore psglobalhub.keystore -alias psglobalhub -keyalg RSA -keysize 2048 -validity 10000`)}
        <p class="text-xs text-slate-500">{t('Choose a strong password and keep psglobalhub.keystore safe (copy it to a pen drive / Google Drive). Losing it means you can never update the app on the Play Store.')}</p>
        <h2 class="font-semibold">{t('2. Give the key to GitHub (it builds the app)')}</h2>
        {code(`cd ~
base64 -i psglobalhub.keystore | gh secret set ANDROID_KEYSTORE_BASE64 -R technicalpratheesh-lang/psglobalhub
gh secret set ANDROID_KEYSTORE_PASSWORD -R technicalpratheesh-lang/psglobalhub
gh secret set ANDROID_KEY_ALIAS -R technicalpratheesh-lang/psglobalhub --body psglobalhub`)}
        <h2 class="font-semibold">{t('3. Copy the SHA-256 fingerprint and paste it below')}</h2>
        {code(`/opt/homebrew/opt/openjdk/bin/keytool -list -v -keystore ~/psglobalhub.keystore -alias psglobalhub | grep SHA256`)}
        <p class="text-xs text-slate-500">{t('If you publish on the Play Store with Play App Signing, also add the "App signing key" SHA-256 from Play Console → Setup → App integrity.')}</p>
        <form method="post" action="/android-app" class="space-y-2">
          <textarea name="sha256" rows={3} class="inp font-mono text-xs" placeholder="AB:CD:EF:…  (one per line)">{fp.join('\n')}</textarea>
          <button class="btn btn-p">{t('Save fingerprints')}</button>
        </form>
        <h2 class="font-semibold">{t('4. Build and download the app')}</h2>
        <p>{t('GitHub → Actions → "Build Android app" → Run workflow. When it is green, download "psglobalhub-android" from the run: the .apk installs on phones directly; the .aab is for the Play Store.')}</p>
        <a href={`${REPO}/actions/workflows/android.yml`} target="_blank" class="btn btn-g"><i data-lucide="external-link"></i>{t('Open the build on GitHub')}</a>
      </div>
      <form method="post" action="/android-app/download" enctype="multipart/form-data" class="card space-y-2 p-4 text-sm">
        <h2 class="font-semibold">{t('5. App download for staff')}</h2>
        <p class="text-slate-600">{t('Staff links point to /get-app. Put the Play Store link here once the app is published, and / or upload the .apk so staff can download it directly.')}</p>
        <input name="play_url" value={play} class="inp" placeholder="https://play.google.com/store/apps/details?id=com.psglobalhub.app" />
        <input type="file" name="apk" accept=".apk" class="inp" />
        {hasApk ? <label class="flex items-center gap-2"><input type="checkbox" name="remove_apk" value="1" />{t('Remove the uploaded .apk')} · <a class="text-teal-700" href="/get-app/android.apk">{t('download')}</a></label> : null}
        <button class="btn btn-p">{t('Save app download')}</button> <a href="/get-app" target="_blank" class="ml-2 text-teal-700">/get-app →</a>
      </form>
      <div class="card p-4 text-sm"><h2 class="mb-1 font-semibold">{t('Without the Android app')}</h2>
        <p class="text-slate-600">{t('On any phone, open this site in Chrome → ⋮ → Add to Home screen (iPhone: Safari → Share → Add to Home Screen). It installs the same app.')}</p></div>
    </div>
  ));
});

r.post('/android-app', role('owner'), async (c) => {
  const app = c.get('app');
  const raw = String((await form(c)).get('sha256') ?? '');
  const list = raw.split(/[\s,]+/).map((x) => x.trim().toUpperCase()).filter(Boolean);
  const bad = list.find((x) => !/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(x));
  if (bad) throw new UserError(`"${bad.slice(0, 20)}…" is not a SHA-256 fingerprint (32 pairs like AB:CD:…).`);
  await app.db.run(`INSERT INTO app_settings (key, value, updated_at) VALUES ('android_sha256', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`, list.join('\n'));
  await app.audit('android_sha256', 'app_settings', 0, null, { count: list.length });
  return app.back({ ok: list.length ? `Saved ${list.length} fingerprint(s). The app opens full screen once installed.` : 'Fingerprints cleared.' });
});

export default r;
