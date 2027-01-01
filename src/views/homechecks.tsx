// "Home checks to do" card, shown to whoever was sent: on the staff app and on the office home screens.
import { dmy, today } from '../lib/util';
import { t } from '../i18n';

export function HomeCheckCards({ checks }: { checks: any[] }) {
  if (!checks.length) return null;
  const todo = checks.filter((h) => h.status !== 'submitted').length;
  return (
    <div class="card mb-4 border-teal-300 p-4" data-no-qf>
      <div class="mb-2 font-semibold">{t('Home checks to do')} {todo ? <span class="rounded-full bg-teal-600 px-2 text-xs text-white">{todo}</span> : null}</div>
      {checks.map((h: any) => (
        <div class="border-t border-slate-100 py-2 text-sm first:border-0">
          <div class="flex items-center gap-2"><b>{h.client_name}</b>{h.status === 'sent_back' ? <span class="rounded bg-amber-100 px-1.5 text-[11px] text-amber-800">{t('sent back')}</span> : null}{h.status === 'submitted' ? <span class="rounded bg-emerald-100 px-1.5 text-[11px] text-emerald-800">✓ {t('Submitted')}</span> : null}{h.due_on ? <span class={`ml-auto text-xs ${h.due_on < today() ? 'text-rose-600' : 'text-slate-500'}`}>{t('by')} {dmy(h.due_on)}</span> : null}</div>
          <div class="text-xs text-slate-500">{[h.location, h.address].filter(Boolean).join(' · ')}</div>
          {h.instructions || h.verify_note ? <div class="text-xs text-amber-800">{h.verify_note ?? h.instructions}</div> : null}
          {h.status === 'submitted' ? <div class="mt-1 text-xs text-emerald-700">{t('Sent to the office — waiting for verification.')}</div> : <div class="mt-1 flex gap-2">
            <a class="btn btn-p !py-1 text-xs" href={`/care/assess/new?client_id=${h.client_id}`}>{t('Fill the assessment')}</a>
            {h.client_phone ? <a class="btn btn-g !py-1 text-xs" href={`tel:${h.client_phone}`}>{t('Call')}</a> : null}
            {h.lat != null ? <a class="btn btn-g !py-1 text-xs" href={`https://www.google.com/maps/dir/?api=1&destination=${h.lat},${h.lng}`} target="_blank" rel="noopener">{t('Directions')}</a> : null}
          </div>}
        </div>
      ))}
    </div>
  );
}
