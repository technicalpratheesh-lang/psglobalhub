// Home checks (admin / manager): send a client to a verified field staff member, verify the visit, then assign a nurse.
// Field staff verification lives on the same page (tab "Field & office staff").
import { router, auth, form, notFound, forbid } from './_shared';
import { page } from '../lib/render';
import { UserError } from '../lib/app';
import { ROLES, SERVICE_TYPES } from '../lib/config';
import { addDays, dmy, today } from '../lib/util';
import { Badge } from '../views/ui';
import * as HC from '../services/homecheck';
import { t } from '../i18n';

const r = router();
const guard = (app: any) => { if (!HC.isManager(app) || !app.can('care')) throw forbid('Only an admin or manager can open home checks.'); };

r.get('/home-checks', auth, async (c) => {
  const app = c.get('app');
  guard(app);
  const tab = ['verify', 'open', 'done', 'new', 'staff'].includes(c.req.query('tab') ?? '') ? c.req.query('tab')! : 'new';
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
  const pick = Number(c.req.query('client_id') ?? 0); // came from a client's page: that one is ticked and listed first
  if (pick) fresh.sort((a, b) => Number(b.id === pick) - Number(a.id === pick));
  const tabs: [string, string, number | null][] = [['new', 'Send for a home check', null], ['open', 'With field staff', Number(counts?.open ?? 0)], ['verify', 'To verify', Number(counts?.verify ?? 0)], ['done', 'Done', null]];
  const Tab = ({ k, l, n, cls = '' }: { k: string; l: string; n: number | null; cls?: string }) => <a href={`?tab=${k}`} class={`btn whitespace-nowrap ${tab === k ? 'btn-p' : 'btn-g'} ${cls}`}>{t(l)}{n ? <span class={`ml-1 rounded-full px-1.5 text-xs ${k === 'verify' ? 'bg-amber-400 text-amber-950' : 'bg-white/30'}`}>{n}</span> : null}</a>;
  const groups: [string, any[]][] = [['Field coordinators', fs.filter((x) => x.role === 'field_coordinator')], ['Office staff', fs.filter((x) => x.role !== 'field_coordinator')]];
  return page(app, 'Home checks', (
    <div class="space-y-4">
      <p class="text-sm text-slate-600">{t('Send a field coordinator or office staff member to new clients. They visit the home and fill the care assessment with GPS; you verify it, then assign a nurse.')}</p>
      <div class="flex flex-wrap items-center gap-2">{tabs.map(([k, l, n]) => <Tab k={k} l={l} n={n} />)}<Tab k="staff" l="Field & office staff" n={fs.length} cls="ml-auto" /></div>
      {tab === 'staff' ? (
        <div class="grid gap-3 lg:grid-cols-2">
          {fs.length ? fs.map((f) => {
            const v = JSON.parse(f.field_verify_json || '{}');
            return <form method="post" action={`/field-staff/${f.id}/verify`} class="card space-y-2 p-4 text-sm">
              <div class="flex items-center gap-2"><b>{f.name}</b><span class="text-xs text-slate-500">{t(ROLES[f.role] ?? '')} {f.phone}</span><span class="ml-auto">{f.field_verified_at ? <Badge v="verified" tone="green" /> : <Badge v="not verified" tone="amber" />}</span></div>
              {f.field_verified_at ? <div class="text-xs text-slate-500">{t('Verified')} {dmy(f.field_verified_at, true)}{f.verified_by_name ? ` · ${f.verified_by_name}` : ''} · {f.done_checks} {t('home checks done')}</div> : null}
              {HC.FIELD_CHECKS.map(([k, l, must]) => <label class="flex items-center gap-2"><input type="checkbox" name="check" value={k} checked={(v.ticked ?? []).includes(k)} class="h-4 w-4 accent-teal-600" />{t(l)}{must ? <span class="text-rose-600">*</span> : null}</label>)}
              <input name="note" value={v.note ?? ''} placeholder={t('Note (optional)')} class="inp" maxlength={300} />
              <div class="flex gap-2"><button class="btn btn-p">{t('Save check')}</button>{f.field_verified_at ? <button formaction={`/field-staff/${f.id}/unverify`} class="btn btn-g text-rose-700">{t('Remove verification')}</button> : null}</div>
            </form>;
          }) : <div class="card p-6 text-sm text-slate-500">{t('No field or office staff logins in this business yet. Add them under Users & roles.')}</div>}
        </div>
      ) : tab === 'new' ? (
        !fresh.length ? <div class="card p-6 text-center text-sm text-slate-500">{t('Every client has a home check.')}</div>
        : !fs.length ? <div class="card p-6 text-sm text-slate-500">{t('No field or office staff logins in this business yet. Add them under Users & roles.')}</div> : (
          <form method="post" action="/home-checks" x-data={`{n:false,q:'',sel:${pick ? 1 : 0},count(){this.sel=this.$root.querySelectorAll('input[name=client_id]:checked').length},all(on){this.$root.querySelectorAll('label[data-c]').forEach(l=>{if(l.style.display!=='none')l.querySelector('input').checked=on});this.count()}}`} x-on:change="count()" data-no-draft data-no-qf class="space-y-3">
            <div class="sticky top-16 z-20 -mx-1 flex items-center gap-2 rounded-xl bg-white/95 px-3 py-2 shadow-sm ring-1 ring-slate-200 backdrop-blur dark:bg-slate-900/95">
              <span class="text-sm"><b x-text="sel">{pick ? 1 : 0}</b> {t('clients ticked')}</span>
              <button class="btn btn-p ml-auto" x-bind:disabled="!sel">{t('Send')}</button>
            </div>
            <div class="card grid gap-3 p-4 text-sm sm:grid-cols-3">
              <label class="block">{t('1. Who will visit?')}
                <select name="user_id" required class="inp mt-1" x-on:change="n = $event.target.selectedOptions[0].dataset.new === '1'">
                  <option value="">{t('Choose a person')}…</option>
                  {groups.filter(([, l]) => l.length).map(([g, l]) => <optgroup label={t(g)}>{l.map((f) => <option value={f.id} data-new={f.field_verified_at ? '0' : '1'}>{f.name}{Number(f.open_checks) ? ` (${f.open_checks} ${t('open')})` : ''}{f.field_verified_at ? '' : ` — ${t('first time')}`}</option>)}</optgroup>)}
                </select></label>
              <label class="block">{t('2. Visit by')}<input type="date" name="due_on" value={addDays(today(), 2)} min={today()} class="inp mt-1" /></label>
              <label class="block">{t('Note for the visit (optional)')}<input name="instructions" class="inp mt-1" maxlength={300} /></label>
              <label class="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-amber-900 sm:col-span-3" x-show="n" style="display:none"><input type="checkbox" name="checked" value="1" class="mt-0.5 h-4 w-4 accent-teal-600" /> <span>{t('First time for this person: I have seen their ID and police clearance, verified their address, and they have a GPS phone and training.')}</span></label>
            </div>
            <div class="card p-4 text-sm">
              <div class="mb-2 flex flex-wrap items-center gap-2">
                <span class="font-semibold">{t('3. Tick the clients')}</span>
                <span class="text-xs text-slate-500">({fresh.length})</span>
                <span class="ml-auto flex gap-3 text-xs"><button type="button" class="text-teal-700" x-on:click="all(true)">{t('Tick all shown')}</button><button type="button" class="text-slate-500" x-on:click="all(false)">{t('Clear')}</button></span>
              </div>
              <input type="search" x-model="q" placeholder={t('Search name, code, place or service…')} class="inp mb-2" autocomplete="off" />
              {fresh.map((x) => {
                const svc = t(SERVICE_TYPES[x.service_type] ?? '—');
                const key = [x.name, x.client_code, x.location, x.phone, svc].filter(Boolean).join(' ').toLowerCase();
                return <label data-c={key} x-show={`!q || $el.dataset.c.includes(q.toLowerCase().trim())`} class="flex cursor-pointer items-start gap-3 border-t border-slate-100 py-3 first:border-0 active:bg-slate-50"><input type="checkbox" name="client_id" value={x.id} checked={x.id === pick} class="mt-0.5 h-6 w-6 shrink-0 accent-teal-600" /><span class="min-w-0"><b>{x.name}</b><span class="block text-xs text-slate-500">{x.client_code} · {x.location ?? '—'} · {svc}</span></span></label>;
              })}
              <div x-show="q && ![...$root.querySelectorAll('label[data-c]')].some(l => l.dataset.c.includes(q.toLowerCase().trim()))" style="display:none" class="py-4 text-center text-slate-500">{t('No client matches.')}</div>
            </div>
            <button class="btn btn-p w-full sm:w-auto" x-bind:disabled="!sel">{t('Send')}</button>
          </form>)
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
  const ids = [...new Set(f.getAll('client_id').map(Number).filter(Boolean))].slice(0, 100);
  if (!ids.length) throw new UserError('Tick at least one client.');
  if (!Number(f.get('user_id'))) throw new UserError('Choose who will visit.');
  const due = String(f.get('due_on') ?? '') || null, note = String(f.get('instructions') ?? '').trim().slice(0, 300) || null;
  let sent = 0;
  const failed: string[] = [];
  for (const id of ids) {
    try { await HC.assign(app, id, Number(f.get('user_id')), due, note, f.get('checked') === '1'); sent++; }
    catch (e) { if (!(e instanceof UserError)) throw e; failed.push(...e.list); }
  }
  if (!sent) throw new UserError(failed[0]);
  return app.back(failed.length ? { warn: `${sent} sent. Not sent: ${[...new Set(failed)].join(' ')}` } : { ok: 'Sent. The staff member sees it on their app.' }, '/home-checks?tab=open');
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
