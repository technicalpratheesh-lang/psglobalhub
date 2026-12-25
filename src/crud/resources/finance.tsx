import type { App } from '../../lib/app';
import { t as tr } from '../../i18n';
// Finance: day book, cash & bank accounts, salary register, advances & loans.
import { Ticks } from '../../views/ticks';
import { bumpLedger } from '../../lib/cache';
import { PayParts } from '../../views/payparts';
import { F } from '../fields';
import { Opt } from '../options';
import { resource } from '../types';
import { t } from '../../i18n';
import { ShareBox } from '../../views/sharebox';
import { receiptLink } from '../../services/invoicing';
import { waNumber } from '../../services/bills';
import { UserError } from '../../lib/app';
import { ALL_CATEGORIES, INCOME_CATEGORIES, PAY_GROUPS } from '../../lib/config';
import { dmy, enumOptions, inr, label, round2, today } from '../../lib/util';
import { Badge, Card, Empty } from '../../views/ui';
import { EnteredBy, lastEdit } from '../../views/enteredby';
import { accountBalance, dupMessage, findDuplicate, record, voucherNo } from '../../services/ledger';

// Who the entry is about: the customer behind the invoice / bill / salary, and the staff allocated to them
const CUSTOMER_ID = `COALESCE(CASE t.link_type
  WHEN 'invoice' THEN (SELECT i.client_id FROM invoices i WHERE i.id = t.link_id)
  WHEN 'staff_bill' THEN (SELECT sb.client_id FROM staff_bills sb WHERE sb.id = t.link_id)
  WHEN 'salary' THEN (SELECT a.client_id FROM salaries sl JOIN assignments a ON a.id = sl.assignment_id WHERE sl.id = t.link_id)
  END, CASE WHEN t.party_type = 'client' THEN t.party_id END)`;
// the old register number goes with the name wherever staff are listed
const NAME_OLD = `s.name || COALESCE(' · Old #' || NULLIF(s.legacy_id, ''), '')`;
const STAFF_NAME = `COALESCE(
  (SELECT ${NAME_OLD} FROM invoices i JOIN assignments a ON a.id = i.assignment_id JOIN staff_members s ON s.id = a.staff_member_id WHERE t.link_type = 'invoice' AND i.id = t.link_id),
  (SELECT ${NAME_OLD} FROM staff_bills sb JOIN staff_members s ON s.id = sb.staff_member_id WHERE t.link_type = 'staff_bill' AND sb.id = t.link_id),
  (SELECT ${NAME_OLD} FROM staff_members s WHERE t.party_type = 'staff' AND s.id = t.party_id),
  (SELECT GROUP_CONCAT(DISTINCT ${NAME_OLD}) FROM assignments a JOIN staff_members s ON s.id = a.staff_member_id
     WHERE a.client_id = ${CUSTOMER_ID} AND a.status NOT IN ('cancelled','hold') AND a.start_date <= t.date AND COALESCE(a.end_date, '9999') >= t.date))`;

const two = (a: any, b: any) => <>{a ?? '—'}<div class="text-xs text-slate-500">{b ?? ''}</div></>;

export const accounts = resource({
  slug: 'accounts', table: 'accounts', title: 'Cash & bank accounts', singular: 'Account', module: 'finance', writeModule: 'finance.approve',
  afterSave: async (app) => { await bumpLedger(app); }, // opening balance / date change balances
  search: ['t.name', 't.type', 'e.name'],
  hasBranch: false, orderBy: 't.entity_id, t.name', select: ', e.code AS entity_code', joins: 'JOIN entities e ON e.id = t.entity_id',
  fields: () => [
    F.text('name', 'Account name', { required: true, placeholder: 'South Indian Bank — current a/c' }),
    F.select('type', 'Type', { cash: 'Cash', bank: 'Bank', upi: 'UPI', wallet: 'Wallet / petty cash' }, { required: true, default: 'bank' }),
    F.text('account_no_last4', 'Last 4 digits', { maxLength: 4 }),
    F.number('opening_balance', 'Opening balance (₹)', { min: undefined, default: 0 }),
    F.date('opening_date', 'Opening balance as of'),
    F.bool('active', 'Active', { default: 1 }),
  ],
  columns: [
    { key: 'entity_code', label: 'Entity' },
    { key: 'name', label: 'Account', render: (r) => <>{r.name}{r.account_no_last4 ? <span class="text-xs text-slate-500"> ••{r.account_no_last4}</span> : null}</> },
    { key: 'type', label: 'Type', render: (r) => label(r.type) },
    { key: 'balance', label: 'Balance (approved)', render: async (r, app) => <b>{inr(await accountBalance(app, r.id))}</b> },
    { key: 'active', label: 'Active', render: (r) => (r.active ? 'Yes' : 'No') },
  ],
  display: (r) => r.name,
  panels: async (app, r) => {
    const rows = await app.db.all(`SELECT * FROM transactions WHERE account_id = ? AND status = 'approved' ORDER BY date DESC, id DESC LIMIT 60`, r.id);
    const closings = await app.db.all('SELECT * FROM daily_closings WHERE account_id = ? ORDER BY date DESC LIMIT 15', r.id);
    const bal = await accountBalance(app, r.id);
    return (
      <div class="grid gap-4 xl:grid-cols-3">
        <Card title="Statement (approved, latest 60)" right={<span class="text-sm">Balance <b>{inr(bal)}</b></span>} cls="overflow-x-auto xl:col-span-2">
          <table class="tbl w-full"><thead><tr><th>Date</th><th>Voucher</th><th>Particulars</th><th class="text-right">In</th><th class="text-right">Out</th></tr></thead><tbody>
            {rows.length ? rows.map((t) => (
              <tr><td>{dmy(t.date)}</td><td><a class="text-teal-700" href={`/m/transactions/${t.id}`}>{t.voucher_no}</a></td><td>{two(ALL_CATEGORIES[t.category] ?? label(t.category), t.party_name)}</td>
                <td class="text-right text-emerald-700">{t.direction === 'in' ? inr(t.amount) : ''}</td><td class="text-right text-rose-700">{t.direction === 'out' ? inr(t.amount) : ''}</td></tr>
            )) : <Empty cols={5} text="No approved entries." />}
          </tbody></table>
        </Card>
        <div class="space-y-4">
          {app.can('finance.approve') ? (
            <form method="post" enctype="multipart/form-data" action={`/accounts/${r.id}/close-day`} class="card space-y-3 p-4">
              <h2 class="font-semibold">Daily closing / reconciliation</h2>
              <p class="text-xs text-slate-500">Enter the cash counted or the bank statement balance. Any difference alerts the owner.</p>
              <div><label class="text-xs text-slate-500">Date</label><input type="date" name="date" value={today()} class="inp" /></div>
              <div><label class="text-xs text-slate-500">Actual balance (₹)</label><input type="number" step="0.01" name="actual_balance" class="inp" required /></div>
              <div><label class="text-xs text-slate-500">Statement / photo</label><input type="file" name="evidence" class="inp" /></div>
              <input name="notes" class="inp" placeholder="Notes" />
              <button class="btn btn-p">Close day</button>
            </form>
          ) : null}
          <Card title="Recent closings">
            <div class="px-4 pb-4">{closings.length ? closings.map((c) => <div class="flex justify-between border-t py-1 text-sm"><span>{dmy(c.date)}</span><span class={Math.abs(c.difference) >= 1 ? 'font-medium text-rose-600' : 'text-emerald-700'}>{Math.abs(c.difference) >= 1 ? `Diff ${inr(c.difference)}` : 'Matched'}</span></div>) : <p class="text-sm text-slate-500">No closings yet.</p>}</div>
          </Card>
        </div>
      </div>
    );
  },
});

/** 📎 opens the receipt / proof on top of the page (public/vendor/docscan.js) */
const attachment = async (app: App, k: string | null) => {
  const url = k ? await app.fileUrl(k) : null;
  return url ? <a class="inline-flex items-center gap-1 whitespace-nowrap text-teal-700 underline" target="_blank" data-preview={/\.pdf$/i.test(k!) ? 'pdf' : 'image'} href={url}>📎 {tr('Preview')}</a> : <>—</>;
};

const DEPARTMENTS = Object.fromEntries(['Nursing', 'Office staff', 'Accounts', 'Marketing', 'Academy', 'Management'].map((d) => [d, d]));


export const transactions = resource({
  slug: 'transactions', table: 'transactions', title: 'Day book (receipts & payments)', singular: 'Entry', module: 'finance', alsoModules: ['finance.entry'], writeAlso: ['finance.entry'], headOffice: true,
  // people who only feed the day book see their own entries, never the books or totals
  scopeSql: (app) => {
    const s = app.access.scope('t', { headOffice: true });
    return app.access.ownEntriesOnly() ? { sql: `(${s.sql}) AND t.created_by = ?`, params: [...s.params, app.user!.id] } : s;
  },
  search: ['t.voucher_no', 't.reference', 't.party_name', 't.description'], orderBy: 't.date DESC, t.id DESC',
  select: `, a.name AS account_name, u.name AS creator_name, ${STAFF_NAME} AS allocated_staff,
    (SELECT c.name FROM clients c WHERE c.id = ${CUSTOMER_ID}) AS customer_name, (SELECT c.client_code FROM clients c WHERE c.id = ${CUSTOMER_ID}) AS customer_code, ${lastEdit('transactions')}`,
  joins: 'JOIN accounts a ON a.id = t.account_id LEFT JOIN users u ON u.id = t.created_by',
  fields: (_app, row) => [
    F.date('date', 'Date', { required: true, default: today() }),
    F.time('paid_time', 'Actual payment time', { help: 'The time shown in the bank or UPI app.' }),
    F.select('direction', 'Type', { in: 'Receipt (money in)', out: 'Payment (money out)' }, { required: true }),
    F.select('category', 'Category', ALL_CATEGORIES, { required: true }),
    F.number('amount', 'Amount (₹)', { required: true, min: 1, max: 10000000 }),
    F.select('account_id', 'Cash / bank account', Opt.accounts, { required: true }),
    F.select('mode', 'Mode', { cash: 'Cash', upi: 'UPI / GPay', neft: 'NEFT / IMPS', cheque: 'Cheque', card: 'Card' }),
    F.text('reference', 'Reference / UTR'),
    F.text('party_name', 'Received from / paid to'),
    F.text('counterparty_name', 'Payment sent by / GPay name', { maxLength: 100, help: 'Name shown in the bank or UPI app: who sent the money (receipts) or whose account received it (payments).' }),
    F.text('paid_for', 'Paid for (other business / person)', { maxLength: 100, placeholder: 'e.g. DearCare Services, Owner — personal', help: 'Only for “Paid for another business / person”: who this money was spent for.' }),
    F.select('party_type', 'Party type', enumOptions(['client', 'staff', 'student', 'faculty', 'vendor', 'other'])),
    F.select('client_party_id', 'Client name', async (app) => {
      const list = await Opt.clients(app);
      // an old entry may belong to a client who has since closed: keep that name choosable
      if (row?.party_type === 'client' && row.party_id && !list[row.party_id]) {
        const c = await app.db.find('clients', row.party_id);
        if (c) list[c.id] = `${c.name} · ${c.client_code}`;
      }
      return list;
    }, { virtual: true, showWhen: ['party_type', 'client'], initial: (r) => (r.party_type === 'client' ? r.party_id : ''), help: 'Choosing a client also fills the name and links this entry to the client.' }),
    F.select('staff_id', 'Staff member (links this payment to their profile)', Opt.staff, { virtual: true }),
    F.select('department', 'Department', DEPARTMENTS),
    F.select('batch_id', 'Academy batch (for batch P&L)', Opt.batches),
    F.textarea('description', 'Narration'),
    F.file('attachment_key', 'Bill / proof', { scan: true, help: 'Choose the screenshot or PDF first: the reference number, date and other details are filled in from it.' }),
    F.bool('allow_duplicate', 'This is not a duplicate (override the duplicate check)', { virtual: true }),
    // split payment (new entries only): part of the amount above paid/received another way, e.g. cash + UPI
    ...(row ? [] : [F.section('Split payment (optional) — e.g. part cash + part UPI'),
    F.select('split_account_id', 'Split: part paid / received in another account (optional)', Opt.accounts, { virtual: true }),
    F.number('split_amount', 'Split: amount in that account (₹) — taken out of the amount above', { virtual: true, max: 10000000 }),
    F.select('split_mode', 'Split: mode', { upi: 'UPI / GPay', cash: 'Cash', neft: 'NEFT / IMPS', cheque: 'Cheque', card: 'Card' }, { virtual: true }),
    F.text('split_reference', 'Split: reference / UTR', { virtual: true })]),
  ],
  columns: [
    { key: 'voucher_no', label: 'Receipt / voucher no.', render: (r) => two(<span class="whitespace-nowrap font-mono">{r.voucher_no}</span>, dmy(r.date)) },
    { key: 'party_name', label: 'Paid by / paid to', render: (r) => two(r.party_name, r.counterparty_name && r.counterparty_name !== r.party_name ? r.counterparty_name : '') },
    { key: 'customer_name', label: 'Customer', render: (r) => (r.customer_name ? two(r.customer_name, r.customer_code) : '—') },
    { key: 'allocated_staff', label: 'Staff allocated', render: (r) => r.allocated_staff ?? '—' },
    { key: 'category', label: 'Category', render: (r) => ALL_CATEGORIES[r.category] ?? label(r.category) },
    { key: 'account_name', label: 'Account' },
    { key: 'in', label: 'Receipt', render: (r) => (r.direction === 'in' ? <span class="font-medium text-emerald-700">{inr(r.amount)}</span> : '') },
    { key: 'out', label: 'Payment', render: (r) => (r.direction === 'out' ? <span class="font-medium text-rose-700">{inr(r.amount)}</span> : '') },
    { key: 'attachment_key', label: 'Attachment', render: (r, app) => attachment(app, r.attachment_key) },
    { key: 'status', label: 'Status', render: (r) => r.status === 'approved' && r.office_checked_at ? <Ticks tx={r} full /> : <span class="inline-flex flex-col gap-1"><Badge v={r.status} />{['draft', 'approved'].includes(r.status) ? <Ticks tx={r} /> : null}</span> },
    { key: 'creator_name', label: 'Entered / edited', render: (r) => <EnteredBy r={r} /> },
  ],
  customFilters: ['check', 'group'],
  chipRows: ['direction', 'group'],
  dateRange: true,
  summary: async (app, from, params) => {
    if (!app.can('finance') && !app.can('finance.check')) return null; // totals are not for those who only enter
    const x = await app.db.first<any>(`SELECT COALESCE(SUM(CASE WHEN t.direction = 'in' THEN t.amount END), 0) AS money_in, COALESCE(SUM(CASE WHEN t.direction = 'out' THEN t.amount END), 0) AS money_out ${from} AND t.status IN ('draft', 'approved')`, ...params);
    return (
      <div class="mb-3 grid grid-cols-3 gap-2 text-center">
        {([['Payment in', x.money_in, 'text-emerald-700'], ['Payment out', x.money_out, 'text-rose-700'], ['Balance', x.money_in - x.money_out, 'text-slate-800']] as const).map(([l, v, cls]) => (
          <div class="card p-2"><div class="text-xs text-slate-500">{tr(l)}</div><div class={`text-sm font-bold sm:text-lg ${cls}`}>{inr(v)}</div></div>
        ))}
      </div>
    );
  },
  filters: {
    check: ['Office check', { pending: 'Not checked yet', done: 'Checked' }],
    direction: ['Type', { in: 'Payment in', out: 'Payment out' }],
    group: ['Kind of payment', Object.fromEntries(Object.entries(PAY_GROUPS).map(([k, v]) => [k, v[0]]))],
    status: ['Status', enumOptions(['draft', 'approved', 'rejected', 'void'])],
    category: ['Category', ALL_CATEGORIES],
    account_id: ['Account', Opt.accounts],
  },
  where: (_a, q) => {
    const parts: string[] = []; const params: any[] = [];
    if (q.get('from')) { parts.push('t.date >= ?'); params.push(q.get('from')); }
    if (q.get('to')) { parts.push('t.date <= ?'); params.push(q.get('to')); }
    const g = PAY_GROUPS[q.get('group') ?? ''];
    if (g) { parts.push(`t.category IN (${g[1].map(() => '?').join(',')})`); params.push(...g[1]); }
    if (q.get('check') === 'pending') parts.push(`t.office_checked_at IS NULL AND t.status IN ('draft','approved')`);
    if (q.get('check') === 'done') parts.push('t.office_checked_at IS NOT NULL');
    return parts.length ? { sql: parts.join(' AND '), params } : null;
  },
  beforeSave: async (app, d, rec, form) => {
    if (rec && rec.status !== 'draft') throw new UserError('Approved entries are locked. Reject/void it and record a correct entry.');
    const acc = await app.db.find('accounts', d.account_id);
    if (!acc || acc.entity_id !== d.entity_id) throw new UserError('This account belongs to a different entity. Pick an account of the same entity as the branch.');
    if ((d.category in INCOME_CATEGORIES) !== (d.direction === 'in')) throw new UserError('Category does not match receipt/payment type.');
    if (d.category === 'external_payment' && !String(d.paid_for ?? '').trim()) throw new UserError('Say who this was paid for (another business or person) in “Paid for”.');
    if (d.category !== 'external_payment' && d.category !== 'inter_entity_out') d.paid_for = d.paid_for || null;
    d.amount = round2(d.amount);
    const staffId = Number(form.get('staff_id') ?? 0);
    // the client list counts only while the party type is Client (or was left empty)
    const clientId = !d.party_type || d.party_type === 'client' ? Number(form.get('client_party_id') ?? 0) : 0;
    if (clientId) {
      if (staffId) throw new UserError('Choose either a client or a staff member, not both.');
      const cl = await app.db.find('clients', clientId);
      if (!cl || cl.entity_id !== d.entity_id) throw new UserError('This client belongs to a different business. Pick a client of the same business as the branch.');
      Object.assign(d, { party_type: 'client', party_id: cl.id, party_name: String(d.party_name ?? '').trim() || cl.name });
    } else if (rec && ((d.party_type ?? null) !== (rec.party_type ?? null) || (d.party_type === 'client' && form.has('client_party_id')))) {
      d.party_id = null; // the old link no longer applies
    }
    if (staffId) {
      if (!(String(staffId) in await Opt.staff(app)) && !(String(staffId) in await Opt.allStaff(app))) throw new UserError('Pick a staff member from the list.');
      const st = await app.db.find('staff_members', staffId);
      if (!st) throw new UserError('Pick a staff member from the list.');
      Object.assign(d, { party_type: 'staff', party_id: st.id, party_name: String(d.party_name ?? '').trim() || st.name });
    }
    const split = round2(Number(form.get('split_amount') ?? 0) || 0);
    if (!rec && split > 0) {
      const sacc = Number(form.get('split_account_id') ?? 0);
      if (!sacc) throw new UserError('Split: choose the second account.');
      if (sacc === Number(d.account_id)) throw new UserError('Split: the second part must go to a different account (e.g. cash + bank).');
      const s2 = await app.db.find('accounts', sacc);
      if (!s2 || s2.entity_id !== d.entity_id) throw new UserError('Split: the second account belongs to a different entity.');
      if (split >= d.amount) throw new UserError(`Split: the second part (${inr(split)}) must be less than the total amount (${inr(d.amount)}).`);
      d.amount = round2(d.amount - split); // this entry keeps the first part; the second part is saved after it
    }
    if (!form.get('allow_duplicate')) {
      const dup = await findDuplicate(app, { ...(d as any), link_type: rec?.link_type, link_id: rec?.link_id }, rec?.id ?? 0);
      if (dup) throw new UserError(dupMessage(dup));
    }
    if (!rec) { d.voucher_no = await voucherNo(app, d.entity_id, d.direction); d.status = 'draft'; d.created_by = app.user!.id; }
  },
  afterSave: async (app, id, d, creating, form) => {
    const split = round2(Number(form?.get('split_amount') ?? 0) || 0);
    if (!creating || split <= 0) return;
    const MODE: Record<string, string> = { cash: 'Cash', upi: 'UPI', neft: 'Bank', cheque: 'Cheque', card: 'Card' };
    const mode2 = String(form!.get('split_mode') ?? '') || 'upi';
    const label = `${MODE[d.mode ?? ''] ?? 'Part'} ${inr(d.amount)} + ${MODE[mode2] ?? 'Part'} ${inr(split)}`;
    const first = await app.db.find('transactions', id);
    const id2 = await record(app, {
      entity_id: first.entity_id, branch_id: first.branch_id, account_id: Number(form!.get('split_account_id')), date: first.date, direction: first.direction,
      category: first.category, amount: split, mode: mode2, reference: String(form!.get('split_reference') ?? '').trim() || null, party_name: first.party_name,
      party_type: first.party_type, party_id: first.party_id, paid_time: first.paid_time, department: first.department, batch_id: first.batch_id, attachment_key: first.attachment_key, allow_duplicate: true,
      description: `${first.description ? first.description + ' · ' : ''}Split 2/2: ${label}`,
    });
    await app.db.run(`UPDATE transactions SET split_group = ?, description = ? WHERE id = ?`, id, `${first.description ? first.description + ' · ' : ''}Split 1/2: ${label}`, id);
    await app.db.run(`UPDATE transactions SET split_group = ? WHERE id = ?`, id, id2);
  },
  actions: (app, r) => {
    const a: any[] = r.direction === 'in' && r.status !== 'rejected'
      ? [{ label: 'Receipt (print / PDF)', href: `/transactions/${r.id}/receipt`, blank: true }, ...(['draft', 'approved'].includes(r.status) ? [{ label: 'Share receipt', href: '#share' }] : [])]
      : [{ label: 'Voucher (print / PDF)', href: `/transactions/${r.id}/print`, blank: true }];
    if (['draft', 'approved'].includes(r.status) && !r.office_checked_at && app.can('finance.check') && (r.created_by !== app.user?.id || app.access.isOwner))
      a.push({ label: 'Mark office-checked', href: `/transactions/${r.id}/check`, post: true, style: 'p' });
    if (r.office_checked_at && app.access.mayApprove('money')) a.push({ label: 'Remove office check', href: `/transactions/${r.id}/uncheck`, post: true, confirm: 'Remove the office check from this entry?' });
    if (app.access.mayApprove('money')) {
      if (r.status === 'draft') a.push({ label: 'Approve', href: `/transactions/${r.id}/approve`, post: true, style: 'p' });
      if (['draft', 'approved'].includes(r.status)) a.push({ label: r.status === 'draft' ? 'Reject' : 'Void', href: `/transactions/${r.id}/reject`, post: true, style: 'd', confirm: 'This reverses any linked invoice/fee/salary update. Continue?' });
    }
    return a;
  },
  display: (r) => `${r.voucher_no} · ${inr(r.amount)}`,
  panels: async (app, r) => {
    if (r.direction !== 'in' || !['draft', 'approved'].includes(r.status)) return null;
    const ent = await app.db.find('entities', r.entity_id);
    const party = r.party_type === 'client' && r.party_id ? await app.db.first<any>('SELECT phone, email FROM clients WHERE id = ?', r.party_id)
      : r.party_type === 'student' && r.party_id ? await app.db.first<any>('SELECT phone, email FROM students WHERE id = ?', r.party_id) : null;
    const phone = party?.phone ?? null;
    const link = await receiptLink(app, r, new URL(app.c!.req.url).origin);
    return <div id="share" class="space-y-2">{r.status === 'draft' ? <div class="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">{t('Pending verification — the customer\'s receipt says "Received"; in the system this payment counts only after the owner, a manager or an accountant approves it. If it is rejected, the customer\'s link shows the receipt as cancelled.')}</div> : null}<ShareBox url={link} wa={waNumber(phone)} email={party?.email} title={`${ent.name} — Receipt ${r.voucher_no}`} text={`${ent.name} — Receipt ${r.voucher_no}: ${inr(r.amount)} received${r.party_name ? ` from ${r.party_name}` : ''} on ${dmy(r.date)}. Thank you.`} /></div>;
  },
});

export const salaries = resource({
  slug: 'salaries', table: 'salaries', title: 'Salary register', singular: 'Salary', module: 'payroll', headOffice: true, canCreate: false, hasEntity: false, hasBranch: false, // owner fields stay as generated
  search: ['t.payee_name', 't.legacy_ref'], orderBy: 't.period_end DESC',
  select: `, (SELECT legacy_id FROM staff_members s WHERE t.payee_type = 'staff' AND s.id = t.payee_id) AS payee_old`,
  fields: () => [
    F.text('payee_name', 'Payee', { readonly: true }),
    F.number('units', 'Days / sessions / hours', { readonly: true }),
    F.number('rate', 'Rate (₹)', { readonly: true }),
    F.number('gross', 'Gross (₹)', { readonly: true }),
    F.number('allowances', 'Allowances / incentive (₹)'),
    F.number('advance_deduction', 'Advance recovery (₹)'),
    F.number('other_deduction', 'Other deduction (₹)'),
    F.textarea('breakdown', 'Breakdown / notes'),
  ],
  columns: [
    { key: 'payee_name', label: 'Payee', render: (r) => two(r.payee_name, [label(r.payee_type), r.payee_old ? `Old #${r.payee_old}` : null].filter(Boolean).join(' · ')) },
    { key: 'period', label: 'Period', render: (r) => `${dmy(r.period_start)} – ${dmy(r.period_end)}` },
    { key: 'units', label: 'Worked', render: (r) => `${Number(r.units)} ${r.unit_label}` },
    { key: 'gross', label: 'Gross', render: (r) => inr(r.gross) },
    { key: 'net', label: 'Net', render: (r) => <b>{inr(r.net)}</b> },
    { key: 'due_on', label: 'Due', render: (r) => dmy(r.due_on) },
    { key: 'status', label: 'Status', render: (r) => <Badge v={r.status} /> },
  ],
  filters: { status: ['Status', enumOptions(['draft', 'approved', 'paid', 'cancelled', 'history'])], payee_type: ['Payee', { staff: 'Staff / nurses', faculty: 'Faculty' }] },
  scopeSql: (app) => app.access.scope('t', { headOffice: true }),
  beforeSave: async (_app, d, rec) => {
    if (!rec || rec.status !== 'draft') throw new UserError('Only draft salaries can be edited.');
    d.net = round2(Number(rec.gross) + Number(d.allowances ?? 0) - Number(d.advance_deduction ?? 0) - Number(d.other_deduction ?? 0));
    if (d.net < 0) throw new UserError('Deductions exceed the salary.');
  },
  actions: (app, r) => {
    const a: any[] = [{ label: 'Payslip', href: `/salaries/${r.id}/slip`, blank: true }];
    if (r.transaction_id) a.push({ label: 'Salary voucher', href: `/transactions/${r.transaction_id}/print`, blank: true });
    if (r.status === 'draft' && app.access.mayApprove('money')) {
      a.push({ label: 'Approve', href: `/salaries/${r.id}/approve`, post: true, style: 'p' });
      a.push({ label: 'Cancel', href: `/salaries/${r.id}/cancel`, post: true, style: 'd', confirm: 'Cancel this salary?' });
    }
    return a;
  },
  panels: async (app, r) => {
    if (r.status !== 'approved' || !app.can('finance.approve')) return null;
    const acc = await Opt.accounts(app);
    return (
      <form method="post" action={`/salaries/${r.id}/pay`} class="card max-w-3xl space-y-3 p-4">
        <h2 class="font-semibold">Pay {inr(r.net)} to {r.payee_name}</h2>
        <div><label class="text-xs text-slate-500">Date</label><input type="date" name="date" value={today()} class="inp !w-auto" /></div>
        <PayParts accounts={acc} total={Number(r.net)} />
        <button class="btn btn-p">Record payment</button>
      </form>
    );
  },
  display: (r) => `${r.payee_name} · ${dmy(r.period_end)}`,
});

export const advances = resource({
  slug: 'advances', table: 'advances', title: 'Advances & staff loans', singular: 'Advance', module: 'payroll', headOffice: true, canEdit: false,
  search: ['t.payee_name', 't.notes'], orderBy: 't.date DESC',
  select: `, (SELECT legacy_id FROM staff_members s WHERE t.payee_type = 'staff' AND s.id = t.payee_id) AS payee_old`,
  fields: () => [
    F.select('payee', 'Paid to', async (app) => {
      const s = await Opt.staff(app);
      const f = await Opt.faculty(app);
      return { ...Object.fromEntries(Object.entries(s).map(([k, v]) => [`staff:${k}`, `Staff · ${v}`])), ...Object.fromEntries(Object.entries(f).map(([k, v]) => [`faculty:${k}`, `Faculty · ${v}`])) };
    }, { required: true, virtual: true }),
    F.select('kind', 'Kind', { advance: 'Salary advance (recover from next salary)', loan: 'Loan (recover in instalments)' }, { required: true, default: 'advance' }),
    F.date('date', 'Date', { required: true, default: today() }),
    F.number('amount', 'Amount (₹)', { required: true, min: 1 }),
    F.select('account_id', 'Paid from account', Opt.accounts, { required: true, virtual: true }),
    F.textarea('notes', 'Notes'),
  ],
  columns: [
    { key: 'date', label: 'Date', render: (r) => dmy(r.date) },
    { key: 'payee_name', label: 'Payee', render: (r) => two(r.payee_name, [label(r.payee_type), r.payee_old ? `Old #${r.payee_old}` : null].filter(Boolean).join(' · ')) },
    { key: 'kind', label: 'Kind', render: (r) => label(r.kind) },
    { key: 'amount', label: 'Amount', render: (r) => inr(r.amount) },
    { key: 'recovered', label: 'Recovered', render: (r) => inr(r.recovered) },
    { key: 'balance', label: 'Balance', render: (r) => <b class={r.amount - r.recovered > 0 ? 'text-rose-600' : ''}>{inr(r.amount - r.recovered)}</b> },
  ],
  beforeSave: async (app, d, _rec, form) => {
    const [type, id] = String(form.get('payee')).split(':');
    const p = await app.db.find(type === 'staff' ? 'staff_members' : 'faculties', Number(id));
    if (!p) throw new UserError('Choose who received the advance.');
    Object.assign(d, { payee_type: type, payee_id: p.id, payee_name: p.name });
    const acc = await app.db.find('accounts', Number(form.get('account_id')));
    if (!acc || acc.entity_id !== d.entity_id) throw new UserError('Pay from an account of the same entity as the branch.');
  },
  afterSave: async (app, id, d, _c, form) => {
    const tx = await record(app, {
      entity_id: d.entity_id, branch_id: d.branch_id, account_id: Number(form.get('account_id')), date: d.date, direction: 'out', category: 'staff_advance',
      amount: d.amount, party_name: d.payee_name, party_type: d.payee_type, party_id: d.payee_id, link_type: 'advance', link_id: id, description: `${label(d.kind)} — ${d.notes ?? ''}`,
    });
    await app.db.update('advances', id, { transaction_id: tx });
  },
  display: (r) => `${r.payee_name} · ${inr(r.amount)}`,
});
