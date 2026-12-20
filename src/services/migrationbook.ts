// Tata "Migration register" workbook (owner review file, e.g. Tata_Migration_Data_01-20_Dec_2026.xlsx):
//  - "Office duties"  → clients, staff and duties through the duty-sheet importer in conservative mode: new duties come in
//                       ON HOLD for office verification, existing duty codes are never changed (differences are listed);
//  - "Transactions"   → Daybook entries through the Daybook importer (final rows of the chosen business only; drafts and
//                       personal rows skipped; held / duplicate / correction rows and contras saved as drafts for approval;
//                       record ID kept, so a row already loaded is never added twice).
// The other sheets (Summary, Staff totals, Payment duty periods, Needs review, V1 reconciliation, Bank balances, Duty clashes,
// V1 duty snapshot) are review material: they are read only to report what still needs office / MD attention.
import type { App } from '../lib/app';
import { sheetDate } from './dutysheet';
import { importDutySheet } from './dutysheet';
import { importDaybookMd } from './daybookmd';
import { today } from '../lib/util';

type Book = Record<string, { row: number; cells: string[] }[]>;
const key = (h: string) => String(h ?? '').toLowerCase().replace(/₹/g, '').replace(/\(.*?\)/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const clean = (v: any) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s || null; };

function table(rows: { row: number; cells: string[] }[] | undefined, must: string[]) {
  if (!rows) return null;
  const hi = rows.findIndex((r) => must.every((m) => r.cells.some((c) => key(c) === m)));
  if (hi < 0) return null;
  const head = rows[hi].cells.map(key);
  return rows.slice(hi + 1).map((r) => { const o: Record<string, string> = { __row: String(r.row) }; head.forEach((h, i) => { if (h) o[h] = r.cells[i] ?? ''; }); return o; });
}

/** Rows ready for the importers, tagged by part; null when the workbook is not a migration register */
export function migrationBookRows(book: Book): Record<string, any>[] | null {
  const tx = table(book['Transactions'], ['daybook record id', 'entry kind']);
  const od = table(book['Office duties'], ['client', 'staff', 'old staff reg']);
  if (!tx && !od) return null;
  const out: Record<string, any>[] = [];
  for (const r of od ?? []) {
    if (!clean(r.client) && !clean(r.staff)) continue;
    out.push({
      __part: 'duty', __row: Number(r.__row), __sheet: 'Office duties',
      'client payer': r.client, 'assigned staff': r.staff, 'old client registration no': r['old client reg'], 'old staff registration no': r['old staff reg'],
      'client phone': r['client phone'], 'staff phone': r['staff phone'], 'client locality': r['client locality'],
      'client duty start': r['client start'], 'staff duty start': r['staff start'], 'client cycle days': '28', 'staff cycle days': '28',
      service: r.service, shift: r.shift, basis: r.basis, 'client charge': r['client charge'], 'staff pay': r['staff pay'],
      'repeat both cycles': r['repeat'] ?? r['repeat source'], 'staff advance for this duty': r['advance'] ?? r['advance source'],
      'client received for this duty': r['received'] ?? r['received source'], 'psglobalhub duty code': r['existing duty code'],
      'office attention': [clean(r['match notes']), clean(r['phone check']), clean(r['date follow up'])].filter(Boolean).join(' · '),
      'notes payment reference': r['payment note'], 'pool status': 'hold', 'hold reason': 'Imported from the migration register — verify client, staff, both start dates and rates',
    });
  }
  for (const r of tx ?? []) {
    const id = clean(r['daybook record id']);
    if (!id) continue;
    const kind = clean(r['entry kind']) ?? '';
    const action = clean(r['migration action']) ?? '';
    const isClient = /client/i.test(kind);
    const v1 = [clean(r['v1 transfer status']), clean(r['v1 reference'])].filter(Boolean).join(' — ');
    const held = /^hold: (possible duplicate|correction)/i.test(action) || /held/i.test(clean(r['v1 transfer status']) ?? '');
    let business = clean(r['entity for review']) ?? '';
    // a contra between two Tata accounts whose entity is still "to verify" is loaded for Tata as drafts
    if (/contra/i.test(kind) && /verify/i.test(business) && !/dearcare/i.test(`${r['contra from']} ${r['contra to']} ${r.bank}`)) business = 'Tata Home Nursing (contra)';
    out.push({
      __part: 'tx', __date: sheetDate(r.date, today()).date ?? '', state: clean(r['daybook state']) ?? '', business, kind,
      amount: r.amount, 'record id': id, 'registered client payee': r['registered client staff party'], 'patient client field': r['related client staff field'],
      'reg no': isClient ? r['old client reg'] : r['old staff reg'], 'payment type': r['payment type'],
      notes: [clean(r.notes), clean(r['transfer reason']), clean(r['client location'])].filter(Boolean).join(' · '),
      'mode bank': [clean(r.mode), clean(r.bank)].filter(Boolean).join(' '), ref: r['payment reference'], 'cross approval': r['cross approved by'],
      duty: r['duty type'], start: sheetDate(r['recorded period start'], today()).date ?? '', end: sheetDate(r['recorded period end'], today()).date ?? '',
      status: r['duty status'], 'v1 transfer reference': held ? `Held — ${action}${v1 ? ' · ' + v1 : ''}` : v1,
      'contra from': r['contra from'], 'contra to': r['contra to'],
    });
  }
  // review sheets: counts only (reported, never loaded)
  const review = table(book['Needs review'], ['daybook record id', 'action']) ?? [];
  const bank = table(book['Bank balances'], ['account', 'calculated close']) ?? [];
  const clashes = table(book['Duty clashes'], ['client or staff']) ?? [];
  const staffTotals = table(book['Staff totals'], ['staff matching key', 'identity review']) ?? [];
  out.push({ __part: 'review', needs_review: review.filter((x) => clean(x.action)).length, bank_rows: bank.filter((x) => clean(x.account)).length,
    clashes: clashes.filter((x) => clean(x['client or staff'])).map((x) => `${clean(x['client or staff'])}: ${clean(x['duty ids and linked names dates'])}`),
    identity: staffTotals.filter((x) => /review|check/i.test(x['identity review'] ?? '')).length });
  return out;
}

export async function importMigrationBook(app: App, rows: Record<string, any>[], where: { id: number; entity_id: number }, dry: boolean) {
  const duties = rows.filter((r) => r.__part === 'duty'), tx = rows.filter((r) => r.__part === 'tx'), review = rows.find((r) => r.__part === 'review');
  const a = duties.length ? await importDutySheet(app, duties, today(), where, dry, { conservative: true }) : { created: 0, updated: 0, skipped: 0, errors: [] as string[] };
  const b = tx.length ? await importDaybookMd(app, tx, where, dry) : { created: 0, updated: 0, skipped: 0, errors: [] as string[] };
  const notes: string[] = [];
  if (review) {
    notes.push(`ℹ Not loaded (review only): ${review.needs_review} rows in "Needs review" — drafts and holds need office verification and MD approval first.`);
    notes.push(`ℹ Bank balances (${review.bank_rows} rows) are book figures, not statements — enter actual balances in Cash & bank → Reconcile, never as opening balances.`);
    if (review.identity) notes.push(`ℹ Staff totals: ${review.identity} staff need their identity / old registration number checked.`);
    for (const c of review.clashes) notes.push(`ℹ Duty clash to check (18 Dec audit): ${c}`);
  }
  return {
    created: a.created + b.created, updated: a.updated + b.updated, skipped: a.skipped + b.skipped,
    errors: [`— Office duties: ${duties.length} rows (new duties come in ON HOLD) —`, ...a.errors, `— Transactions: ${tx.length} rows —`, ...b.errors, ...notes],
    duties: (a as any).duties ?? 0, entries: (b as any).entries ?? 0, drafts: (b as any).drafts ?? 0, receipts: (b as any).receipts ?? 0, payments: (b as any).payments ?? 0, advances: (b as any).advances ?? 0,
  };
}
