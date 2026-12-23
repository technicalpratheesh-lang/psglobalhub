import type { Event } from '../services/timeline';
import { dmy, utcToIstLocal } from '../lib/util';
import { t } from '../i18n';

/** "20/12/2026 · 14:05" in India time */
const when = (utc: string) => { const l = utcToIstLocal(utc) ?? utc; return `${dmy(l.slice(0, 10))} · ${l.slice(11, 16)}`; };

export function Timeline({ events }: { events: Event[] }) {
  return (
    <div id="timeline" class="card mt-5 p-4">
      <h2 class="mb-3 flex items-center gap-2 font-semibold"><i data-lucide="history" class="h-4 w-4 text-teal-700"></i>{t('Timeline — who entered and edited')}</h2>
      {events.length ? (
        <ol class="space-y-3 border-l-2 border-slate-100 pl-4">
          {events.map((e, i) => (
            <li class={`text-sm ${i >= 8 ? 'tl-more hidden' : ''}`}>
              <div class="flex flex-wrap items-baseline gap-x-2"><b>{t(e.what)}</b><span class="text-slate-500">{e.subject}</span></div>
              <div class="text-xs text-slate-500">{when(e.at)} · {e.who}{e.role ? ` (${t(e.role)})` : ''}</div>
              {e.changes.length ? <ul class="mt-1 space-y-0.5 text-xs">{e.changes.map((c) => <li class="break-words"><span class="text-slate-500">{t(c.field)}:</span> {c.from !== null ? <><s class="text-slate-400">{c.from}</s> → </> : null}{c.to ?? '—'}</li>)}</ul> : null}
            </li>
          ))}
        </ol>
      ) : <p class="text-sm text-slate-500">{t('No history recorded for this entry.')}</p>}
      {events.length > 8 ? <button type="button" class="btn btn-g mt-3 !py-1 text-xs" onclick="this.parentNode.querySelectorAll('.tl-more').forEach(function(x){x.classList.remove('hidden')});this.remove()">{t('Show all {n}', { n: events.length })}</button> : null}
    </div>
  );
}
