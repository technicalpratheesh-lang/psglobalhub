// Accountant exports: Tally Prime XML vouchers, a day-book CSV and a GST sales register.
import type { App } from '../lib/app';
import { ALL_CATEGORIES, NON_PL_CATEGORIES } from '../lib/config';
import { label, round2 } from '../lib/util';

const xml = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : '') + s.replace(/"/g, '""')}"` : s;
};
export const csv = (rows: unknown[][]) => '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
const catName = (c: string) => ALL_CATEGORIES[c] ?? label(c);

async function approved(app: App, entityId: number, from: string, to: string) {
  return app.db.all(
    `SELECT t.*, a.name AS account_name FROM transactions t JOIN accounts a ON a.id = t.account_id
     WHERE t.entity_id = ? AND t.status = 'approved' AND t.date BETWEEN ? AND ? ORDER BY t.date, t.id`, entityId, from, to,
  );
}

/**
 * Tally XML (Gateway of Tally → Import → Vouchers). Ledger names must exist in Tally:
 * each cash/bank account by its name here, and each category (e.g. "Client receipt", "Staff salary").
 */
export async function tallyXml(app: App, entity: any, from: string, to: string) {
  const rows = await approved(app, entity.id, from, to);
  const contra = new Set(['contra_in', 'contra_out']);
  const vouchers = rows.filter((t) => !(contra.has(t.category) && t.direction === 'in')).map((t) => {
    const amt = round2(Number(t.amount)).toFixed(2);
    let type = t.direction === 'in' ? 'Receipt' : 'Payment';
    let dr: string; let cr: string;
    if (contra.has(t.category)) {
      // a contra pair is one Tally voucher: Dr the receiving account, Cr the paying account
      const pair = rows.find((x) => x.transfer_group === t.transfer_group && x.id !== t.id);
      type = 'Contra'; dr = pair?.account_name ?? 'Suspense'; cr = t.account_name;
    } else if (t.direction === 'in') { dr = t.account_name; cr = catName(t.category); }
    else { dr = catName(t.category); cr = t.account_name; }
    const narr = [t.party_name, t.description, t.reference ? `Ref ${t.reference}` : null, t.mode ? `Mode ${label(t.mode)}` : null].filter(Boolean).join(' · ');
    return `  <TALLYMESSAGE xmlns:UDF="TallyUDF">
   <VOUCHER VCHTYPE="${type}" ACTION="Create">
    <DATE>${t.date.replace(/-/g, '')}</DATE><VOUCHERTYPENAME>${type}</VOUCHERTYPENAME><VOUCHERNUMBER>${xml(t.voucher_no)}</VOUCHERNUMBER>
    <NARRATION>${xml(narr)}</NARRATION>
    <ALLLEDGERENTRIES.LIST><LEDGERNAME>${xml(dr)}</LEDGERNAME><ISDEEMEDPOSITIVE>Yes</ISDEEMEDPOSITIVE><AMOUNT>-${amt}</AMOUNT></ALLLEDGERENTRIES.LIST>
    <ALLLEDGERENTRIES.LIST><LEDGERNAME>${xml(cr)}</LEDGERNAME><ISDEEMEDPOSITIVE>No</ISDEEMEDPOSITIVE><AMOUNT>${amt}</AMOUNT></ALLLEDGERENTRIES.LIST>
   </VOUCHER>
  </TALLYMESSAGE>`;
  });
  const ledgers = [...new Set(rows.flatMap((t) => [t.account_name, contra.has(t.category) ? null : catName(t.category)]).filter(Boolean))].sort();
  return {
    count: vouchers.length, ledgers,
    body: `<?xml version="1.0" encoding="UTF-8"?>
<!-- ${xml(entity.name)} vouchers ${from} to ${to}. Create these ledgers in Tally before importing: ${xml(ledgers.join(', '))} -->
<ENVELOPE>
 <HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER>
 <BODY><IMPORTDATA>
  <REQUESTDESC><REPORTNAME>Vouchers</REPORTNAME><STATICVARIABLES><SVCURRENTCOMPANY>${xml(entity.legal_name || entity.name)}</SVCURRENTCOMPANY></STATICVARIABLES></REQUESTDESC>
  <REQUESTDATA>
${vouchers.join('\n')}
  </REQUESTDATA>
 </IMPORTDATA></BODY>
</ENVELOPE>
`,
  };
}

export async function dayBookCsv(app: App, entity: any, from: string, to: string) {
  const rows = await approved(app, entity.id, from, to);
  return csv([
    ['Date', 'Voucher', 'Type', 'Account', 'Category / ledger', 'Party', 'Reference', 'Mode', 'Receipt', 'Payment', 'In P&L', 'Narration'],
    ...rows.map((t) => [t.date, t.voucher_no, t.direction === 'in' ? 'Receipt' : 'Payment', t.account_name, catName(t.category), t.party_name, t.reference, t.mode,
      t.direction === 'in' ? Number(t.amount).toFixed(2) : '', t.direction === 'out' ? Number(t.amount).toFixed(2) : '', NON_PL_CATEGORIES.includes(t.category) ? 'No' : 'Yes', t.description]),
  ]);
}

/**
 * GST sales register. Amounts in the system are what the client pays, so tax is worked backwards from them
 * (taxable = amount ÷ (1 + rate)). Rate 0 lists the sales as exempt / nil rated. Intra-state: CGST + SGST halves.
 */
export async function gstCsv(app: App, entity: any, from: string, to: string) {
  const rate = Number(entity.gst_rate ?? 0);
  const sales = entity.kind === 'academy'
    ? (await app.db.all(`SELECT t.voucher_no AS no, t.date, t.party_name AS party, t.amount, 'Course fee' AS what FROM transactions t WHERE t.entity_id = ? AND t.status = 'approved' AND t.category = 'course_fee' AND t.date BETWEEN ? AND ? ORDER BY t.date`, entity.id, from, to))
    : (await app.db.all(`SELECT i.invoice_no AS no, COALESCE(i.period_end, date(i.created_at)) AS date, c.name AS party, i.amount, 'Care service' AS what FROM invoices i JOIN clients c ON c.id = i.client_id WHERE i.entity_id = ? AND i.status != 'cancelled' AND COALESCE(i.period_end, date(i.created_at)) BETWEEN ? AND ? ORDER BY 2`, entity.id, from, to));
  let tv = 0; let tt = 0; let tot = 0;
  const lines = sales.map((s) => {
    const total = Number(s.amount);
    const taxable = round2(rate > 0 ? total / (1 + rate / 100) : total);
    const tax = round2(total - taxable);
    tv += taxable; tt += tax; tot += total;
    return [s.no, s.date, s.party, s.what, entity.sac_code ?? '', taxable.toFixed(2), rate ? `${rate}%` : 'Exempt / nil', (tax / 2).toFixed(2), (tax / 2).toFixed(2), total.toFixed(2)];
  });
  return csv([
    [`${entity.legal_name || entity.name}`, `GSTIN ${entity.gstin ?? '—'}`, `${from} to ${to}`],
    ['Invoice / receipt no', 'Date', 'Client / student', 'Supply', 'SAC', 'Taxable value', 'GST rate', 'CGST', 'SGST', 'Total'],
    ...lines,
    ['TOTAL', '', '', '', '', round2(tv).toFixed(2), '', round2(tt / 2).toFixed(2), round2(tt / 2).toFixed(2), round2(tot).toFixed(2)],
  ]);
}
