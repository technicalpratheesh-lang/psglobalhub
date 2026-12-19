// Staff bills: price list per service, distance charge from the branch office (free up to N km, then ₹X per km),
// WhatsApp sharing from the staff phone, payment reported by staff and verified by the office (Day book receipt).
import type { App } from '../lib/app';
import { UserError } from '../lib/app';
import { distanceM, inr, randomToken, round2, today } from '../lib/util';
import * as Ledger from './ledger';
import * as Field from './field';

export type BillItem = { name: string; amount: number };
export type BillSettings = { items: BillItem[]; free_km: number; per_km: number; upi_id: string; upi_name: string };

const DEFAULTS: BillSettings = { items: [], free_km: 5, per_km: 40, upi_id: '', upi_name: '' };

export async function billSettings(app: App, entityId: number): Promise<BillSettings> {
  const v = await app.db.value<string>('SELECT value FROM app_settings WHERE key = ?', `bill_settings:${entityId}`);
  try { return { ...DEFAULTS, ...(v ? JSON.parse(v) : {}) }; } catch { return { ...DEFAULTS }; }
}

export async function saveBillSettings(app: App, entityId: number, s: BillSettings) {
  await app.db.run(`INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
    `bill_settings:${entityId}`, JSON.stringify(s), app.now());
}

/** "Wound dressing | 300" lines → price list */
export function parsePriceList(text: string): BillItem[] {
  const out: BillItem[] = [];
  for (const line of text.split('\n').map((l) => l.trim()).filter(Boolean)) {
    const m = /^(.+?)\s*[|:=]\s*(?:₹|rs\.?)?\s*([\d,]+(?:\.\d+)?)\s*$/i.exec(line);
    if (!m) throw new UserError(`Price list line "${line}" should look like: Wound dressing | 300`);
    const amount = Number(m[2].replace(/,/g, ''));
    if (!(amount >= 0)) throw new UserError(`Check the amount on "${line}".`);
    if (!out.some((x) => x.name.toLowerCase() === m[1].toLowerCase())) out.push({ name: m[1].slice(0, 80), amount });
  }
  return out.slice(0, 80);
}

/** Travel charge: straight-line km from the branch office; every started km beyond the free km costs per_km */
export function travel(km: number | null, s: { free_km: number; per_km: number }) {
  if (km === null) return { extra_km: 0, charge: 0 };
  const extra = km > s.free_km ? Math.ceil(round2(km - s.free_km)) : 0;
  return { extra_km: extra, charge: round2(extra * s.per_km) };
}

/** Distance from the client's branch office to the customer (saved client location, else the staff phone now) */
export async function billDistance(app: App, client: any, gps: { lat: number | null; lng: number | null }) {
  const br = client.branch_id ? await app.db.find('branches', client.branch_id) : null;
  let src: 'client' | 'gps' | 'none' = 'none', lat: any = null, lng: any = null;
  if (client.lat != null && client.lng != null) { src = 'client'; lat = client.lat; lng = client.lng; }
  else if (gps.lat != null && gps.lng != null) { src = 'gps'; lat = gps.lat; lng = gps.lng; }
  const m = br && br.lat != null ? distanceM(br.lat, br.lng, lat, lng) : null;
  return { km: m === null ? null : round2(m / 1000), source: m === null ? 'none' : src, branchSet: !!(br && br.lat != null) };
}

/** Build the bill from the posted form: quantities of price-list items (rates always from the office list) */
export function readItems(f: FormData, list: BillItem[]) {
  const items: { name: string; qty: number; rate: number; amount: number }[] = [];
  list.forEach((it, i) => {
    const q = Number(f.get(`qty_${i}`) ?? 0);
    if (!Number.isFinite(q) || q < 0 || q > 99 || !Number.isInteger(q)) throw new UserError(`Quantity for ${it.name} must be a whole number.`);
    if (q > 0) items.push({ name: it.name, qty: q, rate: it.amount, amount: round2(q * it.amount) });
  });
  const exName = String(f.get('extra_name') ?? '').trim().slice(0, 80);
  const exAmt = Number(f.get('extra_amount') || 0);
  if (exName || exAmt) {
    if (!exName || !(exAmt > 0) || exAmt > 100000) throw new UserError('For "Other (medicines / consumables)" enter both a description and an amount.');
    items.push({ name: `${exName} (other)`, qty: 1, rate: round2(exAmt), amount: round2(exAmt) });
  }
  if (!items.length) throw new UserError('Add at least one service to the bill.');
  return items;
}

export async function createBill(app: App, d: { client: any; patientId: number | null; staffId: number | null; items: any[]; notes: string | null; gps: { lat: number | null; lng: number | null; accuracy: number | null } }) {
  const s = await billSettings(app, d.client.entity_id);
  const dist = await billDistance(app, d.client, d.gps);
  const tr = travel(dist.km, s);
  const serviceTotal = round2(d.items.reduce((a, x) => a + x.amount, 0));
  if (d.gps.lat != null && d.gps.lng != null) await Field.ping(app, app.user!, { lat: d.gps.lat, lng: d.gps.lng, accuracy: d.gps.accuracy }, 'report');
  const id = await app.insert('staff_bills', {
    entity_id: d.client.entity_id, branch_id: d.client.branch_id, bill_no: await app.nextCode(d.client.entity_id, 'SB'), share_token: randomToken(18),
    client_id: d.client.id, patient_id: d.patientId, user_id: app.user!.id, staff_member_id: d.staffId, bill_date: today(),
    items_json: JSON.stringify(d.items), service_total: serviceTotal, distance_km: dist.km, distance_source: dist.source,
    free_km: s.free_km, per_km: s.per_km, extra_km: tr.extra_km, travel_charge: tr.charge, total: round2(serviceTotal + tr.charge),
    notes: d.notes, lat: d.gps.lat, lng: d.gps.lng, accuracy: d.gps.accuracy, status: 'unpaid',
  });
  return id;
}

export function upiLink(s: BillSettings, bill: any, entityName: string) {
  if (!s.upi_id) return null;
  const p = new URLSearchParams({ pa: s.upi_id, pn: s.upi_name || entityName, am: Number(bill.total).toFixed(2), cu: 'INR', tn: `Bill ${bill.bill_no}` });
  return `upi://pay?${p.toString().replace(/\+/g, '%20')}`;
}

/** WhatsApp message sent from the staff member's own phone */
export function whatsappText(bill: any, client: any, entityName: string, link: string) {
  const items: any[] = JSON.parse(bill.items_json);
  return [
    `*${entityName}* — Bill ${bill.bill_no}`,
    `Dear ${client.name},`,
    ...items.map((i) => `• ${i.name}${i.qty > 1 ? ` × ${i.qty}` : ''}: ${inr(i.amount)}`),
    ...(Number(bill.travel_charge) > 0 ? [`• Travel (${bill.extra_km} km beyond ${bill.free_km} km): ${inr(bill.travel_charge)}`] : []),
    `*Total: ${inr(bill.total)}*`,
    `View / pay: ${link}`,
    'Thank you. / നന്ദി.',
  ].join('\n');
}

export function waNumber(phone: string | null | undefined) {
  const d = String(phone ?? '').replace(/\D/g, '');
  if (d.length === 10) return `91${d}`;
  if (d.length === 12 && d.startsWith('91')) return d;
  return d.length >= 11 ? d : null;
}

/** Office: money arrived → draft Day book receipt linked to the bill */
export async function verifyBill(app: App, bill: any, d: { account_id: number; date: string; mode: string | null; reference: string | null; note: string | null }) {
  if (!['unpaid', 'reported'].includes(bill.status)) throw new UserError('This bill is already verified or cancelled.');
  const client = await app.db.find('clients', bill.client_id);
  const txId = await Ledger.record(app, {
    entity_id: bill.entity_id, branch_id: bill.branch_id, account_id: d.account_id, date: d.date, direction: 'in', category: 'client_receipt',
    amount: Number(bill.total), mode: d.mode, reference: d.reference ?? bill.bill_no, party_name: client?.name ?? null, party_type: 'client', party_id: bill.client_id,
    link_type: 'staff_bill', link_id: bill.id, description: `Staff bill ${bill.bill_no}`, attachment_key: bill.pay_proof_key ?? null,
  });
  await app.patch('staff_bills', bill.id, { status: 'verified', verified_by: app.user!.id, verified_at: app.now(), transaction_id: txId, office_note: d.note }, bill);
  return txId;
}

/** Private customer link for a client invoice (made the first time someone shares it) */
export async function invoiceLink(app: App, inv: any, origin: string) {
  let tk = inv.share_token;
  if (!tk) { tk = randomToken(18); await app.db.run('UPDATE invoices SET share_token = ? WHERE id = ? AND share_token IS NULL', tk, inv.id); tk = (await app.db.value('SELECT share_token FROM invoices WHERE id = ?', inv.id)) ?? tk; }
  return `${origin}/i/${tk}`;
}

