// Table cells shared by the receipts and duties lists.
import { dmy, inr, utcToIstLocal } from '../lib/util';
import { t } from '../i18n';

/** SELECT columns: who last edited the row and when (from the audit log) */
export const lastEdit = (table: 'transactions' | 'assignments') => {
  const last = `FROM audit_logs l WHERE l.subject_type = '${table}' AND l.subject_id = t.id AND l.action != 'created' ORDER BY l.id DESC LIMIT 1`;
  return `(SELECT u.name FROM users u WHERE u.id = (SELECT l.user_id ${last})) AS edited_by, (SELECT l.created_at ${last}) AS edited_at`;
};

const day = (utc: string | null) => (utc ? dmy((utcToIstLocal(utc) ?? utc).slice(0, 10)) : '');

export function EnteredBy({ r }: { r: any }) {
  return (
    <div class="text-xs leading-5">
      <div>{r.creator_name ?? t('System')} <span class="text-slate-500">{day(r.created_at)}</span></div>
      {r.edited_at ? <div class="text-slate-500">{t('edited')}: {r.edited_by ?? t('System')} {day(r.edited_at)}</div> : null}
    </div>
  );
}

export function DutyReceipts({ r, amounts, link }: { r: any; amounts: boolean; link: boolean }) {
  const rows = String(r.receipts ?? '').split('\x1e').filter(Boolean).map((x) => x.split('\x1f'));
  if (!rows.length) return <>—</>;
  return (
    <div class="space-y-1 text-xs">
      {rows.slice(-3).reverse().map(([no, who, amount, status, id]) => (
        <div>{link ? <a class="whitespace-nowrap font-mono text-teal-700" href={`/m/transactions/${id}`}>{no}</a> : <span class="whitespace-nowrap font-mono">{no}</span>}
          <div class="text-slate-500">{who}{amounts ? ` · ${inr(Number(amount))}` : ''}{status === 'draft' ? ` · ${t('pending')}` : ''}</div></div>
      ))}
      {rows.length > 3 ? <div class="text-slate-500">+{rows.length - 3}</div> : null}
    </div>
  );
}
