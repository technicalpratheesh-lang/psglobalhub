// Two-step approval mark for a Daybook entry: office check + approval. Green double tick when both are done.
import { t } from '../i18n';

export function Ticks(p: { tx: Record<string, any>; full?: boolean }) {
  const checked = !!p.tx.office_checked_at, approved = p.tx.status === 'approved';
  if (p.tx.status === 'rejected' || p.tx.status === 'void') return null;
  if (checked && approved) return (
    <span class="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-semibold text-white" title={`${t('Office check')}: ${p.tx.office_checked_name ?? ''} · ${t('Approved')}`}>
      <i data-lucide="check-check" class="h-3.5 w-3.5"></i>{p.full ? t('Checked & approved') : null}
    </span>);
  const one = (ok: boolean, text: string) => (
    <span class={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs ${ok ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
      <i data-lucide={ok ? 'check' : 'clock'} class="h-3 w-3"></i>{text}</span>);
  return <span class="inline-flex flex-wrap gap-1">{one(checked, t('Office check'))}{one(approved, t('Approval'))}</span>;
}
