// Finance → Commission per service: company % (staff pay = client charge − %) and staff incentive % per service,
// for the open business. Applies to duties saved after the change (existing duties keep their rates).
import { router, role, form } from './_shared';
import { page } from '../lib/render';
import { UserError } from '../lib/app';
import { SERVICE_TYPES } from '../lib/config';
import { inr } from '../lib/util';
import * as Commission from '../services/commission';
import { t } from '../i18n';

const r = router();
const ent = (app: any) => { const e = app.access.entities[0]; if (!e || app.access.entities.length !== 1) throw new UserError('Open one business first (top bar).'); return e; };

r.get('/settings/commission', role('owner', 'entity_admin'), async (c) => {
  const app = c.get('app');
  const e = ent(app);
  const rules = await Commission.rulesFor(app, e.id);
  const usage = await app.db.all<any>(`SELECT service_type, COUNT(*) AS n, ROUND(AVG(client_rate)) AS cr FROM assignments WHERE entity_id = ? AND status = 'active' GROUP BY service_type`, e.id);
  const ex = (svc: string) => Number(usage.find((u) => u.service_type === svc)?.cr) || 1000;
  return page(app, 'Commission per service', (
    <form method="post" class="card mx-auto max-w-4xl overflow-x-auto p-4">
      <h1 class="text-lg font-semibold">{t('Commission per service')} · {e.name}</h1>
      <p class="mt-1 text-sm text-slate-600">{t('Company %: when a new duty is saved with the staff pay left empty, staff pay = client charge − this %. Staff incentive %: added to every salary of the duty, as a % of what the client is charged for the days worked. Changes apply to duties saved from now on.')}</p>
      <table class="tbl mt-3 w-full text-sm"><thead><tr><th>{t('Service')}</th><th>{t('Company commission %')}</th><th>{t('Staff incentive %')}</th><th>{t('Example per day')}</th><th>{t('Running duties')}</th></tr></thead><tbody>
        {Object.entries(SERVICE_TYPES).map(([k, l]) => {
          const rule = rules[k], cr = ex(k), staff = Commission.staffRateFrom(cr, rule?.company_pct ?? 0), inc = Math.round((cr * (rule?.staff_incentive_pct ?? 0)) / 100);
          return <tr>
            <td>{t(l)}</td>
            <td><input type="number" name={`c_${k}`} value={rule ? String(rule.company_pct) : ''} min="0" max="60" step="0.5" class="inp !w-24" placeholder="e.g. 10" /></td>
            <td><input type="number" name={`i_${k}`} value={rule ? String(rule.staff_incentive_pct) : ''} min="0" max="30" step="0.5" class="inp !w-24" placeholder="0" /></td>
            <td class="text-xs text-slate-600">{rule ? <>{t('Client')} {inr(cr)} → {t('staff')} {inr(staff)} · {t('company')} {inr(cr - staff)}{inc ? <> · {t('incentive')} {inr(inc)}</> : null}</> : '—'}</td>
            <td class="text-xs">{usage.find((u) => u.service_type === k)?.n ?? 0}</td></tr>;
        })}
      </tbody></table>
      <button class="btn btn-p mt-3">{t('Save commission')}</button>
    </form>
  ));
});

r.post('/settings/commission', role('owner', 'entity_admin'), async (c) => {
  const app = c.get('app');
  const e = ent(app);
  const f = await form(c);
  const rules: Record<string, Commission.Rule> = {};
  for (const k of Object.keys(SERVICE_TYPES)) {
    const cs = String(f.get(`c_${k}`) ?? '').trim(), is = String(f.get(`i_${k}`) ?? '').trim();
    if (!cs && !is) continue;
    const cp = Number(cs || 0), ip = Number(is || 0);
    if (!(cp >= 0 && cp <= 60) || !(ip >= 0 && ip <= 30)) throw new UserError(`${SERVICE_TYPES[k]}: company % must be 0–60 and incentive % 0–30.`);
    rules[k] = { company_pct: cp, staff_incentive_pct: ip };
  }
  await Commission.saveRules(app, e.id, rules);
  return app.back({ ok: 'Commission saved. New duties use it when the staff pay is left empty.' }, '/settings/commission');
});

export default r;
