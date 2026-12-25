// One person's month of attendance, shown on the staff profile, the user's page and the person's own screens.
import type { App } from '../lib/app';
import { addDays, dmy, monthEnd, timeIst, today } from '../lib/util';
import { hm, minutesBetween, personMonth } from '../services/attreport';
import { t } from '../i18n';
import { Badge } from './ui';

/** Returns null for someone with nothing to show: a nurse who only does 24-hour duties */
export async function attendanceCard(app: App, who: { userId?: number | null; staffId?: number | null; office?: boolean; entities?: number[] }) {
  const want = app.c?.req.query('am') ?? '';
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(want) && want <= today().slice(0, 7) ? want : today().slice(0, 7);
  const x = await personMonth(app, month, who);
  if (!x.applies) return null;
  const path = app.c ? new URL(app.c.req.url).pathname : '';
  const keep = new URLSearchParams(app.c ? new URL(app.c.req.url).search : '');
  const link = (m: string) => { keep.set('am', m); return `${path}?${keep.toString()}#attendance`; };
  const prev = addDays(`${month}-01`, -1).slice(0, 7), next = addDays(monthEnd(`${month}-01`), 1).slice(0, 7);
  const days = [...x.days.values()].sort((a, b) => b.date.localeCompare(a.date));
  return (
    <div class="card mb-4 overflow-hidden" id="attendance" data-no-qf>
      <div class="flex flex-wrap items-center gap-2 p-4">
        <b>{t('Attendance')} · {month.slice(5)}/{month.slice(0, 4)}</b>
        <span class="ml-auto whitespace-nowrap">
          <a class="btn btn-g !py-1" href={link(prev)} aria-label={t('Previous month')}>‹</a>
          {next <= today().slice(0, 7) ? <a class="btn btn-g !py-1 ml-1" href={link(next)} aria-label={t('Next month')}>›</a> : null}
        </span>
      </div>
      <div class="grid grid-cols-3 gap-2 px-4 pb-3 text-center text-xs text-slate-500">
        <div class="rounded-lg bg-emerald-50 p-2">{t('Days')}<b class="block text-lg text-slate-800">{x.present}</b></div>
        <div class="rounded-lg bg-slate-50 p-2">{t('Hours')}<b class="block text-lg text-slate-800">{x.minutes ? hm(x.minutes) : '—'}</b></div>
        <div class="rounded-lg bg-amber-50 p-2">{t('No check-out')}<b class="block text-lg text-slate-800">{x.missedOut}</b></div>
      </div>
      <div class="max-h-96 overflow-auto">
        <table class="tbl w-full" data-no-cards><thead><tr><th>{t('Date')}</th><th>{t('In time')}</th><th>{t('Out time')}</th><th>{t('Hours')}</th></tr></thead><tbody>
          {days.flatMap((d) => d.ins.length
            ? d.ins.map((i) => <tr><td>{dmy(d.date)}<div class="text-[11px] text-slate-500">{i.place}</div></td><td>{timeIst(i.in_at)}</td><td>{i.out_at ? timeIst(i.out_at) : '—'}</td><td class="whitespace-nowrap">{i.out_at ? hm(minutesBetween(i.in_at, i.out_at)) : '—'}</td></tr>)
            : [<tr><td>{dmy(d.date)}</td><td colspan={3}><Badge v={d.mark ?? ''} /> <span class="text-[11px] text-slate-500">{t('marked by the office')}</span></td></tr>])}
          {days.length ? null : <tr><td colspan={4} class="text-slate-500">{t('Nothing marked yet.')}</td></tr>}
        </tbody></table>
      </div>
    </div>
  );
}
