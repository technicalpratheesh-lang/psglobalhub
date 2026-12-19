// Duty review: running duties that clash (same nurse twice, the same duty entered twice, two carers on one shift).
// The office decides each one — end on the real last day, cancel a duplicate, or keep as a second carer with a position.
// Nothing is deleted; every decision is in the audit log and the duty's notes.
import { router, need, form, notFound } from './_shared';
import { page } from '../lib/render';
import { UserError } from '../lib/app';
import { addDays, dmy, inr, label, today } from '../lib/util';
import { Badge, Card } from '../views/ui';
import { conflictGroups, dutyConflicts } from '../services/dutyrules';
import { clearAutoAfter } from '../services/autopresent';
import { t } from '../i18n';

const r = router();
const KIND: Record<string, [string, string, string]> = {
  duplicate: ['Same duty entered twice', 'Same nurse at the same client on overlapping dates — usually one entry is a duplicate (e.g. a manual entry and the import of the same duty).', 'red'],
  staff: ['One nurse, two places', 'The same nurse (or two staff records with the same mobile) has overlapping duties at different homes. She can only be at one: end the others on her real last day there.', 'amber'],
  client: ['Two carers, one shift', 'The client has more than one nurse on the same shift. Replace the old one, or keep both and write each carer\'s position.', 'blue'],
};

async function duty(app: any, id: string) {
  const s = app.access.scope('a');
  const d = await app.db.first(`SELECT a.*, c.name AS client_name, s.name AS staff_name FROM assignments a JOIN clients c ON c.id = a.client_id JOIN staff_members s ON s.id = a.staff_member_id WHERE a.id = ? AND ${s.sql}`, Number(id), ...s.params);
  if (!d) throw notFound();
  if (d.status !== 'active') throw new UserError('This duty is no longer running.');
  return d;
}

const freeStaff = async (app: any, staffId: number) => {
  if (!(await app.db.value(`SELECT id FROM assignments WHERE staff_member_id = ? AND status = 'active'`, staffId))) await app.db.run(`UPDATE staff_members SET status = 'available' WHERE id = ? AND status = 'on_duty'`, staffId);
};

r.get('/duty-review', need('care'), async (c) => {
  const app = c.get('app');
  const groups = await conflictGroups(app);
  const n = groups.reduce((a, g) => a + g.duties.length, 0);
  return page(app, 'Duty review', (
    <div class="space-y-4">
      <div class="card p-5">
        <h1 class="text-xl font-semibold">{t('Duty review')} <span class="text-base font-normal text-slate-500">· {groups.length} {t('groups')}, {n} {t('duties')}</span></h1>
        <p class="mt-1 text-sm text-slate-600">{t('Running duties that clash. Duplicate duties are no longer allowed — new ones are refused on the form and in the import — so clear these once and the list stays empty.')}</p>
        <p class="mt-1 text-sm text-slate-600">{t('Confirm with the nurse and family first. Do not simply keep the newest entry. Nothing is deleted: each decision is saved with your name, date and reason.')}</p>
      </div>
      {groups.length ? groups.map((g, gi) => {
        const [title, help, tone] = KIND[g.kind];
        return (
          <Card title={`${gi + 1}. ${t(title)}`} right={<Badge v={g.kind === 'duplicate' ? 'duplicate' : g.kind === 'staff' ? 'overlap' : 'two carers'} tone={tone} />} cls="overflow-x-auto">
            <p class="px-4 pb-2 text-sm text-slate-600">{t(help)}</p>
            <table class="tbl w-full"><thead><tr><th>{t('Duty')}</th><th>{t('Client')}</th><th>{t('Staff')}</th><th>{t('Shift / dates')}</th><th>{t('Source')}</th><th>{t('Billing')}</th><th>{t('Decide')}</th></tr></thead><tbody>
              {g.duties.map((d: any) => (
                <tr class="align-top">
                  <td><a class="font-medium text-teal-700" href={`/m/duties/${d.id}`}>{d.duty_code}</a>{d.position ? <div class="text-xs text-slate-500">{d.position}</div> : null}</td>
                  <td>{d.client_name}<div class="text-xs text-slate-500">{d.client_code}{d.c_phone ? ` · ${d.c_phone}` : ''}</div></td>
                  <td>{d.staff_name}<div class="text-xs text-slate-500">{d.staff_code}{d.s_phone ? ` · ${d.s_phone}` : ''}</div></td>
                  <td class="whitespace-nowrap">{label(d.shift)}<div class="text-xs text-slate-500">{dmy(d.start_date)} → {d.end_date ? dmy(d.end_date) : t('ongoing')}</div></td>
                  <td class="text-xs text-slate-500">{d.legacy_ref?.startsWith('XL:') ? t('Duty sheet import') : t('Entered in the system')}<div>{dmy(d.created_at)}</div></td>
                  <td class="text-xs">{inr(d.client_rate)} / {inr(d.staff_rate)}<div class="text-slate-500">{d.n_inv} {t('invoices')} · {d.n_sal} {t('salaries')}</div></td>
                  <td class="min-w-[16rem] space-y-1.5">
                    <form method="post" action={`/duty-review/${d.id}/end`} class="flex flex-wrap gap-1">
                      <input type="date" name="last_day" required max={today()} min={addDays(d.start_date, -1)} class="inp !w-36 !py-1 text-xs" title={t('Last day worked')} />
                      <input name="reason" required maxlength={200} class="inp !w-36 !py-1 text-xs" placeholder={t('Reason')} />
                      <button class="btn btn-g !py-1 text-xs">{t('End here')}</button>
                    </form>
                    <form method="post" action={`/duty-review/${d.id}/duplicate`} class="flex flex-wrap gap-1" data-confirm={t('Cancel this duty as a duplicate? Its automatic attendance is removed; history stays.')} data-danger="1">
                      <input name="reason" required maxlength={200} class="inp !w-52 !py-1 text-xs" placeholder={t('Duplicate of which duty?')} />
                      <button class="btn btn-d !py-1 text-xs" disabled={d.n_inv > 0 || d.n_sal > 0} title={d.n_inv || d.n_sal ? t('Has invoices or salaries — cancel those first, or use End here') : ''}>{t('Cancel as duplicate')}</button>
                    </form>
                    {g.kind === 'client' ? (
                      <form method="post" action={`/duty-review/${d.id}/position`} class="flex flex-wrap gap-1">
                        <input name="position" required maxlength={80} value={d.position ?? ''} class="inp !w-52 !py-1 text-xs" placeholder={t('e.g. Second carer — night help')} />
                        <button class="btn btn-p !py-1 text-xs">{t('Keep — save position')}</button>
                      </form>) : null}
                  </td>
                </tr>
              ))}
            </tbody></table>
          </Card>
        );
      }) : <div class="card p-8 text-center text-sm text-emerald-700"><i data-lucide="circle-check" class="mx-auto mb-2 h-8 w-8"></i>{t('No clashing duties. Every running duty is unique.')}</div>}
    </div>
  ));
});

r.post('/duty-review/:id/end', need('care'), async (c) => {
  const app = c.get('app');
  const d = await duty(app, c.req.param('id'));
  const f = await form(c);
  const last = String(f.get('last_day') ?? ''), reason = String(f.get('reason') ?? '').trim().slice(0, 200);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(last) || last > today()) throw new UserError('Choose the last day worked (today or earlier).');
  if (last < addDays(d.start_date, -1)) throw new UserError('The last day cannot be before the duty started.');
  if (!reason) throw new UserError('Write the reason.');
  await app.patch('assignments', d.id, { status: 'completed', end_date: last, auto_renew: 0, stop_reason: `Duty review: ${reason}`, stopped_by: app.user!.id, stopped_at: app.now(),
    notes: `${d.notes ? d.notes + ' ' : ''}Ended in duty review on ${dmy(today())}, last day ${dmy(last)} — ${reason}.` }, d);
  await clearAutoAfter(app, d.id, last);
  await freeStaff(app, d.staff_member_id);
  return app.back({ ok: `${d.duty_code} ended on ${dmy(last)}.` });
});

r.post('/duty-review/:id/duplicate', need('care'), async (c) => {
  const app = c.get('app');
  const d = await duty(app, c.req.param('id'));
  const reason = String((await form(c)).get('reason') ?? '').trim().slice(0, 200);
  if (!reason) throw new UserError('Say which duty this duplicates.');
  const billed = Number(await app.db.value(`SELECT (SELECT COUNT(*) FROM invoices WHERE assignment_id = ? AND status != 'cancelled') + (SELECT COUNT(*) FROM salaries WHERE assignment_id = ? AND status != 'cancelled')`, d.id, d.id));
  if (billed) throw new UserError(`${d.duty_code} already has invoices or salaries. Cancel those first, or use "End here" instead.`);
  await app.patch('assignments', d.id, { status: 'cancelled', auto_renew: 0, stop_reason: `Duplicate: ${reason}`, stopped_by: app.user!.id, stopped_at: app.now(),
    notes: `${d.notes ? d.notes + ' ' : ''}Cancelled as a duplicate in duty review on ${dmy(today())} — ${reason}.` }, d);
  await clearAutoAfter(app, d.id, addDays(d.start_date, -1)); // automatic "present" days only; days the office marked stay
  await freeStaff(app, d.staff_member_id);
  return app.back({ ok: `${d.duty_code} cancelled as a duplicate.` });
});

r.post('/duty-review/:id/position', need('care'), async (c) => {
  const app = c.get('app');
  const d = await duty(app, c.req.param('id'));
  const position = String((await form(c)).get('position') ?? '').trim().slice(0, 80);
  if (!position) throw new UserError('Write the carer\'s position.');
  const problems = await dutyConflicts(app, { ...d, position });
  if (problems.length) throw new UserError(problems);
  await app.patch('assignments', d.id, { position }, d);
  return app.back({ ok: `${d.duty_code} kept as "${position}".` });
});

export default r;
