// Care requirement questions (per service) as a form block, used on the family's self-fill link and the client page.
// Groups show for the chosen service; some questions show only after an answer (e.g. due date when expecting).
import { SERVICE_TYPES } from '../lib/config';
import { BY_SERVICE, GROUPS, needsSummary, type Q } from '../lib/careneeds';
import { t } from '../i18n';

const SCRIPT = `(function(){var root=document.currentScript.parentElement;function val(k){var els=root.querySelectorAll('[name="cn_'+k+'"]'),o=[];els.forEach(function(e){if((e.type==='checkbox'||e.type==='radio')){if(e.checked)o.push(e.value)}else if(e.value)o.push(e.value)});return o}
var sf=root.getAttribute('data-service-field'),scope=sf?(root.closest('form')||document):root;
function sync(){var s=(scope.querySelector('[name="'+(sf||'cn_service')+'"]')||{}).value||'';root.querySelectorAll('[data-for]').forEach(function(g){var f=g.getAttribute('data-for').split(' ');g.style.display=(f.indexOf('*')>=0||f.indexOf(s)>=0)?'':'none';g.querySelectorAll('input,select,textarea').forEach(function(i){i.disabled=g.style.display==='none'})});
root.querySelectorAll('[data-show-key]').forEach(function(q){var v=val(q.getAttribute('data-show-key')),is=q.getAttribute('data-show-is').split(' ');q.style.display=v.some(function(x){return is.indexOf(x)>=0})?'':'none'})}
(sf?scope:root).addEventListener('change',sync);sync()})();`;

function Question({ q, v }: { q: Q; v: any }) {
  const name = `cn_${q.key}`;
  let input;
  if (q.kind === 'multi') input = <div class="flex flex-wrap gap-2">{Object.entries(q.options ?? {}).map(([k, l]) => <label class="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm"><input type="checkbox" name={name} value={k} checked={Array.isArray(v) && v.includes(k)} class="h-4 w-4 accent-teal-600" />{t(l)}</label>)}</div>;
  else if (q.kind === 'choice' || q.kind === 'yesno') input = <div class="flex flex-wrap gap-2">{Object.entries(q.options ?? {}).map(([k, l]) => <label class="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm"><input type="radio" name={name} value={k} checked={v === k} class="h-4 w-4 accent-teal-600" />{t(l)}</label>)}</div>;
  else if (q.kind === 'number') input = <input type="number" name={name} value={v ?? ''} min="0" max={String(q.max ?? 50)} class="inp !w-28" />;
  else if (q.kind === 'date') input = <input type="date" name={name} value={v ?? ''} class="inp !w-auto" />;
  else input = <input name={name} value={v ?? ''} class="inp" maxlength={200} />;
  return (
    <div class="block" data-show-key={q.show?.key} data-show-is={q.show?.is.join(' ')}>
      <span class="mb-1 block text-sm font-medium text-slate-700">{t(q.label)}</span>{input}
    </div>
  );
}

/** service select + every group; the browser shows the groups for the chosen service. */
export function NeedsForm({ service, answers, serviceField }: { service: string | null; answers: Record<string, any>; serviceField?: string }) {
  const users: Record<string, string[]> = {};
  for (const [svc, gs] of Object.entries(BY_SERVICE)) for (const g of gs) (users[g] ??= []).push(svc);
  return (
    <div class="space-y-4" data-service-field={serviceField}>
      {serviceField ? <input type="hidden" name="cn__on" value="1" /> : <label class="block"><span class="mb-1 block text-sm font-medium text-slate-700">{t('Service needed')}</span>
        <select name="cn_service" class="inp"><option value="">—</option>{Object.entries(SERVICE_TYPES).map(([k, l]) => <option value={k} selected={service === k}>{t(l)}</option>)}</select></label>}
      {Object.values(GROUPS).map((g) => (
        <div data-for={g.key === 'common' ? '*' : (users[g.key] ?? []).join(' ')} class="space-y-3 rounded-xl border border-slate-200 p-3">
          <div class="text-sm font-semibold text-teal-800">{t(g.title)}</div>
          {g.qs.map((q) => <Question q={q} v={answers[q.key]} />)}
        </div>
      ))}
      <script dangerouslySetInnerHTML={{ __html: SCRIPT }}></script>
    </div>
  );
}

export function NeedsSummary({ service, answers }: { service: string | null; answers: Record<string, any> }) {
  const lines = needsSummary(service, answers);
  if (!lines.length) return <p class="text-sm text-slate-500">{t('Not asked yet.')}</p>;
  return <dl class="grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-2">{lines.map((l) => <div><dt class="text-xs text-slate-500">{t(l.label)}</dt><dd>{l.value.split(', ').map((x) => t(x)).join(', ')}</dd></div>)}</dl>;
}
