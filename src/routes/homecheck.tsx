// Home checks (admin / manager): send a client to a verified field staff member, verify the visit, then assign a nurse.
// Field staff verification lives on the same page (tab "Field staff").
import { router, auth, form, notFound, forbid } from './_shared';
import { page } from '../lib/render';
import { UserError } from '../lib/app';
import { SERVICE_TYPES } from '../lib/config';
import { addDays, dmy, today } from '../lib/util';
import { Badge, Card, Empty } from '../views/ui';
import * as HC from '../services/homecheck';
import { t } from '../i18n';

const r = router();
const guard = (app: any) => { if (!HC.isManager(app) || !app.can('care')) throw forbid('Only an admin or manager can open home checks.'); };

r.get('/home-checks', auth, async (c) => {
  const app = c.get('app');
  guard(app);
  const tab = ['verify', 'open', 'done', 'new', 'staff'].includes(c.req.query('tab') ?? '') ? c.req.query('tab')! : 'verify';
  const s = app.access.scope('h');
  const sc = app.access.scope('t');
  const [checks, fs, fresh, counts] = await Promise.all([
    tab === 'new' || tab === 'staff' ? Promise.resolve([]) : app.db.all<any>(`SELECT h.*, c.name AS client_name, c.client_code, c.location, c.phone AS client_phone, c.service_type, u.name AS staff_name, a.ref_no, a.geo_flag, a.distance_m
      FROM home_checks h JOIN clients c ON c.id = h.client_id JOIN users u ON u.id = h.assigned_user_id LEFT JOIN care_assessments a ON a.id = h.assessment_id
      WHERE ${s.sql} AND h.status IN (${tab === 'verify' ? `'submitted'` : tab === 'open' ? `'assigned','sent_back'` : `'verified','cancelled'`}) ORDER BY h.id DESC LIMIT 200`, ...s.params),
    HC.fieldStaff(app),
    tab === 'new' ? app.db.all<any>(`SELECT t.id, t.name, t.client_code, t.location, t.phone, t.service_type, t.status, t.created_at FROM clients t
      WHERE ${sc.sql} AND t.home_checked_at IS NULL AND t.status IN ('prospect','active')
      AND NOT EXISTS (SELECT 1 FROM home_checks h WHERE h.client_id = t.id AND h.status IN ('assigned','sent_back','submitted')) ORDER BY t.id DESC LIMIT 100`, ...sc.params) : Promise.resolve([]),
    app.db.first<any>(`SELECT SUM(h.status = 'submitted') AS verify, SUM(h.status IN ('assigned','sent_back')) AS open FROM home_checks h WHERE ${s.sql}`, ...s.params),
  ]);
  const verified = fs.filter((x) => x.field_verified_at);
  const tabs: [string, string, number | null][] = [['verify', 'To verify', Number(counts?.verify ?? 0)], ['open', 'With field staff', Number(counts?.open ?? 0)], ['new', 'Send for a home check', null], ['done', 'Done', null], ['staff', 'Field staff', fs.length]];
  const AssignForm = ({ clientId }: { clientId?: number }) => verified.length ? (
    <form method="post" action="/home-checks" class="flex flex-wrap items-end gap-2">
      {clientId ? <input type="hidden" name="client_id" value={clientId} /> : null}
      <select name="user_id" required class="inp !w-auto !py-1 text-sm"><option value="">{t('Field staff')}…</option>{verified.map((f) => <option value={f.id}>{f.name}{Number(f.open_checks) ? ` (${f.open_checks} ${t('open')})` : ''}</option>)}</select>
      <input type="date" name="due_on" value={addDays(today(), 2)} min={today()} class="inp !w-auto !py-1 text-sm" />
      <input name="instructions" placeholder={t('Note for the visit (optional)')} class="inp !w-56 !py-1 text-sm" maxlength={300} />
      <button class="btn btn-p !py-1 text-sm">{t('Send')}</button>
    </form>) : <a href="/home-checks?tab=staff" class="text-sm text-amber-700">{t('Verify a field staff member first')} →</a>;
  return page(app, 'Home checks', (
    <div class="space-y-4">
      <p class="text-sm text-slate-600">{t('Send new clients to a verified field staff member. They visit the home and fill the care assessment with GPS; you verify it, then assign a nurse.')}</p>
      <div class="flex flex-wrap gap-2">{tabs.map(([k, l, n]) => <a href={`?tab=${k}`} class={`btn ${tab === k ? 'btn-p' : 'btn-g'}`}>{t(l)}{n ? <span class="ml-1 rounded-full bg-white/30 px-1.5 text-xs">{n}</span> : null}</a>)}</div>
      {tab === 'staff' ? (
        <div class="grid gap-3 lg:grid-cols-2">
          {fs.length ? fs.map((f) => {
            const v = JSON.parse(f.field_verify_json || '{}');
            return <form method="post" action={`/field-staff/${f.id}/verify`} class="card space-y-2 p-4 text-sm">
              <div class="flex items-center gap-2"><b>{f.name}</b><span class="text-xs text-slate-500">{f.phone}</span><span class="ml-auto">{f.field_verified_at ? <Badge v="verified" tone="green" /> : <Badge v="not verified" tone="amber" />}</span></div>
              {f.field_verified_at ? <div class="text-xs text-slate-500">{t('Verified')} {dmy(f.field_verified_at, true)}{f.verified_by_name ? ` · ${f.verified_by_name}` : ''} · {f.done_checks} {t('home checks done')}</div> : null}
              {HC.FIELD_CHECKS.map(([k, l, must]) => <label class="flex items-center gap-2"><input type="checkbox" name="check" value={k} checked={(v.ticked ?? []).includes(k)} class="h-4 w-4 accent-teal-600" />{t(l)}{must ? <span class="text-rose-600">*</span> : null}</label>)}
              <input name="note" value={v.note ?? ''} placeholder={t('Note (optional)')} class="inp" maxlength={300} />
              <div class="flex gap-2"><button class="btn btn-p">{t('Save check')}</button>{f.field_verified_at ? <button formaction={`/field-staff/${f.id}/unverify`} class="btn btn-g text-rose-700">{t('Remove verification')}</button> : null}</div>
            </form>;
          }) : <div class="card p-6 text-sm text-slate-500">{t('No field staff logins in this business yet. Add a user with the role Field coordinator (Users & roles), or give an existing login that role here.')}</div>}
        </div>
      ) : tab === 'new' ? (
        <Card title="Clients without a home check" icon="house" cls="overflow-x-auto">
          <table class="tbl w-full text-sm"><tbody>{fresh.length ? fresh.map((x) => <tr><td><a class="font-medium text-teal-700" href={`/m/clients/${x.id}`}>{x.name}</a><div class="text-xs text-slate-500">{x.client_code} · {x.location ?? '—'} · {t(SERVICE_TYPES[x.service_type] ?? '—')}</div></td><td><AssignForm clientId={x.id} /></td></tr>) : <Empty cols={2} text="Every client has a home check." />}</tbody></table>
        </Card>
      ) : (
        <div class="space-y-3">
          {checks.length ? checks.map((h) => (
            <div class="card p-4 text-sm">
              <div class="flex flex-wrap items-center gap-2"><a class="font-semibold text-teal-700" href={`/m/clients/${h.client_id}`}>{h.client_name}</a><span class="text-xs text-slate-500">{h.client_code} · {h.location ?? '—'}</span><span class="ml-auto"><Badge v={h.status} /></span></div>
              <div class="mt-1 text-xs text-slate-600">{t('Field staff')}: <b>{h.staff_name}</b>{h.due_on ? ` · ${t('due')} ${dmy(h.due_on)}` : ''}{h.instructions ? ` · ${h.instructions}` : ''}</div>
              {h.verify_note ? <div class="mt-1 text-xs text-amber-800">{t('Note')}: {h.verify_note}</div> : null}
              {h.assessment_id ? <div class="mt-2 flex flex-wrap items-center gap-2"><a class="btn btn-g !py-1 text-sm" href={`/care/assess/${h.assessment_id}`} target="_blank">{t('Open assessment')} {h.ref_no}</a>
                {h.distance_m != null ? <span class={`text-xs ${h.geo_flag ? 'text-rose-700' : 'text-emerald-700'}`}>{h.distance_m} m {t('from the client\'s home')}{h.geo_flag ? ` · ${t('outside the expected area')}` : ''}</span> : <span class="text-xs text-amber-700">{t('No location recorded')}</span>}</div> : null}
              {h.status === 'submitted' ? (
                <form method="post" action={`/home-checks/${h.id}/decide`} class="mt-3 flex flex-wrap items-end gap-2">
                  <input name="note" placeholder={t('Note (needed to send back)')} class="inp !w-64 !py-1" maxlength={300} />
                  <button name="decision" value="verify" class="btn btn-p !py-1">{t('Verify')}</button>
                  <button name="decision" value="back" class="btn btn-g !py-1">{t('Send back')}</button>
                </form>) : null}
              {h.status === 'verified' ? <a class="btn btn-p mt-3 !py-1 text-sm" href={`/m/duties/new?client_id=${h.client_id}`}>{t('Assign a nurse (new duty)')}</a> : null}
              {['assigned', 'sent_back'].includes(h.status) ? <form method="post" action={`/home-checks/${h.id}/cancel`} class="mt-2" data-confirm={t('Cancel this home check?')}><button class="text-xs text-rose-700">{t('Cancel')}</button></form> : null}
            </div>
          )) : <div class="card p-6 text-center text-sm text-slate-500">{t('Nothing here.')}</div>}
        </div>
      )}
    </div>
  ));
});

r.post('/home-checks', auth, async (c) => {
  const app = c.get('app'); guard(app);
  const f = await form(c);
  await HC.assign(app, Number(f.get('client_id')), Number(f.get('user_id')), String(f.get('due_on') ?? '') || null, String(f.get('instructions') ?? '').trim().slice(0, 300) || null);
  return app.back({ ok: 'Sent. The field staff member sees it on their app.' }, '/home-checks?tab=open');
});
async function load(app: any, id: string) {
  const s = app.access.scope('h');
  const h = await app.db.first(`SELECT h.* FROM home_checks h WHERE ${s.sql} AND h.id = ?`, ...s.params, Number(id));
  if (!h) throw notFound();
  return h;
}
r.post('/home-checks/:id{[0-9]+}/decide', auth, async (c) => {
  const app = c.get('app'); guard(app);
  const h = await load(app, c.req.param('id'));
  const f = await form(c);
  const ok = f.get('decision') === 'verify';
  await HC.decide(app, h, ok, String(f.get('note') ?? '').trim().slice(0, 300) || null);
  return app.back({ ok: ok ? 'Verified. You can now assign a nurse.' : 'Sent back to the field staff member.' }, ok ? '/home-checks?tab=done' : '/home-checks?tab=open');
});
r.post('/home-checks/:id{[0-9]+}/cancel', auth, async (c) => {
  const app = c.get('app'); guard(app);
  const h = await load(app, c.req.param('id'));
  if (!['assigned', 'sent_back'].includes(h.status)) throw new UserError('Only an open home check can be cancelled.');
  await app.patch('home_checks', h.id, { status: 'cancelled' }, h);
  return app.back({ ok: 'Cancelled.' }, '/home-checks?tab=open');
});
r.post('/field-staff/:id{[0-9]+}/verify', auth, async (c) => {
  const app = c.get('app'); guard(app);
  const f = await form(c);
  const res = await HC.verifyFieldStaff(app, Number(c.req.param('id')), f.getAll('check').map(String), String(f.get('note') ?? '').trim().slice(0, 300) || null);
  return app.back(res.verified ? { ok: 'Field staff member verified — clients can now be sent to them.' } : { errors: [`Saved, but not verified yet. Still needed: ${res.missing.join(', ')}.`] }, '/home-checks?tab=staff');
});
r.post('/field-staff/:id{[0-9]+}/unverify', auth, async (c) => {
  const app = c.get('app'); guard(app);
  const u = (await HC.fieldStaff(app)).find((x) => x.id === Number(c.req.param('id')));
  if (!u) throw notFound();
  await app.db.run('UPDATE users SET field_verified_at = NULL, field_verified_by = NULL WHERE id = ?', u.id);
  await app.audit('field_staff_unverified', 'users', u.id, null, null, app.access.workspace?.id ?? null);
  return app.back({ ok: 'Verification removed. No new clients can be sent to them.' }, '/home-checks?tab=staff');
});

export default r;
