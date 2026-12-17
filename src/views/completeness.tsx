// Small "profile complete" bar on client and staff pages, linking to the quick form for the missing fields.
import { t } from '../i18n';
import { missingOf, percentComplete } from '../lib/completeness';

export function Completeness(p: { type: 'clients' | 'staff'; row: Record<string, any> }) {
  const m = missingOf(p.type, p.row);
  if (!m.length) return <div class="mb-4 flex items-center gap-2 text-sm text-emerald-700"><i data-lucide="badge-check" class="h-4 w-4"></i>{t('Profile complete')}</div>;
  const pct = percentComplete(p.type, p.row);
  return (
    <a href={`/complete-details?type=${p.type}&id=${p.row.id}`} class="card mb-4 flex flex-wrap items-center gap-3 p-3 hover:border-teal-300">
      <div class="w-28"><div class={`text-sm font-semibold ${pct < 50 ? 'text-rose-600' : 'text-amber-600'}`}>{t('{n}% complete', { n: pct })}</div>
        <div class="mt-1 h-1.5 rounded-full bg-slate-100"><div class={`h-1.5 rounded-full ${pct < 50 ? 'bg-rose-500' : 'bg-amber-500'}`} style={`width:${pct}%`}></div></div></div>
      <div class="min-w-0 flex-1 text-xs text-slate-500">{t('Missing')}: {m.map((n) => t(n.label)).join(', ')}</div>
      <span class="text-sm font-medium text-teal-700">{t('Complete now')} →</span>
    </a>
  );
}
