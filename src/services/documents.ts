// Staff documents with expiry dates: daily alerts and the expiry overview.
import type { App } from '../lib/app';
import { DOC_WARN_DAYS, STAFF_DOC_TYPES } from '../lib/config';
import { addDays, dmy, today } from '../lib/util';

export const REQUIRED_DOCS = Object.entries(STAFF_DOC_TYPES).filter(([, v]) => v[1]).map(([k]) => k);
export const docLabel = (k: string) => STAFF_DOC_TYPES[k]?.[0] ?? k;

/** Only the newest document of each type counts (an old expired police certificate replaced by a new one is fine) */
const LATEST = `d.status = 'valid' AND NOT EXISTS (SELECT 1 FROM staff_documents n WHERE n.staff_member_id = d.staff_member_id AND n.doc_type = d.doc_type AND n.status = 'valid'
  AND (COALESCE(n.expires_on, '9999-12-31') > COALESCE(d.expires_on, '9999-12-31') OR (COALESCE(n.expires_on, '9999-12-31') = COALESCE(d.expires_on, '9999-12-31') AND n.id > d.id)))`;

export async function expiring(app: App, within: number, scope: { sql: string; params: any[] }) {
  return app.db.all(
    `SELECT d.*, s.name AS staff_name, s.staff_code, s.phone AS staff_phone, s.status AS staff_status FROM staff_documents d JOIN staff_members s ON s.id = d.staff_member_id
     WHERE ${LATEST} AND d.expires_on IS NOT NULL AND d.expires_on <= ? AND s.status != 'inactive' AND ${scope.sql} ORDER BY d.expires_on LIMIT 500`,
    addDays(today(), within), ...scope.params,
  );
}

/** Working staff (available / on duty) missing a required document */
export async function missing(app: App, scope: { sql: string; params: any[] }) {
  const rows = await app.db.all(
    `SELECT s.id, s.name, s.staff_code, s.phone, s.status, (SELECT group_concat(DISTINCT doc_type) FROM staff_documents d WHERE d.staff_member_id = s.id AND d.status = 'valid') AS have
     FROM staff_members s WHERE s.status IN ('available','on_duty') AND ${scope.sql} ORDER BY s.status DESC, s.name LIMIT 2000`, ...scope.params,
  );
  return rows.map((r) => ({ ...r, lacks: REQUIRED_DOCS.filter((k) => !String(r.have ?? '').split(',').includes(k)) })).filter((r) => r.lacks.length);
}

export async function documentAlerts(app: App) {
  const t = today();
  const rows = await expiring(app, Math.max(...DOC_WARN_DAYS), { sql: '1=1', params: [] });
  let n = 0;
  for (const d of rows) {
    const expired = d.expires_on < t;
    const band = expired ? 'expired' : String(DOC_WARN_DAYS.filter((w) => d.expires_on <= addDays(t, w)).sort((a, b) => a - b)[0]);
    n += +(await app.alert('doc_expiry', `${expired ? 'Expired' : 'Expiring'}: ${docLabel(d.doc_type)} — ${d.staff_name} (${dmy(d.expires_on)})`, {
      level: expired || d.staff_status === 'on_duty' ? 'warning' : 'info', entity_id: d.entity_id, branch_id: d.branch_id,
      url: `/m/staff/${d.staff_member_id}`, dedupe_key: `doc-${d.id}-${band}`,
      body: expired ? 'Collect a renewed document before the next duty.' : 'Ask the staff member to renew it.',
    }));
  }
  return `${n} document alert(s)`;
}
