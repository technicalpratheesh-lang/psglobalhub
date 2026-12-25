// Sign in / out, first-run setup, password change, entity/branch switcher.
import { router, auth, form, str } from './_shared';
import { BarePage, LangSwitch } from '../views/layout';
import { t, isLang } from '../i18n';
import { raw } from 'hono/html';
import { page, mobile } from '../lib/render';
import { clearFailures, endSession, findByLogin, hashPassword, homePath, recordFailure, startSession, tooManyAttempts, verifyPassword } from '../lib/auth';
import { phone10 } from '../lib/util';
import { getCookie } from 'hono/cookie';
import { publicBrand } from '../lib/pubbrand';
import { sha256 } from '../lib/util';

const r = router();

const AUTH_CSS = raw(`<style>
.auth-bg{background:radial-gradient(1200px 600px at -10% -10%,#14a38b33,transparent 60%),radial-gradient(900px 500px at 110% 110%,#2563eb33,transparent 60%),linear-gradient(160deg,#0b2a4a,#071a30)}
.blob{position:absolute;border-radius:9999px;filter:blur(60px);opacity:.45;animation:float 14s ease-in-out infinite}
@keyframes float{0%,100%{transform:translate(0,0) scale(1)}50%{transform:translate(30px,-25px) scale(1.08)}}
@keyframes rise{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:none}}
.rise{animation:rise .7s cubic-bezier(.2,.7,.2,1) both}.d1{animation-delay:.08s}.d2{animation-delay:.16s}.d3{animation-delay:.24s}.d4{animation-delay:.32s}
.auth-inp{width:100%;border:1px solid #d5dde8;border-radius:.75rem;padding:.75rem .9rem .75rem 2.6rem;font-size:.95rem;background:#f8fafc;transition:border .15s,box-shadow .15s,background .15s}
.auth-inp:focus{outline:none;background:#fff;border-color:#14a38b;box-shadow:0 0 0 4px #14a38b22}
.auth-ic{position:absolute;left:.85rem;top:50%;transform:translateY(-50%);width:18px;height:18px;color:#94a3b8}
.auth-btn{width:100%;border-radius:.75rem;padding:.8rem;font-weight:600;color:#fff;background:linear-gradient(90deg,#0b3a6e,#14a38b);background-size:200% 100%;transition:background-position .4s,transform .1s,box-shadow .2s;box-shadow:0 10px 24px -12px #0b3a6e}
.auth-btn:hover{background-position:100% 0}.auth-btn:active{transform:scale(.99)}
.chip{display:flex;align-items:center;justify-content:center;background:#fff;border-radius:.9rem;padding:.6rem .9rem;height:58px;box-shadow:0 8px 24px -14px #000}
</style>`);

function AuthShell({ appName, tagline, title, subtitle, error, children, lang = 'en', brand }: { appName: string; tagline: string; title: string; subtitle: string; error?: string; children: any; lang?: any; brand?: { mark: string; full: string; name: string } | null }) {
  return (
    <div class="grid min-h-full lg:grid-cols-[1.05fr_1fr]">
      {AUTH_CSS}
      <aside class="auth-bg relative hidden overflow-hidden p-12 text-white lg:flex lg:flex-col">
        <span class="blob" style="width:340px;height:340px;background:#14a38b;top:-80px;left:-60px"></span>
        <span class="blob" style="width:300px;height:300px;background:#2563eb;bottom:-90px;right:-40px;animation-delay:-6s"></span>
        <div class="relative flex items-center gap-3 rise">
          <span class="grid h-12 w-12 place-items-center rounded-2xl bg-white p-1.5 shadow-lg"><img src={brand?.mark ?? '/brand/logo-mark.webp'} alt="" class="h-full w-full object-contain" /></span>
          <span class="leading-tight">{brand ? <span class="block text-xl font-extrabold tracking-wide">{brand.name}</span> : <span class="block text-xl font-extrabold tracking-wide">PSGLOBAL<span class="text-[#2dd4bf]">HUB</span></span>}<span class="block text-[11px] uppercase tracking-[.2em] text-[#9cc0e3]">{t(tagline)}</span></span>
        </div>
        <div class="relative my-auto max-w-md">
          <h2 class="rise d1 text-4xl font-bold leading-tight">{t('Manage. Operate. Grow.')}<br /><span class="bg-gradient-to-r from-[#5eead4] to-[#93c5fd] bg-clip-text text-transparent">{t('In one platform.')}</span></h2>
          <p class="rise d2 mt-4 text-[15px] leading-relaxed text-[#b9cde3]">{t('Home nursing, care services and the academy — clients, staff, duties, live tracking, accounts, payroll, students and the academy website, all from one owner dashboard.')}</p>
          <div class="rise d3 mt-10 grid grid-cols-3 gap-3">
            <div class="chip"><img src="/brand/ent-dcs.webp" alt="DearCare Services" class="max-h-full w-auto" /></div>
            <div class="chip"><img src="/brand/ent-dca.webp" alt="DearCare Academy" class="max-h-full w-auto" /></div>
            <div class="chip"><img src="/brand/ent-tata.webp" alt="Tata Nursing Home" class="max-h-full w-auto" /></div>
          </div>
        </div>
        <p class="relative text-xs text-[#7f9fc0]">© {new Date().getFullYear()} {appName}. {t('Secure sign-in · data stays on your Cloudflare account.')}</p>
      </aside>
      <main class="relative flex items-center justify-center bg-white p-6 sm:p-10">
        <div class="absolute right-4 top-4"><LangSwitch app={{ lang }} /></div>
        <div class="w-full max-w-[400px]">
          <img src={brand?.full ?? '/brand/logo-full.webp'} alt={brand?.name ?? appName} class="rise mx-auto mb-8 max-h-24 w-56 object-contain lg:hidden" />
          <h1 class="rise d1 text-2xl font-bold text-slate-900">{t(title)}</h1>
          <p class="rise d1 mt-1 text-sm text-slate-500">{t(subtitle)}</p>
          {error ? <div class="rise mt-5 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700"><i data-lucide="circle-alert" class="mt-0.5 h-4 w-4 shrink-0"></i>{t(error)}</div> : null}
          <div class="rise d2 mt-7">{children}</div>
        </div>
      </main>
      <script>lucide.createIcons();</script>
    </div>
  );
}

const Field = ({ icon, children }: { icon: string; children: any }) => <div class="relative"><i data-lucide={icon} class="auth-ic"></i>{children}</div>;

function LoginForm({ login, next }: { login?: string; next?: string }) {
  return (
    <form method="post" action={next ? `/login?next=${encodeURIComponent(next)}` : '/login'} class="space-y-4" x-data="{show:false,busy:false}" {...{ '@submit': 'busy=true' }}>
      <div><label class="mb-1.5 block text-sm font-medium text-slate-700">{t('Email or mobile number')}</label>
        <Field icon="user"><input name="login" value={login ?? ''} required autofocus autocomplete="username" class="auth-inp" placeholder={t('you@example.com or 98xxxxxxxx')} /></Field></div>
      <div><label class="mb-1.5 block text-sm font-medium text-slate-700">{t('Password')}</label>
        <Field icon="lock-keyhole"><input name="password" x-bind:type="show?'text':'password'" type="password" required autocomplete="current-password" class="auth-inp !pr-11" placeholder="••••••••" />
          <button type="button" class="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-500 hover:text-slate-800" {...{ '@click': 'show=!show' }} x-text={`show?${JSON.stringify(t('Hide'))}:${JSON.stringify(t('Show'))}`}>{t('Show')}</button></Field></div>
      <label class="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" name="remember" value="1" class="h-4 w-4 rounded accent-[#14a38b]" /> {t('Keep me signed in on this device')}</label>
      <button class="auth-btn" x-bind:disabled="busy"><span x-show="!busy">{t('Sign in')}</span><span x-show="busy" x-cloak>{t('Signing in…')}</span></button>
      <p class="pt-2 text-center text-xs text-slate-400">{t('Staff, nurses, faculty and students sign in here with the login given by the office.')}</p>
      <a href="/join" class="block rounded-xl border border-teal-200 bg-teal-50 px-3 py-2.5 text-center text-sm font-medium text-teal-800 hover:bg-teal-100">{t('New nurse or caregiver? Register here')}<span class="block text-xs font-normal text-teal-700">പുതിയ നഴ്‌സ് / കെയർഗിവർ രജിസ്ട്രേഷൻ</span></a>
    </form>
  );
}

function signIn(app: any, error?: string, login?: string, brand?: any, next?: string) {
  return (
    <AuthShell brand={brand} lang={app.lang} appName={app.env.APP_NAME} tagline={app.env.APP_TAGLINE ?? 'Centralised ERP Platform'} title="Welcome back" subtitle="Sign in to your PSGlobalHub workspace." error={error}>
      <LoginForm login={login} next={next} />
    </AuthShell>
  );
}

/* Interface language: cookie for everyone, saved on the user when signed in */
r.post('/lang', async (c) => {
  const app = c.get('app');
  const f = await c.req.formData();
  const l = String(f.get('lang') ?? '');
  if (isLang(l)) {
    c.header('Set-Cookie', `ch_lang=${l}; Path=/; Max-Age=31536000; SameSite=Lax`, { append: true });
    if (app.user) await app.db.run('UPDATE users SET lang = ? WHERE id = ?', l, app.user.id);
  }
  return c.redirect(c.req.header('referer') ?? '/', 303);
});

r.get('/login', async (c) => {
  const app = c.get('app');
  if (app.user) return c.redirect(homePath(app.user.role));
  if (!(await app.db.value('SELECT id FROM users LIMIT 1'))) return c.redirect('/setup');
  return c.html(<BarePage title={t('Sign in')} appName={app.env.APP_NAME} lang={app.lang}>{signIn(app, undefined, undefined, await publicBrand(c, app), c.req.query('next'))}</BarePage>);
});

r.post('/login', async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const login = String(f.get('login') ?? '').trim();
  const key = `login:${login.toLowerCase()}|${c.req.header('cf-connecting-ip') ?? ''}`;
  const brand = await publicBrand(c, app);
  const fail = (msg: string) => c.html(<BarePage title={t('Sign in')} appName={app.env.APP_NAME} lang={app.lang}>{signIn(app, msg, login, brand, c.req.query('next'))}</BarePage>, 422);
  if (await tooManyAttempts(app.db, key)) return fail('Too many attempts. Try again in 5 minutes.');
  const u = await findByLogin(app.db, login);
  if (!u || !u.is_active || !(await verifyPassword(String(f.get('password') ?? ''), u.password_hash))) {
    await recordFailure(app.db, key);
    return fail('Wrong login or password, or the account is disabled.');
  }
  await clearFailures(app.db, key);
  // an attendance link is used every day of a duty: that phone stays signed in for longer than a month
  const punching = !!c.req.query('next')?.startsWith('/punch');
  await startSession(c, app.db, u.id, punching || !!f.get('remember'), punching ? 45 : 30);
  await app.db.run('UPDATE users SET last_login_at = ? WHERE id = ?', app.now(), u.id);
  const next = c.req.query('next');
  return c.redirect(next && next.startsWith('/') && !next.startsWith('//') ? next : homePath(u.role));
});

r.post('/logout', async (c) => {
  await endSession(c, c.get('app').db);
  return c.redirect('/login');
});

/* First run: create the owner account. Works only while there are no users. */
r.get('/setup', async (c) => {
  const app = c.get('app');
  if (await app.db.value('SELECT id FROM users LIMIT 1')) return c.redirect('/login');
  return c.html(
    <BarePage title={t('Set up')} appName={app.env.APP_NAME} lang={app.lang}>
      <AuthShell lang={app.lang} appName={app.env.APP_NAME} tagline={app.env.APP_TAGLINE ?? 'Centralised ERP Platform'} title="Create the owner account" subtitle="First-time setup. The owner sees and controls every entity and branch. This page closes once the account exists.">
        <form method="post" action="/setup" class="space-y-4" x-data="{busy:false}" {...{ '@submit': 'busy=true' }}>
          <div><label class="mb-1.5 block text-sm font-medium text-slate-700">{t('Full name')}</label><Field icon="user-round"><input name="name" required class="auth-inp" placeholder={t('Owner / MD name')} /></Field></div>
          <div><label class="mb-1.5 block text-sm font-medium text-slate-700">{t('Email')}</label><Field icon="mail"><input name="email" type="email" required class="auth-inp" placeholder="owner@company.com" /></Field></div>
          <div><label class="mb-1.5 block text-sm font-medium text-slate-700">{t('Mobile')} <span class="font-normal text-slate-400">{t('(optional, can be used to sign in)')}</span></label><Field icon="smartphone"><input name="phone" inputmode="numeric" class="auth-inp" placeholder={t('10-digit mobile')} /></Field></div>
          <div><label class="mb-1.5 block text-sm font-medium text-slate-700">{t('Password')}</label><Field icon="lock-keyhole"><input name="password" type="password" minlength={10} required class="auth-inp" placeholder={t('At least 10 characters')} /></Field></div>
          <button class="auth-btn" x-bind:disabled="busy">{t('Create owner account')}</button>
        </form>
      </AuthShell>
    </BarePage>,
  );
});

r.post('/setup', async (c) => {
  const app = c.get('app');
  if (await app.db.value('SELECT id FROM users LIMIT 1')) return c.redirect('/login');
  const f = await form(c);
  const pw = String(f.get('password') ?? '');
  if (pw.length < 10 || !str(f.get('email')) || !str(f.get('name'))) return c.redirect('/setup');
  const id = await app.db.insert('users', {
    name: str(f.get('name')), email: String(f.get('email')).toLowerCase().trim(), phone: phone10(f.get('phone')) || null,
    password_hash: await hashPassword(pw), role: 'owner', is_active: 1,
  });
  await startSession(c, app.db, id, false);
  return c.redirect('/');
});

r.get('/password', auth, async (c) => {
  const app = c.get('app');
  const first = !!app.user!.must_change_pw;
  const body = (
    <form method="post" action="/password" class="card mx-auto max-w-md space-y-4 p-5">
      <h1 class="text-lg font-semibold">{first ? t('Welcome — set your password') : 'Change password'}</h1>
      {first ? <p class="text-sm text-slate-600">{t('Choose your own password. Next time, sign in with your mobile number and this password — in the app or the browser.')}</p>
        : <div><label class="mb-1 block text-sm">Current password</label><input type="password" name="current" required class="inp" /></div>}
      <div><label class="mb-1 block text-sm">New password (min 8 characters)</label><input type="password" name="password" required minlength={8} class="inp" /></div>
      <div><label class="mb-1 block text-sm">Repeat new password</label><input type="password" name="confirm" required class="inp" /></div>
      <button class="btn btn-p">Save password</button>
    </form>
  );
  return ['nurse', 'staff', 'field_coordinator', 'student', 'faculty', 'client'].includes(app.user!.role) ? mobile(app, 'Change password', body) : page(app, 'Change password', body);
});

r.post('/password', auth, async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const u = await app.db.first('SELECT * FROM users WHERE id = ?', app.user!.id);
  const pw = String(f.get('password') ?? '');
  const first = !!u.must_change_pw;
  if (!first && !(await verifyPassword(String(f.get('current') ?? ''), u.password_hash))) return app.back({ errors: ['Current password is wrong.'] });
  if (pw.length < 8 || pw !== f.get('confirm')) return app.back({ errors: ['New passwords must match and be at least 8 characters.'] });
  await app.db.run('UPDATE users SET password_hash = ?, api_token_hash = NULL, must_change_pw = 0 WHERE id = ?', await hashPassword(pw), u.id);
  // sign out other devices
  const token = getCookie(c, 'ch_sess');
  await app.db.run('DELETE FROM sessions WHERE user_id = ? AND id != ?', u.id, token ? await sha256(token) : '');
  if (first) return app.back({ ok: 'Password saved. Install the app and sign in with your mobile number and this password.' }, '/get-app?welcome=1');
  return app.back({ ok: 'Password changed. Other devices were signed out.' }, homePath(u.role));
});

/* Workspace (entity) and branch switcher in the top bar. Each entity keeps separate books, so switching opens the other set. */
async function setWorkspace(app: any, c: any, entityId: number | null, branchId: number | null) {
  const a = app.access;
  const ent = a.allEntities.find((e: any) => e.id === entityId) ?? a.workspace;
  const br = branchId && a.allBranches.some((b: any) => b.id === branchId && (!ent || b.entity_id === ent.id)) ? branchId : null;
  await app.db.run('UPDATE sessions SET scope_entity_id = ?, scope_branch_id = ? WHERE id = ?', ent?.id ?? null, br, app.sessionId);
  if (ent) c.header('Set-Cookie', `ch_ws=${ent.id}; Path=/; Max-Age=31536000; SameSite=Lax; HttpOnly${new URL(c.req.url).protocol === 'https:' ? '; Secure' : ''}`);
}

r.post('/scope', auth, async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const e = Number(f.get('entity_id')) || null;
  const b = Number(f.get('branch_id')) || null;
  const changed = e && e !== app.access.workspace?.id;
  await setWorkspace(app, c, e, changed ? null : b);
  // a different entity: start on its dashboard (the page you were on belongs to the other entity's books)
  const back = c.req.header('referer') ?? '/';
  return c.redirect(changed ? '/' : back);
});

/** Open a page in another workspace: /workspace/2?to=/m/staff/15 */
r.get('/workspace/:id', auth, async (c) => {
  const app = c.get('app');
  await setWorkspace(app, c, Number(c.req.param('id')), null);
  const to = c.req.query('to') ?? '/';
  return c.redirect(to.startsWith('/') && !to.startsWith('//') ? to : '/');
});

export default r;
