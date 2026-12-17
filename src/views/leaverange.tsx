// "Absent / leave from – to" form, used on the duty page (one duty) and the staff page (all running duties).
import { t } from '../i18n';
import { addDays, today } from '../lib/util';

export function LeaveRange(p: { action: string; min?: string; note?: string }) {
  const td = today();
  return (
    <form id="leave" method="post" action={p.action} class="card mb-4 p-4" data-confirm={t('Mark these days? Any earlier mark on these days is replaced.')}>
      <h2 class="mb-1 flex items-center gap-2 font-semibold"><i data-lucide="calendar-x" class="h-4 w-4 text-amber-600"></i>{t('Absent / leave for several days')}</h2>
      <p class="mb-3 text-xs text-slate-500">{p.note ?? t('Marks every day from the first to the last date. Planned leave up to 60 days ahead is kept when the day comes.')}</p>
      <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <label class="block"><span class="mb-1 block text-xs text-slate-500">{t('From')}</span><input type="date" name="from" required min={p.min} max={addDays(td, 60)} value={td} class="inp" /></label>
        <label class="block"><span class="mb-1 block text-xs text-slate-500">{t('To')}</span><input type="date" name="to" required min={p.min} max={addDays(td, 60)} value={td} class="inp" /></label>
        <label class="block"><span class="mb-1 block text-xs text-slate-500">{t('Mark as')}</span>
          <select name="status" class="inp"><option value="leave">{t('Leave')}</option><option value="absent">{t('Absent')}</option><option value="half_day">{t('Half day')}</option><option value="present">{t('Present (undo)')}</option></select></label>
        <label class="block lg:col-span-2"><span class="mb-1 block text-xs text-slate-500">{t('Reason')}</span><input name="reason" class="inp" placeholder={t('e.g. sick, family function')} /></label>
      </div>
      <button class="btn btn-p mt-3 w-full sm:w-auto"><i data-lucide="calendar-check"></i>{t('Mark these days')}</button>
    </form>
  );
}
