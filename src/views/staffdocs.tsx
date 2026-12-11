// Documents card on the staff page: list with expiry status and an upload form.
import type { App } from '../lib/app';
import { STAFF_DOC_TYPES } from '../lib/config';
import { addDays, dmy, today } from '../lib/util';
import { REQUIRED_DOCS, docLabel } from '../services/documents';
import { t } from '../i18n';

export function expiryTone(exp: string | null) {
  if (!exp) return ['slate', 'No expiry'];
  const d = today();
  if (exp < d) return ['red', 'Expired'];
  if (exp <= addDays(d, 30)) return ['amber', 'Expiring soon'];
  return ['green', 'Valid'];
}

const CLS: Record<string, string> = { red: 'bg-rose-50 text-rose-700', amber: 'bg-amber-50 text-amber-700', green: 'bg-emerald-50 text-emerald-700', slate: 'bg-slate-100 text-slate-600' };

export async function StaffDocs({ app, staff }: { app: App; staff: any }) {
  const docs = await app.db.all(`SELECT * FROM staff_documents WHERE staff_member_id = ? AND status = 'valid' ORDER BY doc_type, COALESCE(expires_on,'9999') DESC`, staff.id);
  const urls = new Map<number, string | null>();
  for (const d of docs) urls.set(d.id, await app.fileUrl(d.file_key));
  const have = new Set(docs.map((d) => d.doc_type));
  const lacks = REQUIRED_DOCS.filter((k) => !have.has(k));
  const seen = new Set<string>();
  const canEdit = app.can('care');
  return (
    <div class="card mb-4">
      <div class="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-3">
        <i data-lucide="file-badge" class="h-4 w-4 text-teal-600"></i><h2 class="font-semibold">{t('Documents & expiry')}</h2>
        {lacks.length ? <span class="ml-auto text-xs text-rose-600">{t('Missing')}: {lacks.map((k) => t(docLabel(k))).join(', ')}</span> : <span class="ml-auto text-xs text-emerald-700">✔ {t('All required documents on file')}</span>}
      </div>
      <div class="overflow-x-auto">
        <table class="tbl tbl-cards w-full"><thead><tr><th>{t('Document')}</th><th>{t('Reference')}</th><th>{t('Issued')}</th><th>{t('Expires')}</th><th>{t('Status')}</th><th></th></tr></thead><tbody>
          {docs.length ? docs.map((d) => {
            const old = seen.has(d.doc_type);
            seen.add(d.doc_type);
            const [tone, txt] = old ? ['slate', 'Replaced'] : expiryTone(d.expires_on);
            return (
              <tr class={old ? 'opacity-50' : ''}>
                <td data-label={t('Document')}>{t(docLabel(d.doc_type))}</td><td data-label={t('Reference')}>{d.reference ?? '—'}</td>
                <td data-label={t('Issued')}>{dmy(d.issued_on)}</td><td data-label={t('Expires')}>{d.expires_on ? dmy(d.expires_on) : '—'}</td>
                <td data-label={t('Status')}><span class={`rounded-full px-2 py-0.5 text-xs font-medium ${CLS[tone]}`}>{t(txt)}</span></td>
                <td class="whitespace-nowrap text-right">{urls.get(d.id) ? <a target="_blank" href={urls.get(d.id)!} class="text-sm text-teal-700 underline">{t('Open')}</a> : null}
                  {canEdit ? <form method="post" action={`/staff-documents/${d.id}/remove`} class="ml-2 inline" data-confirm={t('Remove this document?')} data-danger="1"><button class="text-xs text-rose-600">{t('Remove')}</button></form> : null}</td>
              </tr>
            );
          }) : <tr><td colspan={6} class="py-6 text-center text-sm text-slate-500">{t('No documents uploaded yet.')}</td></tr>}
        </tbody></table>
      </div>
      {canEdit ? (
        <form method="post" action={`/staff/${staff.id}/documents`} enctype="multipart/form-data" class="grid gap-2 border-t border-slate-100 p-4 sm:grid-cols-3 lg:grid-cols-6">
          <select name="doc_type" class="inp lg:col-span-2" required>{Object.entries(STAFF_DOC_TYPES).map(([k, [l, req, m]]) => <option value={k}>{t(l)}{req ? ' *' : ''}{m ? ` (${m} ${t('months')})` : ''}</option>)}</select>
          <input name="reference" class="inp" placeholder={t('Certificate no. (not Aadhaar no.)')} maxlength={60} />
          <input type="date" name="issued_on" class="inp" title={t('Issued on')} />
          <input type="date" name="expires_on" class="inp" title={t('Expires on (empty = from the standard validity)')} />
          <input type="file" name="file" class="inp" accept="image/*,application/pdf" />
          <button class="btn btn-p sm:col-span-3 lg:col-span-6">{t('Upload document')}</button>
        </form>
      ) : null}
    </div>
  );
}
