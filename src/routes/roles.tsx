// Organisation → Roles & access (owner only): what each office role may do and see, including money reports.
import { router, role, form, notFound } from './_shared';
import { page } from '../lib/render';
import { ROLES } from '../lib/config';
import { EDITABLE_ROLES, MODULE_PERMS, MONEY_FEATURES, SETTING_KEY, parseOverrides, roleHasByDefault, screenFeatures, type Overrides } from '../lib/permissions';
import { t } from '../i18n';

const r = router();

const Tick = ({ name, on, label, help, changed }: { name: string; on: boolean; label: string; help?: string; changed: boolean }) => (
  <label class="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-100 p-3">
    <input type="checkbox" name={name} value="1" checked={on} class="mt-0.5 h-5 w-5 shrink-0 accent-teal-600" />
    <span class="min-w-0 text-sm"><span class="font-medium">{t(label)}</span>{changed ? <span class="ml-2 rounded bg-amber-50 px-1.5 text-[11px] text-amber-700">{t('changed')}</span> : null}{help ? <span class="block text-xs text-slate-500">{t(help)}</span> : null}</span>
  </label>
);

r.get('/settings/roles', role('owner'), async (c) => {
  const app = c.get('app');
  const sel = EDITABLE_ROLES.includes(c.req.query('role') ?? '') ? c.req.query('role')! : 'branch_manager';
  const o = app.access.overrides[sel] ?? {};
  const mod = (k: string) => o[`m:${k}`] ?? roleHasByDefault(sel, k);
  const feat = (k: string) => o[`f:${k}`] !== false;
  return page(app, t('Roles & access'), (
    <>
      <h1 class="text-xl font-bold tracking-tight text-slate-800 sm:text-2xl">{t('Roles & access')}</h1>
      <p class="mb-4 mt-1 text-sm text-slate-500">{t('Choose a role, tick what it may do and see, and save. The owner always sees everything. Changes apply to every person with that role, in all businesses.')}</p>
      <div class="mb-4 flex flex-wrap gap-2">
        {EDITABLE_ROLES.map((k) => <a href={`/settings/roles?role=${k}`} class={`chip ${k === sel ? 'on' : ''}`}>{t(ROLES[k])}{Object.keys(app.access.overrides[k] ?? {}).length ? ' •' : ''}</a>)}
      </div>
      <form method="post" action={`/settings/roles/${sel}`} class="max-w-4xl space-y-4">
        <section class="card p-4"><h2 class="mb-1 font-semibold">{t('What this role can do')}</h2>
          <div class="grid gap-2 sm:grid-cols-2">{MODULE_PERMS.map(([k, label, help]) => <Tick name={`m:${k}`} on={mod(k)} label={label} help={help} changed={`m:${k}` in o} />)}</div></section>
        <section class="card p-4"><h2 class="font-semibold">{t('Money and reports this role can see')}</h2>
          <p class="mb-2 text-xs text-slate-500">{t('A screen shows only when its permission above is also ticked. Unticking here closes it even then.')}</p>
          <div class="grid gap-2 sm:grid-cols-2">{MONEY_FEATURES.map(([k, label]) => <Tick name={`f:${k}`} on={feat(k)} label={label} changed={`f:${k}` in o} />)}</div></section>
        <section class="card p-4"><h2 class="mb-2 font-semibold">{t('Other screens this role can see')}</h2>
          <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{screenFeatures().map(([k, label]) => <Tick name={`f:${k}`} on={feat(k)} label={label} changed={`f:${k}` in o} />)}</div></section>
        <div class="flex flex-wrap gap-2">
          <button class="btn btn-p"><i data-lucide="save"></i>{t('Save')}</button>
          <button class="btn btn-g" name="reset" value="1" data-confirm={t('Put this role back to the standard settings?')}>{t('Reset to standard')}</button>
        </div>
      </form>
    </>
  ));
});

r.post('/settings/roles/:role', role('owner'), async (c) => {
  const app = c.get('app');
  const key = c.req.param('role');
  if (!EDITABLE_ROLES.includes(key)) throw notFound();
  const f = await form(c);
  const all: Overrides = parseOverrides(await app.db.value<string>('SELECT value FROM app_settings WHERE key = ?', SETTING_KEY));
  const before = all[key] ?? {};
  const next: Record<string, boolean> = {};
  if (!f.get('reset')) {
    for (const [k] of MODULE_PERMS) { const on = !!f.get(`m:${k}`); if (on !== roleHasByDefault(key, k)) next[`m:${k}`] = on; }
    for (const [k] of [...MONEY_FEATURES, ...screenFeatures()]) if (!f.get(`f:${k}`)) next[`f:${k}`] = false;
  }
  if (Object.keys(next).length) all[key] = next; else delete all[key];
  await app.db.run(`INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`, SETTING_KEY, JSON.stringify(all), app.now());
  await app.audit('role_access', 'app_settings', 0, { role: key, ...before }, { role: key, ...next });
  return app.back({ ok: 'Changes saved.' }, `/settings/roles?role=${key}`);
});

export default r;
