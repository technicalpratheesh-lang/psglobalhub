// The detail blocks of the client receipt and the staff salary / payment voucher (layout agreed Dec 2026):
// Service details · Payment details · Office verification. Empty rows are left out by sectionsHtml.
import type { App } from '../lib/app';
import { ALL_CATEGORIES, PAY_GROUPS, SERVICE_TYPES } from '../lib/config';
import { dmy, inr, label, monthsDays, diffDays } from '../lib/util';
import { advanceBalance } from './payroll';
import type { DocSection, VoucherData } from '../views/docs';

const SHIFT: Record<string, string> = { '24h': '24 hours (live-in)', day_12h: '12 hours — day', night_12h: '12 hours — night', hourly: 'Hourly' };
const MODE: Record<string, string> = { cash: 'Cash', upi: 'UPI / GPay', neft: 'Bank transfer', cheque: 'Cheque', card: 'Card' };
export const modeName = (m: string | null | undefined) => (m ? MODE[m] ?? label(m) : null);
const period = (a?: string | null, b?: string | null) => (a && b ? `${dmy(a)} → ${dmy(b)} · ${monthsDays(Math.abs(diffDays(a, b)) + 1)}` : null);

async function duty(app: App, id: number | null | undefined) {
  if (!id) return null;
  return app.db.first<any>(`SELECT a.*, c.name AS client_name, c.client_code, c.legacy_id AS client_legacy, c.location AS client_location, c.service_type AS client_service,
      s.name AS staff_name, s.staff_code || COALESCE(' · Old #' || NULLIF(s.legacy_id, ''), '') AS staff_code, s.grade, s.designation
    FROM assignments a JOIN clients c ON c.id = a.client_id JOIN staff_members s ON s.id = a.staff_member_id WHERE a.id = ?`, id).catch(() => null);
}

/** Office verification block: shared by receipts and vouchers */
async function office(app: App, tx: any, refLabel: string): Promise<DocSection> {
  const names = await app.db.all<any>(`SELECT id, name FROM users WHERE id IN (?, ?, ?)`, tx.created_by ?? 0, tx.office_checked_by ?? 0, tx.approved_by ?? 0);
  const n = (id: any) => names.find((x) => x.id === id)?.name ?? null;
  const final = tx.status === 'approved', cancelled = ['rejected', 'void'].includes(tx.status);
  const cross = tx.office_checked_at ? `✓ ${n(tx.office_checked_by) ?? tx.office_checked_name ?? 'Checked'} · ${dmy(tx.office_checked_at)}` : tx.office_checked_name ? `✓ ${tx.office_checked_name}` : '… Not yet';
  return ['Office verification', [
    ['Status', cancelled ? 'Cancelled' : final ? '✓ Final' : '… Pending verification'],
    [refLabel, tx.voucher_no],
    ['Entered by', n(tx.created_by)],
    ['Updated', tx.updated_at ? dmy(tx.updated_at, true) : null],
    ['Cross verify', cancelled ? null : cross],
    ['MD final', cancelled ? null : final ? `✓ ${n(tx.approved_by) ?? 'Approved'}${tx.approved_at ? ' · ' + dmy(tx.approved_at) : ''}` : '… Not yet'],
  ]];
}

/** Client receipt: service + payment + office blocks */
export async function receiptSections(app: App, tx: any, parts?: any[]): Promise<{ sections: DocSection[]; clientId: string | null; location: string | null }> {
  let inv: any = null;
  if (tx.link_type === 'invoice' && tx.link_id) inv = await app.db.find('invoices', tx.link_id);
  const d = await duty(app, inv?.assignment_id ?? (tx.link_type === 'assignment' ? tx.link_id : null));
  const client = d ? null : tx.party_type === 'client' && tx.party_id ? await app.db.find('clients', tx.party_id) : inv?.client_id ? await app.db.find('clients', inv.client_id) : null;
  const acct = await app.db.value<string>('SELECT name FROM accounts WHERE id = ?', tx.account_id);
  const all = parts && parts.length > 1 ? parts : [tx];
  const sections: DocSection[] = [
    ['Service details', [
      ['Client ID', d?.client_code ?? client?.client_code],
      ['Location', d?.client_location ?? client?.location],
      ['Service period', period(inv?.period_start, inv?.period_end)],
      ['Payment sent by', tx.counterparty_name && tx.counterparty_name !== tx.party_name ? tx.counterparty_name : null],
      ['Assigned staff', d ? `${d.staff_name} (${d.staff_code})` : null],
      ['Service type', SERVICE_TYPES[d?.service_type ?? client?.service_type ?? ''] ?? null],
      ['Duty hours', d ? SHIFT[d.shift] ?? label(d.shift) : null],
      ['Staff category', d ? d.grade ?? d.designation : null],
    ]],
    ['Payment details', [
      ['Payment method', all.map((p) => modeName(p.mode)).filter(Boolean).join(' + ') || null],
      ['Received bank / account', acct],
      ['Purpose', ALL_CATEGORIES[tx.category] ?? label(tx.category)],
      ['Transaction / UTR ref', all.map((p) => p.reference).filter(Boolean).join(', ') || null],
    ]],
    await office(app, tx, 'Receipt ref'),
  ];
  return { sections, clientId: d?.client_code ?? client?.client_code ?? null, location: d?.client_location ?? client?.location ?? null };
}

/** Malayalam line under the purpose on the voucher */
const PURPOSE_ML: Record<string, string> = {
  salary: 'ശമ്പളം', salary_advance: 'ശമ്പള അഡ്വാൻസ്', staff_loan: 'സ്റ്റാഫ് ലോൺ', staff_salary: 'ശമ്പളം', faculty_salary: 'അധ്യാപക ശമ്പളം', office_salary: 'ഓഫീസ് ശമ്പളം',
  staff_advance: 'സ്റ്റാഫ് അഡ്വാൻസ്', staff_incentive: 'ഇൻസെന്റീവ് / ബോണസ്', field_allowance: 'ഫീൽഡ് അലവൻസ്', travel: 'യാത്രാച്ചെലവ്', rent: 'വാടക',
  utilities: 'കറന്റ് / ഇന്റർനെറ്റ് / ഫോൺ', marketing: 'പരസ്യം', training_material: 'പരിശീലന സാമഗ്രികൾ', refund: 'റീഫണ്ട്', office_expense: 'ഓഫീസ് ചെലവ്',
  stationery: 'സ്റ്റേഷനറി', staff_food: 'സ്റ്റാഫ് ഭക്ഷണം', donation: 'സംഭാവന', bank_charges: 'ബാങ്ക് ചാർജ്', tax: 'നികുതി', contra_out: 'അക്കൗണ്ട് മാറ്റം (കോൺട്രാ)',
  inter_entity_out: 'മറ്റൊരു സ്ഥാപനത്തിലേക്ക്', loan_repayment: 'ലോൺ തിരിച്ചടവ്', external_payment: 'മറ്റൊരാൾക്ക് വേണ്ടി നൽകിയത്', other_expense: 'മറ്റു ചെലവ്',
};
const clock = (t?: string | null) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(t ?? '');
  return m ? `${String((Number(m[1]) % 12) || 12).padStart(2, '0')}:${m[2]} ${Number(m[1]) < 12 ? 'AM' : 'PM'}` : null;
};

/** Staff salary voucher (or any payment out): purpose first, one field per fact, then duty, bank and approval blocks */
export async function voucherData(app: App, tx: any): Promise<VoucherData> {
  const ent = await app.db.find('entities', tx.entity_id);
  const sal = tx.link_type === 'salary' && tx.link_id ? await app.db.find('salaries', tx.link_id) : null;
  const adv = tx.link_type === 'advance' && tx.link_id ? await app.db.find('advances', tx.link_id) : null;
  const d = await duty(app, sal?.assignment_id);
  const staffId = sal?.payee_type === 'staff' ? sal.payee_id : tx.party_type === 'staff' ? tx.party_id : null;
  const staff = staffId ? await app.db.find('staff_members', staffId) : null;
  const faculty = tx.party_type === 'faculty' && tx.party_id ? await app.db.find('faculties', tx.party_id) : null;
  const acct = await app.db.first<any>('SELECT name, type, account_no_last4 FROM accounts WHERE id = ?', tx.account_id);

  const sections: DocSection[] = [];
  if (sal || d) sections.push(['Duty & salary details', [
    ['Client', d?.client_name],
    ['Client registration', d ? [d.client_code, d.client_legacy].filter(Boolean).join(' · ') : null],
    ['Monthly rate (28 days)', d && Number(d.staff_rate) > 0 ? inr(Number(d.staff_rate) * 28) : null],
    ['Duty status', d ? label(d.status) : null],
    ['Location', d?.client_location],
    ['Salary period', period(sal?.period_start, sal?.period_end)],
    ['Service type', SERVICE_TYPES[d?.service_type ?? ''] ?? null],
    ['Duty hours', d ? SHIFT[d.shift] ?? label(d.shift) : null],
    ['Staff category', staff?.grade ?? staff?.designation ?? d?.grade],
    ['Days × rate', sal ? `${sal.units} ${sal.unit_label} × ${inr(sal.rate)}` : null],
    ['Incentive', sal && Number(sal.incentive ?? 0) > 0 ? inr(sal.incentive) : null],
    ['Advance recovered', sal && Number(sal.advance_deduction) > 0 ? inr(sal.advance_deduction) : null],
  ]]);
  // every advance given to this person so far, however it was entered
  if (staff && (tx.category === 'staff_advance' || sal) && app.access.sees('advances') && !app.access.ownEntriesOnly()) {
    const total = Number(await app.db.value(`SELECT COALESCE(SUM(amount), 0) FROM transactions WHERE category = 'staff_advance' AND direction = 'out' AND status IN ('draft','approved') AND party_type = 'staff' AND party_id = ?`, staff.id) ?? 0);
    const due = await advanceBalance(app, 'staff', staff.id);
    if (total > 0 || due > 0) sections.push(['Advance account', [
      ['This advance', tx.category === 'staff_advance' ? inr(tx.amount) : null],
      ['Total advances to date', inr(total)],
      ['Still to recover from salary', due > 0 ? inr(due) : null],
      ['Salary recovery', tx.category === 'staff_advance' && !adv ? '… Not set — enter it under Advances & staff loans to deduct it' : null],
    ]]);
  }

  const key = sal ? 'salary' : adv ? (adv.kind === 'loan' ? 'staff_loan' : 'salary_advance') : tx.category;
  const purpose = sal ? 'Salary' : adv ? (adv.kind === 'loan' ? 'Staff Loan' : 'Salary Advance') : ALL_CATEGORIES[tx.category] ?? label(tx.category);
  const group = Object.values(PAY_GROUPS).find(([, cats]) => cats.includes(tx.category))?.[0] ?? 'Other';
  const department = tx.department ?? (staff ? (staff.staff_type === 'internal' ? 'Office staff' : 'Nursing') : faculty ? 'Academy' : null);
  sections.push(['Bank & transaction details', [
    ['Paid from', acct?.name],
    ['Account no.', acct?.account_no_last4 ? `XXXX${acct.account_no_last4}` : null],
    ['Payment mode', modeName(tx.mode)],
    ['Beneficiary / GPay name', tx.counterparty_name],
    ['Transaction / UTR ref', tx.reference],
    ['Voucher ref', tx.voucher_no],
  ]]);

  const names = await app.db.all<any>(`SELECT id, name FROM users WHERE id IN (?, ?, ?)`, tx.created_by ?? 0, tx.office_checked_by ?? 0, tx.approved_by ?? 0);
  const n = (id: any) => names.find((x) => x.id === id)?.name ?? null;
  const by = (who: string | null, when?: string | null) => [who, when ? dmy(when, true) : null].filter(Boolean).join(' · ');
  const checked = !!(tx.office_checked_at || tx.office_checked_name), final = tx.status === 'approved';
  const steps: VoucherData['steps'] = [
    { done: true, text: `Entry by ${n(tx.created_by) ?? 'import'}`, sub: by(null, tx.created_at) },
    { done: checked, text: checked ? 'Office / cross check done' : 'Office / cross check pending', sub: checked ? by(n(tx.office_checked_by) ?? tx.office_checked_name, tx.office_checked_at) : '' },
    { done: final, text: final ? 'MD / final approval done' : 'MD / final approval pending', sub: final ? by(n(tx.approved_by), tx.approved_at) : '' },
  ];

  const payee = staff?.name ?? faculty?.name ?? sal?.payee_name ?? tx.party_name ?? '—';
  return {
    ent, tx, status: tx.status, sections, steps, payee,
    staffTag: staff || faculty || sal ? [staff?.staff_code ?? faculty?.faculty_code, staff?.legacy_id ? `Old #${staff.legacy_id}` : null].filter(Boolean).join(' · ') : null,
    title: sal ? 'SALARY VOUCHER' : 'PAYMENT VOUCHER',
    purpose: tx.category === 'external_payment' && tx.paid_for ? `${purpose}: ${tx.paid_for}` : purpose,
    purposeMl: PURPOSE_ML[key] ?? '',
    notes: tx.description ?? null,
    fields: [
      ['Paid to', 'നൽകിയത് ആർക്കാണ്', payee],
      ['Paid by', 'നൽകിയത് ആരാണ്', ent.name],
      ['Payment date', '', dmy(tx.date)],
      ['Actual payment time', '', clock(tx.paid_time) ?? 'Not recorded'],
      ['Category', '', group],
      ['Subcategory', '', ALL_CATEGORIES[tx.category] ?? label(tx.category)],
      ['Department', '', department ?? 'Not recorded'],
      ['Staff ID', '', staff ? [staff.staff_code, staff.legacy_id ? `Old #${staff.legacy_id}` : null].filter(Boolean).join(' · ') : faculty?.faculty_code ?? 'Not available'],
    ],
  };
}
