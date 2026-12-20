// The detail blocks of the client receipt and the staff salary / payment voucher (layout agreed Dec 2026):
// Service details · Payment details · Office verification. Empty rows are left out by sectionsHtml.
import type { App } from '../lib/app';
import { ALL_CATEGORIES, SERVICE_TYPES } from '../lib/config';
import { dmy, inr, label, monthsDays, diffDays } from '../lib/util';
import type { DocSection, VoucherData } from '../views/docs';

const SHIFT: Record<string, string> = { '24h': '24 hours (live-in)', day_12h: '12 hours — day', night_12h: '12 hours — night', hourly: 'Hourly' };
const MODE: Record<string, string> = { cash: 'Cash', upi: 'UPI / GPay', neft: 'Bank transfer', cheque: 'Cheque', card: 'Card' };
export const modeName = (m: string | null | undefined) => (m ? MODE[m] ?? label(m) : null);
const period = (a?: string | null, b?: string | null) => (a && b ? `${dmy(a)} → ${dmy(b)} · ${monthsDays(Math.abs(diffDays(a, b)) + 1)}` : null);

async function duty(app: App, id: number | null | undefined) {
  if (!id) return null;
  return app.db.first<any>(`SELECT a.*, c.name AS client_name, c.client_code, c.legacy_id AS client_legacy, c.location AS client_location, c.service_type AS client_service,
      s.name AS staff_name, s.staff_code, s.grade, s.designation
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

/** Staff salary voucher (or any payment out): duty & salary + payment + office blocks */
export async function voucherData(app: App, tx: any): Promise<VoucherData> {
  const ent = await app.db.find('entities', tx.entity_id);
  const sal = tx.link_type === 'salary' && tx.link_id ? await app.db.find('salaries', tx.link_id) : null;
  const d = await duty(app, sal?.assignment_id);
  const staff = sal?.payee_type === 'staff' ? await app.db.find('staff_members', sal.payee_id) : tx.party_type === 'staff' && tx.party_id ? await app.db.find('staff_members', tx.party_id) : null;
  const acct = await app.db.value<string>('SELECT name FROM accounts WHERE id = ?', tx.account_id);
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
  sections.push(['Payment details', [
    ['Payment type', sal ? 'Salary' : ALL_CATEGORIES[tx.category] ?? label(tx.category)],
    ['Payment method', modeName(tx.mode)],
    ['Paid from', acct],
    ['Received by / GPay name', tx.counterparty_name],
    ['Transaction / UTR ref', tx.reference],
  ]]);
  sections.push(await office(app, tx, 'Voucher ref'));
  return {
    ent, tx, status: tx.status, sections,
    title: sal ? 'SALARY VOUCHER' : 'PAYMENT VOUCHER',
    payee: staff?.name ?? sal?.payee_name ?? tx.party_name ?? '—',
    payeeId: staff?.staff_code ?? null,
    paymentFor: sal ? `Salary${sal.period_start ? ` ${dmy(sal.period_start)} – ${dmy(sal.period_end)}` : ''}` : [ALL_CATEGORIES[tx.category] ?? label(tx.category), tx.description].filter(Boolean).join(' — '),
  };
}
