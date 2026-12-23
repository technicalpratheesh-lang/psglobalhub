import { TEST_DOMAIN, listTestUsers } from '../services/testusers';
// Owner only: the error & warning log, and removing test logins.
import { router, role, form, notFound } from './_shared';
import { page } from '../lib/render';
import { t } from '../i18n';
import { ROLES } from '../lib/config';
import { UserError } from '../lib/app';
import { hashPassword } from '../lib/auth';
import { ago, dmy, uuid } from '../lib/util';
import { Badge, Card } from '../views/ui';
import { runChecks } from '../services/issues';

const r = router();

r.get('/issues', role('owner'), async (c) => {
  const app = c.get('app');
  await runChecks(app);
  const status = ['open', 'fixed', 'all'].includes(c.req.query('status') ?? '') ? c.req.query('status')! : 'open';
  const kind = ['error', 'warning'].includes(c.req.query('kind') ?? '') ? c.req.query('kind')! : '';
  const where = ['1=1'], params: any[] = [];
  if (status !== 'all') { where.push('i.status = ?'); params.push(status); }
  if (kind) { where.push('i.kind = ?'); params.push(kind); }
  const [rows, counts] = await Promise.all([
    app.db.all<any>(`SELECT i.*, u.name AS user_name, u.role AS user_role, u.phone AS user_phone, b.name AS branch_name, st.staff_code, f.name AS fixed_by_name
      FROM issue_log i LEFT JOIN users u ON u.id = i.user_id LEFT JOIN branches b ON b.id = u.branch_id LEFT JOIN staff_members st ON st.user_id = u.id LEFT JOIN users f ON f.id = i.fixed_by
      WHERE ${where.join(' AND ')} ORDER BY i.last_at DESC, i.id DESC LIMIT 300`, ...params),
    app.db.all<any>(`SELECT status, COUNT(*) AS n FROM issue_log GROUP BY status`),
  ]);
  const n = Object.fromEntries(counts.map((x) => [x.status, x.n]));
  const link = (s: string, k: string) => `/issues?status=${s}${k ? `&kind=${k}` : ''}`;
  return page(app, 'Errors & warnings', (
    <div class="mx-auto max-w-5xl space-y-3">
      <div><h1 class="text-xl font-bold">{t('Errors & warnings')}</h1>
        <p class="text-sm text-slate-500">{t('Problems met while entering data, and duplicates found in the records. "Live" is still there; "Fixed" is sorted out.')}</p></div>
      <div class="flex flex-wrap gap-2">
        {[['open', `${t('Live')} (${n.open ?? 0})`], ['fixed', `${t('Fixed')} (${n.fixed ?? 0})`], ['all', t('All')]].map(([k, l]) => <a href={link(k, kind)} class={`chip ${status === k ? 'on' : ''}`}>{l}</a>)}
        <span class="mx-1 border-l border-slate-200"></span>
        {[['', t('Errors and warnings')], ['error', t('Errors')], ['warning', t('Warnings')]].map(([k, l]) => <a href={link(status, k)} class={`chip ${kind === k ? 'on' : ''}`}>{l}</a>)}
      </div>
      {!rows.length ? <div class="card p-8 text-center text-slate-500">{t('Nothing here.')}</div> : null}
      {rows.map((x) => (
        <div class="card p-3" id={`i${x.id}`}>
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <Badge v={x.kind} tone={x.kind === 'error' ? 'red' : 'amber'} />
            <Badge v={x.status === 'open' ? 'Live' : 'Fixed'} tone={x.status === 'open' ? 'red' : 'green'} />
            <span class="text-slate-500">{x.source === 'check' ? t('Found in records') : x.source === 'crash' ? t('Page failed') : t('While entering')}{x.hits > 1 ? ` · × ${x.hits}` : ''} · {ago(x.last_at)}</span>
          </div>
          <div class="mt-1 break-words text-sm font-medium">{x.message}</div>
          {x.detail ? <div class="mt-1 break-words text-xs text-slate-600">{x.source === 'check' ? `${t('Details')}: ` : ''}{x.detail}</div> : null}
          {x.user_name ? <div class="mt-1 text-xs text-slate-600">{t('Entered by')}: <b>{x.user_name}</b> · {t(ROLES[x.user_role] ?? x.user_role)}{x.user_phone ? ` · ${x.user_phone}` : ''}{x.staff_code ? ` · ${x.staff_code}` : ''}{x.branch_name ? ` · ${x.branch_name}` : ''}</div> : null}
          <div class="mt-1 text-xs text-slate-400">{t('First seen')} {dmy(x.first_at, true)}{x.status === 'fixed' ? ` · ${t('Fixed')} ${dmy(x.fixed_at, true)}${x.fixed_by_name ? ` (${x.fixed_by_name})` : ''}${x.note ? ` — ${x.note}` : ''}` : ''}</div>
          <div class="mt-2 flex flex-wrap items-center gap-2">
            {x.path && x.path.startsWith('/') && x.source === 'check' ? <a href={x.path} class="btn btn-g !py-1 text-xs">{t('Open to fix')}</a> : x.path ? <span class="font-mono text-[11px] text-slate-400">{x.path}</span> : null}
            {x.source !== 'check' ? (
              <form method="post" action={`/issues/${x.id}/${x.status === 'open' ? 'fixed' : 'reopen'}`} class="ml-auto flex gap-2">
                {x.status === 'open' ? <input name="note" class="inp !w-40 !py-1 text-xs" maxlength={200} placeholder={t('What was done')} /> : null}
                <button class={`btn !py-1 text-xs ${x.status === 'open' ? 'btn-p' : 'btn-g'}`}>{x.status === 'open' ? t('Mark fixed') : t('Reopen')}</button>
              </form>
            ) : x.status === 'open' ? <span class="ml-auto text-[11px] text-slate-400">{t('Turns to Fixed once the records are corrected')}</span> : null}
          </div>
        </div>
      ))}
    </div>
  ));
});

r.post('/issues/:id/:d{fixed|reopen}', role('owner'), async (c) => {
  const app = c.get('app');
  const x = await app.db.first<any>(`SELECT id FROM issue_log WHERE id = ? AND source != 'check'`, Number(c.req.param('id')));
  if (!x) throw notFound();
  if (c.req.param('d') === 'fixed') await app.db.run(`UPDATE issue_log SET status = 'fixed', fixed_at = CURRENT_TIMESTAMP, fixed_by = ?, note = ? WHERE id = ?`, app.user!.id, String((await form(c)).get('note') ?? '').trim().slice(0, 200) || null, x.id);
  else await app.db.run(`UPDATE issue_log SET status = 'open', fixed_at = NULL, fixed_by = NULL, note = NULL WHERE id = ?`, x.id);
  return app.back({ ok: 'Saved.' }, '/issues');
});

/* ---------- test logins ---------- */
const looksTest = (u: any) => /@(demo|test|example)\.|\.test$/i.test(u.email ?? '') || /^900000\d{4}$/.test(u.phone ?? '') || /\b(test|testing|demo|dummy|sample)\b/i.test(u.name ?? '');

r.get('/settings/test-users', role('owner'), async (c) => {
  const app = c.get('app');
  const users = await app.db.all<any>(`SELECT u.id, u.name, u.email, u.phone, u.role, u.is_active, u.last_login_at FROM users u WHERE u.removed_at IS NULL AND u.role != 'owner' AND u.id != ? AND COALESCE(lower(u.email), '') NOT LIKE ? ORDER BY u.name`, app.user!.id, `%${TEST_DOMAIN}%`);
  // logins made on the Test users page are removed there, with their test clients and duties
  const made = (await listTestUsers(app)).filter((u) => u.is_active).length;
  const test = users.filter(looksTest), rest = users.filter((u) => !looksTest(u));
  const Row = ({ u, on }: { u: any; on: boolean }) => (
    <label class="flex items-center gap-3 border-t border-slate-100 px-4 py-2 text-sm"><input type="checkbox" name="id" value={String(u.id)} checked={on} class="h-4 w-4 shrink-0" />
      <span class="min-w-0"><b>{u.name}</b> <span class="text-xs text-slate-500">({t(ROLES[u.role] ?? u.role)})</span><span class="block break-words text-xs text-slate-500">{[u.email, u.phone].filter(Boolean).join(' · ')} · {u.last_login_at ? `${t('Last login')} ${dmy(u.last_login_at, true)}` : t('Never signed in')}</span></span></label>
  );
  return page(app, 'Remove test users', (
    <div class="space-y-3">
    {made ? <form method="post" action="/test-users/remove" class="card mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 p-4" data-confirm={t('Remove all test users and their test clients, duties and students?')} data-danger="1"><span class="text-sm">{t('Test users made on the Test users page')}: <b>{made}</b></span><button class="btn btn-d">{t('Remove all test users')}</button></form> : null}
    <form method="post" action="/settings/test-users" class="mx-auto max-w-3xl space-y-3" data-confirm={t('Remove the ticked logins? This cannot be undone.')}>
      <div><h1 class="text-xl font-bold">{t('Remove test users')}</h1>
        <p class="text-sm text-slate-500">{t('Ticked logins are removed and can no longer sign in. Their names stay on old records. Clients, duties and money entries are not deleted.')}</p></div>
      <Card title={`${t('Look like test users')} (${test.length})`} icon="flask-conical">
        {test.length ? test.map((u) => <Row u={u} on />) : <p class="px-4 pb-3 text-sm text-slate-500">{t('None found.')}</p>}
      </Card>
      {rest.length ? <details class="card"><summary class="cursor-pointer px-4 py-3 font-medium">{t('All other users')} ({rest.length})</summary>{rest.map((u) => <Row u={u} on={false} />)}</details> : null}
      <div class="card flex flex-wrap items-end gap-3 p-4">
        <label class="text-sm font-medium">{t('Type REMOVE to confirm')}<input name="confirm" required autocomplete="off" class="inp mt-1 !w-48" /></label>
        <button class="btn btn-d">{t('Remove ticked users')}</button>
      </div>
    </form>
    </div>
  ));
});

r.post('/settings/test-users', role('owner'), async (c) => {
  const app = c.get('app');
  const f = await form(c);
  if (String(f.get('confirm') ?? '').trim().toUpperCase() !== 'REMOVE') throw new UserError('Type REMOVE in the box to confirm.');
  const ids = f.getAll('id').map(Number).filter(Boolean);
  if (!ids.length) throw new UserError('Tick at least one user.');
  let done = 0;
  for (const id of ids) {
    const u = await app.db.first<any>(`SELECT * FROM users WHERE id = ? AND role != 'owner' AND id != ? AND removed_at IS NULL`, id, app.user!.id);
    if (!u) continue;
    const used = u.last_login_at || (await app.db.value(`SELECT id FROM audit_logs WHERE user_id = ? LIMIT 1`, id));
    let deleted = false;
    // a login that was never used and is not referred to anywhere goes completely
    if (!used) deleted = await app.db.run('DELETE FROM users WHERE id = ?', id).then(() => true, () => false);
    if (!deleted) {
      await app.db.run('DELETE FROM sessions WHERE user_id = ?', id);
      await app.db.run(`UPDATE users SET is_active = 0, removed_at = ?, email = NULL, phone = NULL, api_token_hash = NULL, password_hash = ? WHERE id = ?`, app.now(), await hashPassword(uuid()), id);
    }
    await app.audit('deleted', 'users', id, { name: u.name, role: u.role, email: u.email, phone: u.phone }, null);
    done++;
  }
  return app.back({ ok: `${done} login(s) removed.` }, '/settings/test-users');
});

export default r;
