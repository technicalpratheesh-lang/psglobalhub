// Service invoices: a list of medical / care services per business (rates start at ₹0 and are typed on each invoice),
// amount in words, and shareable payment receipts.
import type { App } from '../lib/app';
import { UserError } from '../lib/app';
import { randomToken, round2, today } from '../lib/util';

export type ServiceItem = { name: string; rate: number };

export const DEFAULT_SERVICES: string[] = [
  'Injection — IM', 'Injection — IV', 'Injection — SC (insulin / other)', 'IV drip / infusion', 'IV cannula insertion',
  'Wound dressing — small', 'Wound dressing — large', 'Bedsore care', 'Suture / staple removal', 'Catheter insertion (Foley)', 'Catheter change',
  'Catheter removal', 'Ryles tube (NG tube) insertion', 'Ryles tube change', 'Tube feeding', 'Nebulization', 'Oxygen therapy support',
  'Suctioning', 'Tracheostomy care', 'Colostomy / stoma care', 'Enema', 'Blood sample collection (lab)', 'BP check', 'Blood sugar (GRBS) check',
  'Vital signs monitoring', 'ECG at home', 'Physiotherapy session', 'Nursing visit', 'Doctor home visit', 'Post-operative care',
  'Elderly care — day', 'Elderly care — night', 'Baby care — day', 'Medicine / consumables', 'Equipment rental', 'Travel charge',
];

export async function serviceList(app: App, entityId: number): Promise<ServiceItem[]> {
  const v = await app.db.value<string>('SELECT value FROM app_settings WHERE key = ?', `inv_services:${entityId}`);
  try { const l = v ? JSON.parse(v) : null; if (Array.isArray(l) && l.length) return l.map((x: any) => ({ name: String(x.name), rate: Number(x.rate) || 0 })); } catch { /* default */ }
  return DEFAULT_SERVICES.map((name) => ({ name, rate: 0 }));
}

export async function saveServiceList(app: App, entityId: number, list: ServiceItem[]) {
  const seen = new Set<string>(); const clean: ServiceItem[] = [];
  for (const x of list) {
    const name = x.name.trim().slice(0, 80); if (!name || seen.has(name.toLowerCase())) continue;
    const rate = Number(x.rate); if (!(rate >= 0 && rate <= 1000000)) throw new UserError(`Check the rate of "${name}".`);
    seen.add(name.toLowerCase()); clean.push({ name, rate: round2(rate) });
  }
  if (!clean.length) throw new UserError('Keep at least one service in the list.');
  await app.db.run(`INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    `inv_services:${entityId}`, JSON.stringify(clean.slice(0, 150)), app.now());
}

/** "Wound dressing | 300" lines (rate optional) */
export function parseServiceLines(text: string): ServiceItem[] {
  return text.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = /^(.+?)\s*(?:[|:=]\s*(?:₹|rs\.?)?\s*([\d,]+(?:\.\d+)?))?\s*$/i.exec(l)!;
    return { name: m[1].trim(), rate: m[2] ? Number(m[2].replace(/,/g, '')) : 0 };
  });
}

/** Read the invoice rows posted from the form: item_name[], item_qty[], item_rate[] */
export function readInvoiceRows(f: FormData) {
  const names = f.getAll('item_name').map(String), qtys = f.getAll('item_qty').map(String), rates = f.getAll('item_rate').map(String);
  const rows: { name: string; qty: number; rate: number; amount: number }[] = [];
  names.forEach((n, i) => {
    const name = n.trim().slice(0, 100);
    const qty = Number(qtys[i] || 0), rate = Number(rates[i] || 0);
    if (!name && !qty && !rate) return;
    if (!name) throw new UserError(`Row ${i + 1}: choose or type the service.`);
    if (!(qty > 0 && qty <= 999)) throw new UserError(`Row ${i + 1} (${name}): quantity must be more than 0.`);
    if (!(rate >= 0 && rate <= 1000000)) throw new UserError(`Row ${i + 1} (${name}): check the rate.`);
    rows.push({ name, qty: round2(qty), rate: round2(rate), amount: round2(qty * rate) });
  });
  if (!rows.length) throw new UserError('Add at least one service.');
  return rows;
}

/** Indian-style amount in words: 12,34,567.50 → "Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven Rupees and Fifty Paise Only" */
export function amountInWords(n: number): string {
  const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  const two = (x: number) => (x < 20 ? ones[x] : `${tens[Math.floor(x / 10)]}${x % 10 ? ' ' + ones[x % 10] : ''}`);
  const three = (x: number) => [x >= 100 ? `${ones[Math.floor(x / 100)]} Hundred` : '', two(x % 100)].filter(Boolean).join(' ');
  const rupees = Math.floor(Math.abs(n)), paise = Math.round((Math.abs(n) - rupees) * 100);
  const parts: string[] = [];
  const cr = Math.floor(rupees / 1e7), lk = Math.floor((rupees % 1e7) / 1e5), th = Math.floor((rupees % 1e5) / 1e3), rest = rupees % 1e3;
  if (cr) parts.push(`${cr > 99 ? amountInWords(cr).replace(/ Rupees.*$/, '') : two(cr)} Crore`);
  if (lk) parts.push(`${two(lk)} Lakh`); if (th) parts.push(`${two(th)} Thousand`); if (rest) parts.push(three(rest));
  return `${parts.join(' ') || 'Zero'} ${rupees === 1 ? 'Rupee' : 'Rupees'}${paise ? ` and ${two(paise)} Paise` : ''} Only`;
}

/** Private customer link for a receipt (approved receipts only) */
export async function receiptLink(app: App, tx: any, origin: string) {
  let tk = tx.share_token;
  if (!tk) { tk = randomToken(18); await app.db.run('UPDATE transactions SET share_token = ? WHERE id = ? AND share_token IS NULL', tk, tx.id); tk = (await app.db.value('SELECT share_token FROM transactions WHERE id = ?', tx.id)) ?? tk; }
  return `${origin}/r/${tk}`;
}

export const todayIso = today;
