// Risk & fraud checks: patterns worth a second look. Each check explains why it matters and links to the records.
// A hit is not proof of wrongdoing; it is a list of things to verify.
import type { App } from '../lib/app';
import { ALL_CATEGORIES } from '../lib/config';
import { addDays, dmy, inr, label, today } from '../lib/util';

export type Check = { key: string; level: 'red' | 'amber'; title: string; why: string; rows: { text: string; sub?: string; url: string }[]; total: number };

export async function runChecks(app: App, from: string, to: string): Promise<Check[]> {
  const ts = app.access.scope('t', { headOffice: true });
  const as = app.access.scope('a');
  const out: Check[] = [];
  const add = (c: Omit<Check, 'total'> & { total?: number }) => out.push({ ...c, total: c.total ?? c.rows.length });

  // 1. Check-ins far from the client's home, repeatedly
  const geo = await app.db.all(
    `SELECT x.staff_member_id AS sid, s.name, COUNT(*) AS n, MAX(x.check_in_distance) AS far, MAX(x.date) AS last FROM attendances x JOIN assignments a ON a.id = x.assignment_id JOIN staff_members s ON s.id = x.staff_member_id
     WHERE x.geo_flag = 1 AND x.date BETWEEN ? AND ? AND ${as.sql} GROUP BY x.staff_member_id HAVING n >= 2 ORDER BY n DESC LIMIT 50`, from, to, ...as.params,
  );
  add({ key: 'geo', level: 'red', title: 'Check-ins far from the client\'s home', why: 'A nurse checking in outside the geofence again and again may not be at the duty.',
    rows: geo.map((g) => ({ text: `${g.name} — ${g.n} times`, sub: `up to ${g.far} m away · last ${dmy(g.last)}`, url: `/m/staff/${g.sid}` })) });

  // 2. Nurses with the field app who never check in from it (all attendance typed by the office)
  const office = await app.db.all(
    `SELECT s.id, s.name, COUNT(*) AS n FROM attendances x JOIN assignments a ON a.id = x.assignment_id JOIN staff_members s ON s.id = x.staff_member_id
     WHERE s.user_id IS NOT NULL AND x.status = 'present' AND x.date BETWEEN ? AND ? AND ${as.sql}
     GROUP BY s.id HAVING n >= 10 AND SUM(x.check_in_at IS NOT NULL) = 0 ORDER BY n DESC LIMIT 50`, from, to, ...as.params,
  );
  add({ key: 'office', level: 'amber', title: 'Attendance never confirmed from the field app', why: 'These nurses have a login but every present day was marked by the office. Ask them to check in with GPS.',
    rows: office.map((o) => ({ text: o.name, sub: `${o.n} present days, 0 GPS check-ins`, url: `/m/staff/${o.id}` })) });

  // 3. Same nurse marked present on two duties the same day
  const dbl = await app.db.all(
    `SELECT x.staff_member_id AS sid, s.name, x.date, COUNT(*) AS n FROM attendances x JOIN assignments a ON a.id = x.assignment_id JOIN staff_members s ON s.id = x.staff_member_id
     WHERE x.status IN ('present','half_day') AND x.date BETWEEN ? AND ? AND ${as.sql} GROUP BY x.staff_member_id, x.date HAVING n > 1 ORDER BY x.date DESC LIMIT 50`, from, to, ...as.params,
  );
  add({ key: 'double', level: 'red', title: 'Present on two duties the same day', why: 'One nurse cannot do two duties at once — one client may be billed, or a salary paid, for days not worked.',
    rows: dbl.map((d) => ({ text: `${d.name} — ${dmy(d.date)}`, sub: `${d.n} duties`, url: `/m/staff/${d.sid}` })) });

  // 4. Salary days higher than attendance
  const sal = await app.db.all(
    `SELECT t.id, t.payee_name, t.units, t.period_start, t.period_end,
       (SELECT COALESCE(SUM(CASE x.status WHEN 'present' THEN 1 WHEN 'half_day' THEN 0.5 ELSE 0 END),0) FROM attendances x WHERE x.assignment_id = t.assignment_id AND x.date BETWEEN t.period_start AND t.period_end) AS worked
     FROM salaries t WHERE t.assignment_id IS NOT NULL AND t.status IN ('draft','approved','paid') AND t.period_end BETWEEN ? AND ? AND ${ts.sql}
     AND t.units > (SELECT COALESCE(SUM(CASE x.status WHEN 'present' THEN 1 WHEN 'half_day' THEN 0.5 ELSE 0 END),0) FROM attendances x WHERE x.assignment_id = t.assignment_id AND x.date BETWEEN t.period_start AND t.period_end) + 0.01
     ORDER BY t.period_end DESC LIMIT 50`, from, to, ...ts.params,
  );
  add({ key: 'salary', level: 'red', title: 'Salary days higher than attendance', why: 'The salary was edited to more days than the attendance shows.',
    rows: sal.map((x) => ({ text: `${x.payee_name} — ${Number(x.units)} days paid, ${Number(x.worked)} worked`, sub: `${dmy(x.period_start)} – ${dmy(x.period_end)}`, url: `/m/salaries/${x.id}` })) });

  // 5. The same reference used twice
  const refs = await app.db.all(
    `SELECT t.reference, t.entity_id, COUNT(*) AS n, SUM(t.amount) AS amt, MIN(t.id) AS id, group_concat(t.voucher_no, ', ') AS vouchers FROM transactions t
     WHERE t.reference IS NOT NULL AND TRIM(t.reference) != '' AND t.status NOT IN ('void','rejected') AND t.date BETWEEN ? AND ? AND t.transfer_group IS NULL AND ${ts.sql}
     GROUP BY t.entity_id, LOWER(TRIM(t.reference)) HAVING n > 1 ORDER BY n DESC LIMIT 50`, from, to, ...ts.params,
  );
  add({ key: 'dupref', level: 'red', title: 'The same UTR / cheque reference used more than once', why: 'One bank payment recorded twice inflates receipts, or pays the same bill twice.',
    rows: refs.map((x) => ({ text: `${x.reference} — ${x.n} entries (${inr(x.amt)})`, sub: x.vouchers, url: `/m/transactions?q=${encodeURIComponent(x.reference)}` })) });

  // 6. Same amount, same party, same day, no reference
  const twins = await app.db.all(
    `SELECT t.party_name, t.amount, t.date, COUNT(*) AS n, group_concat(t.voucher_no, ', ') AS vouchers FROM transactions t
     WHERE (t.reference IS NULL OR TRIM(t.reference) = '') AND t.party_name IS NOT NULL AND t.status NOT IN ('void','rejected') AND t.date BETWEEN ? AND ? AND t.transfer_group IS NULL AND ${ts.sql}
     GROUP BY t.entity_id, t.direction, t.party_name, t.amount, t.date HAVING n > 1 ORDER BY t.date DESC LIMIT 50`, from, to, ...ts.params,
  );
  add({ key: 'twins', level: 'amber', title: 'Same party, same amount, same day', why: 'Possibly entered twice. Check the vouchers.',
    rows: twins.map((x) => ({ text: `${x.party_name} — ${inr(x.amount)} × ${x.n}`, sub: `${dmy(x.date)} · ${x.vouchers}`, url: `/m/transactions?q=${encodeURIComponent(x.party_name)}` })) });

  // 7. Approved entries later changed or voided
  const edited = await app.db.all(
    `SELECT l.subject_id AS id, l.created_at, l.before_json, l.after_json, u.name AS who, t.voucher_no, t.amount FROM audit_logs l JOIN transactions t ON t.id = l.subject_id LEFT JOIN users u ON u.id = l.user_id
     WHERE l.subject_type = 'transactions' AND l.created_at >= ? AND l.created_at < date(?, '+1 day') AND l.action = 'updated' AND t.approved_at IS NOT NULL AND l.created_at > t.approved_at AND ${ts.sql}
     AND (l.after_json LIKE '%"amount"%' OR l.after_json LIKE '%"account_id"%' OR l.after_json LIKE '%"date"%' OR l.after_json LIKE '%"status":"void"%')
     ORDER BY l.created_at DESC LIMIT 50`, from, to, ...ts.params,
  );
  add({ key: 'edited', level: 'red', title: 'Approved entries changed or voided afterwards', why: 'Money entries should not change after approval. Every change below is in the audit log.',
    rows: edited.map((x) => {
      let what = '';
      try { const a = JSON.parse(x.after_json ?? '{}'); const b = JSON.parse(x.before_json ?? '{}'); what = Object.keys(a).filter((k) => k !== 'updated_at').map((k) => `${label(k)}: ${b[k] ?? '—'} → ${a[k] ?? '—'}`).join('; '); } catch { /* ignore */ }
      return { text: `${x.voucher_no} by ${x.who ?? 'system'}`, sub: `${dmy(x.created_at, true)} · ${what}`.slice(0, 160), url: `/m/transactions/${x.id}` };
    }) });

  // 8. Cash shortages at daily closing
  const short = await app.db.all(
    `SELECT d.*, a.name AS account_name, u.name AS who FROM daily_closings d JOIN accounts a ON a.id = d.account_id LEFT JOIN users u ON u.id = d.closed_by
     WHERE d.difference < -0.5 AND d.date BETWEEN ? AND ? AND ${app.access.scope('a', { hasBranch: false }).sql} ORDER BY d.date DESC LIMIT 50`,
    from, to, ...app.access.scope('a', { hasBranch: false }).params,
  );
  add({ key: 'short', level: 'red', title: 'Cash short at daily closing', why: 'Counted cash was less than the books.',
    rows: short.map((x) => ({ text: `${x.account_name} — short ${inr(-x.difference)}`, sub: `${dmy(x.date)} · closed by ${x.who ?? '—'}`, url: `/m/accounts/${x.account_id}` })) });

  // 9. Cash collected but the cash book not closed for 3+ days
  const ac = app.access.scope('a', { hasBranch: false });
  const unclosed = await app.db.all(
    `SELECT a.id, a.name, (SELECT MAX(date) FROM daily_closings d WHERE d.account_id = a.id) AS last_close,
       (SELECT COALESCE(SUM(amount),0) FROM transactions t WHERE t.account_id = a.id AND t.direction = 'in' AND t.status != 'void' AND t.date >= ?) AS recent_in
     FROM accounts a WHERE a.type = 'cash' AND a.active = 1 AND ${ac.sql}`, addDays(today(), -7), ...ac.params,
  );
  add({ key: 'cash', level: 'amber', title: 'Cash taken in but not handed over / counted', why: 'Cash came in during the last 7 days but nobody has closed (counted) this cash book for 3 days or more.',
    rows: unclosed.filter((x) => x.recent_in > 0 && (!x.last_close || x.last_close < addDays(today(), -3)))
      .map((x) => ({ text: `${x.name} — ${inr(x.recent_in)} received in 7 days`, sub: x.last_close ? `last counted ${dmy(x.last_close)}` : 'never counted', url: `/m/accounts/${x.id}` })) });

  // 10. Entries approved by the person who made them (only the owner may)
  const self = await app.db.all(
    `SELECT t.id, t.voucher_no, t.amount, t.category, u.name AS who, u.role FROM transactions t JOIN users u ON u.id = t.created_by
     WHERE t.approved_by = t.created_by AND t.date BETWEEN ? AND ? AND ${ts.sql} ORDER BY t.date DESC LIMIT 50`, from, to, ...ts.params,
  );
  add({ key: 'self', level: 'amber', title: 'Entries approved by the same person who made them', why: 'Only the owner may approve their own entries. A long list means the maker–checker control is being skipped.',
    rows: self.map((x) => ({ text: `${x.voucher_no} — ${inr(x.amount)}`, sub: `${ALL_CATEGORIES[x.category] ?? label(x.category)} · ${x.who}${x.role === 'owner' ? ' (owner)' : ''}`, url: `/m/transactions/${x.id}` })) });

  return out;
}
