// Client page: patients (with their IDs), latest vitals, care reports and open duties.
import type { App } from '../lib/app';
import { dmy, label } from '../lib/util';
import { Badge, Card, Empty } from './ui';
import { ensurePatient } from '../services/staffapp';
import { t } from '../i18n';

export async function CarePanel({ app, client }: { app: App; client: any }) {
  await ensurePatient(app, client);
  const [patients, reports, open] = await Promise.all([
    app.db.all<any>(`SELECT p.*, (SELECT v.bp || ' · ' || COALESCE(v.sugar, '—') FROM patient_visits v WHERE v.patient_id = p.id ORDER BY v.id DESC LIMIT 1) AS vitals,
       (SELECT v.visit_at FROM patient_visits v WHERE v.patient_id = p.id ORDER BY v.id DESC LIMIT 1) AS last_visit,
       (SELECT v.next_visit FROM patient_visits v WHERE v.patient_id = p.id ORDER BY v.id DESC LIMIT 1) AS next_visit
     FROM patients p WHERE p.client_id = ? ORDER BY p.id`, client.id),
    app.db.all<any>(`SELECT * FROM (
       SELECT 'visit' AS kind, v.id, v.ref_no, v.visit_type AS what, COALESCE(v.visit_at, v.created_at) AS at, v.status, v.geo_flag, u.name AS user_name FROM patient_visits v LEFT JOIN users u ON u.id = v.user_id WHERE v.client_id = ?
       UNION ALL SELECT 'assessment', a.id, a.ref_no, 'assessment', a.created_at, a.status, a.geo_flag, u.name FROM care_assessments a LEFT JOIN users u ON u.id = a.user_id WHERE a.client_id = ?
     ) ORDER BY at DESC LIMIT 12`, client.id, client.id),
    app.db.all<any>(`SELECT o.*, (SELECT COUNT(*) FROM duty_applications x WHERE x.open_duty_id = o.id AND x.status = 'applied') AS n FROM open_duties o WHERE o.client_id = ? AND o.status = 'open' ORDER BY o.id DESC`, client.id),
  ]);
  return (
    <div class="mt-4 grid gap-4 xl:grid-cols-2">
      <Card title="Patients & care card" icon="heart-pulse" right={<a class="text-sm text-teal-700" href={`/care/assess/new?client_id=${client.id}`}>+ {t('Care assessment')}</a>} cls="overflow-x-auto">
        <table class="tbl w-full"><thead><tr><th>{t('Patient ID')}</th><th>{t('Patient')}</th><th>{t('Last visit')}</th><th>BP · Sugar</th><th>{t('Next visit')}</th></tr></thead><tbody>
          {patients.length ? patients.map((p) => (
            <tr><td><a class="font-mono text-teal-700" href={`/care/patients/${p.id}?tab=0`}>{p.patient_code}</a></td><td>{p.name}<div class="text-xs text-slate-500">{[p.age ? `${p.age} yrs` : '', p.main_concern].filter(Boolean).join(' · ')}</div></td>
              <td>{p.last_visit ? dmy(p.last_visit, true) : '—'}</td><td>{p.vitals ?? '—'}</td><td class={p.next_visit && p.next_visit < new Date().toISOString().slice(0, 10) ? 'text-rose-600' : ''}>{p.next_visit ? dmy(p.next_visit) : '—'}</td></tr>
          )) : <Empty cols={5} text="Add the patient name on this client to start a care card." />}
        </tbody></table>
        <details class="border-t border-slate-100 px-4 py-3 text-sm"><summary class="cursor-pointer text-teal-700">+ {t('Add another patient for this client')}</summary>
          <form method="post" action={`/clients/${client.id}/patients`} class="mt-2 grid gap-2 sm:grid-cols-4">
            <input name="name" required class="inp sm:col-span-2" placeholder={t('Patient name')} /><input name="age" type="number" min="0" max="120" class="inp" placeholder={t('Age')} />
            <select name="gender" class="inp"><option value="">{t('Gender')}</option><option value="female">{t('Female')}</option><option value="male">{t('Male')}</option></select>
            <input name="main_concern" class="inp sm:col-span-3" placeholder={t('Main concern')} /><button class="btn btn-p">{t('Add')}</button>
          </form></details>
      </Card>
      <Card title="Care reports" icon="clipboard-list" right={<a class="text-sm text-teal-700" href="/care-reports">{t('All reports')}</a>} cls="overflow-x-auto">
        <table class="tbl w-full"><tbody>
          {reports.length ? reports.map((x) => (
            <tr><td><a class="text-teal-700" href={x.kind === 'visit' ? `/care/visits/${x.id}` : `/care/assess/${x.id}`}>{x.ref_no}</a></td><td>{dmy(x.at, true)}</td><td>{label(x.what)}</td><td>{x.user_name}</td>
              <td><Badge v={x.status === 'submitted' ? 'pending' : 'reviewed'} tone={x.status === 'submitted' ? 'amber' : 'green'} />{x.geo_flag ? <> <Badge v="away" tone="red" /></> : null}</td></tr>
          )) : <Empty cols={5} text="No visits or assessments yet." />}
        </tbody></table>
        {open.length ? <div class="border-t border-slate-100 px-4 py-3 text-sm">{t('Open duty posted')}: {open.map((o) => <a class="mr-3 text-teal-700" href={`/open-duties/${o.id}`}>{o.ref_no} ({o.n} {t('applied')})</a>)}</div> : null}
      </Card>
    </div>
  );
}
