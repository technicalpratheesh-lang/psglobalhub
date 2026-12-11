// Sign in / out, first-run setup, password change, entity/branch switcher.
import { router, auth, form, str } from './_shared';
import { BarePage } from '../views/layout';
import { page, mobile } from '../lib/render';
import { clearFailures, endSession, findByLogin, hashPassword, homePath, recordFailure, startSession, tooManyAttempts, verifyPassword } from '../lib/auth';
import { phone10 } from '../lib/util';
import { getCookie } from 'hono/cookie';
import { sha256 } from '../lib/util';

const r = router();

function LoginCard({ appName, error, login, children }: { appName: string; error?: string; login?: string; children?: any }) {
  return (
    <div class="flex min-h-full items-center justify-center bg-gradient-to-br from-teal-700 via-teal-800 to-slate-900 p-4">
      <div class="w-full max-w-sm rounded-2xl bg-white p-7 shadow-2xl">
        <div class="mb-6 text-center">
          <div class="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-xl bg-teal-600 text-xl font-bold text-white">C</div>
          <h1 class="text-lg font-semibold text-slate-800">{appName}</h1>
          <p class="text-sm text-slate-500">Tata Home Nursing · DearCare Services · DearCare Academy</p>
        </div>
        {error ? <div class="mb-4 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</div> : null}
        {children ?? (
          <form method="post" action="/login" class="space-y-4">
            <div><label class="mb-1 block text-sm font-medium text-slate-700">Email or mobile number</label>
              <input name="login" value={login ?? ''} required autofocus autocomplete="username" class="w-full rounded-lg border border-slate-300 px-3 py-2.5" /></div>
            <div><label class="mb-1 block text-sm font-medium text-slate-700">Password</label>
              <input name="password" type="password" required autocomplete="current-password" class="w-full rounded-lg border border-slate-300 px-3 py-2.5" /></div>
            <label class="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" name="remember" value="1" /> Keep me signed in on this device</label>
            <button class="w-full rounded-lg bg-teal-700 py-2.5 font-medium text-white hover:bg-teal-800">Sign in</button>
          </form>
        )}
        <p class="mt-6 text-center text-xs text-slate-400"><a class="underline" href="/verify">Verify a DearCare Academy certificate</a></p>
      </div>
    </div>
  );
}

r.get('/login', async (c) => {
  const app = c.get('app');
  if (app.user) return c.redirect(homePath(app.user.role));
  if (!(await app.db.value('SELECT id FROM users LIMIT 1'))) return c.redirect('/setup');
  return c.html(<BarePage title="Sign in" appName={app.env.APP_NAME}><LoginCard appName={app.env.APP_NAME} /></BarePage>);
});

r.post('/login', async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const login = String(f.get('login') ?? '').trim();
  const key = `login:${login.toLowerCase()}|${c.req.header('cf-connecting-ip') ?? ''}`;
  const fail = (msg: string) => c.html(<BarePage title="Sign in" appName={app.env.APP_NAME}><LoginCard appName={app.env.APP_NAME} error={msg} login={login} /></BarePage>, 422);
  if (await tooManyAttempts(app.db, key)) return fail('Too many attempts. Try again in 5 minutes.');
  const u = await findByLogin(app.db, login);
  if (!u || !u.is_active || !(await verifyPassword(String(f.get('password') ?? ''), u.password_hash))) {
    await recordFailure(app.db, key);
    return fail('Wrong login or password, or the account is disabled.');
  }
  await clearFailures(app.db, key);
  await startSession(c, app.db, u.id, !!f.get('remember'));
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
    <BarePage title="Set up" appName={app.env.APP_NAME}>
      <LoginCard appName={app.env.APP_NAME}>
        <form method="post" action="/setup" class="space-y-3">
          <p class="text-sm text-slate-600">First-time setup: create the <b>owner</b> login. This page disappears once an account exists.</p>
          <input name="name" required placeholder="Your name" class="inp" />
          <input name="email" type="email" required placeholder="Email" class="inp" />
          <input name="phone" placeholder="Mobile (optional)" class="inp" />
          <input name="password" type="password" minlength={10} required placeholder="Password (min 10 characters)" class="inp" />
          <button class="w-full rounded-lg bg-teal-700 py-2.5 font-medium text-white">Create owner account</button>
        </form>
      </LoginCard>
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
  const body = (
    <form method="post" action="/password" class="card mx-auto max-w-md space-y-4 p-5">
      <h1 class="text-lg font-semibold">Change password</h1>
      <div><label class="mb-1 block text-sm">Current password</label><input type="password" name="current" required class="inp" /></div>
      <div><label class="mb-1 block text-sm">New password (min 8 characters)</label><input type="password" name="password" required minlength={8} class="inp" /></div>
      <div><label class="mb-1 block text-sm">Repeat new password</label><input type="password" name="confirm" required class="inp" /></div>
      <button class="btn btn-p">Save password</button>
    </form>
  );
  return ['nurse', 'field_coordinator', 'student', 'faculty'].includes(app.user!.role) ? mobile(app, 'Change password', body) : page(app, 'Change password', body);
});

r.post('/password', auth, async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const u = await app.db.first('SELECT * FROM users WHERE id = ?', app.user!.id);
  const pw = String(f.get('password') ?? '');
  if (!(await verifyPassword(String(f.get('current') ?? ''), u.password_hash))) return app.back({ errors: ['Current password is wrong.'] });
  if (pw.length < 8 || pw !== f.get('confirm')) return app.back({ errors: ['New passwords must match and be at least 8 characters.'] });
  await app.db.run('UPDATE users SET password_hash = ?, api_token_hash = NULL WHERE id = ?', await hashPassword(pw), u.id);
  // sign out other devices
  const token = getCookie(c, 'ch_sess');
  await app.db.run('DELETE FROM sessions WHERE user_id = ? AND id != ?', u.id, token ? await sha256(token) : '');
  return app.back({ ok: 'Password changed. Other devices were signed out.' }, homePath(u.role));
});

/* Entity / branch switcher in the top bar */
r.post('/scope', auth, async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const e = Number(f.get('entity_id')) || null;
  const b = Number(f.get('branch_id')) || null;
  await app.db.run('UPDATE sessions SET scope_entity_id = ?, scope_branch_id = ? WHERE id = ?', e, b, app.sessionId);
  return c.redirect(c.req.header('referer') ?? '/');
});

export default r;
