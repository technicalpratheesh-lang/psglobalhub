// All money movement goes through here.
// - Every entry starts as a draft; another authorised person (or the owner) approves it.
// - Linked documents (invoice, salary, fee instalment) change only on approval, so balances never include unapproved money.
// - Duplicate guard: same entity/date/amount/direction + same reference, party or linked document.
import type { App } from '../lib/app';
import { UserError } from '../lib/app';
import { bumpLedger, cached } from '../lib/cache';
import { dmy, inr, round2, uuid } from '../lib/util';

export type TxInput = {
  entity_id?: number; branch_id?: number | null; account_id: number; date: string; direction: 'in' | 'out';
  category: string; amount: number; mode?: string | null; reference?: string | null; party_name?: string | null;
  party_type?: string | null; party_id?: number | null; batch_id?: number | null; link_type?: string | null;
  link_id?: number | null; transfer_group?: string | null; description?: string | null; attachment_key?: string | null;
  paid_time?: string | null; department?: string | null;
  allow_duplicate?: boolean; counterparty_name?: string | null; // who sent / received it (payer name, GPay / account holder name)
};

export async function accountBalance(app: App, accountId: number, upto?: string): Promise<number> {
  if (!upto) return (await accountBalances(app, [accountId])).get(accountId) ?? 0;
  const acc = await app.db.find('accounts', accountId);
  if (!acc) return 0;
  const row = await app.db.first<{ i: number; o: number }>(
    `SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount END),0) AS i, COALESCE(SUM(CASE WHEN direction='out' THEN amount END),0) AS o
     FROM transactions WHERE account_id = ? AND status = 'approved' AND date >= ? ${upto ? 'AND date <= ?' : ''}`,
    ...(upto ? [accountId, acc.opening_date || '0000-00-00', upto] : [accountId, acc.opening_date || '0000-00-00']),
  );
  return round2(Number(acc.opening_balance) + Number(row?.i ?? 0) - Number(row?.o ?? 0));
}

/** Balances of many accounts in one query (each counted from its own opening date) */
export async function accountBalances(app: App, accountIds: number[]): Promise<Map<number, number>> {
  if (!accountIds.length) return new Map();
  const ids = [...new Set(accountIds)].sort((a, b) => a - b);
  const pairs = await cached(app, `bal:${ids.join(',')}`, async () => [...(await accountBalancesLive(app, ids))]);
  return new Map(pairs);
}

async function accountBalancesLive(app: App, accountIds: number[]): Promise<Map<number, number>> {
  const rows = await app.db.all<{ id: number; bal: number }>(
    `SELECT a.id, a.opening_balance + COALESCE(SUM(CASE WHEN t.direction = 'in' THEN t.amount WHEN t.direction = 'out' THEN -t.amount END), 0) AS bal
     FROM accounts a LEFT JOIN transactions t ON t.account_id = a.id AND t.status = 'approved' AND t.date >= COALESCE(NULLIF(a.opening_date, ''), '0000-00-00')
     WHERE a.id IN (SELECT value FROM json_each(?)) GROUP BY a.id`, JSON.stringify(accountIds),
  );
  return new Map(rows.map((r) => [r.id, round2(Number(r.bal))]));
}

export async function findDuplicate(app: App, d: Partial<TxInput> & { entity_id: number }, ignoreId = 0) {
  const ors: string[] = [];
  const params: any[] = [];
  if (d.reference) { ors.push('reference = ?'); params.push(d.reference); }
  if (d.party_name) { ors.push('party_name = ?'); params.push(d.party_name); }
  if (d.link_type) { ors.push('(link_type = ? AND link_id = ?)'); params.push(d.link_type, d.link_id ?? null); }
  if (!ors.length) return null;
  return app.db.first(
    `SELECT * FROM transactions WHERE entity_id = ? AND date = ? AND amount = ? AND direction = ? AND status NOT IN ('rejected','void') AND id != ? AND (${ors.join(' OR ')})`,
    d.entity_id, d.date, d.amount, d.direction, ignoreId, ...params,
  );
}

export const dupMessage = (dup: any) => `Possible duplicate of ${dup.voucher_no} (${dmy(dup.date)}, ${inr(dup.amount)}). Tick "This is not a duplicate" to save anyway.`;

export async function voucherNo(app: App, entityId: number, direction: string) {
  return app.nextCode(entityId, direction === 'in' ? 'RV' : 'PV', true);
}

export type PayPart = { account_id: number; amount: number; mode: string | null; reference: string | null; counterparty_name?: string | null };
const MODE_NAME: Record<string, string> = { cash: 'Cash', upi: 'UPI', neft: 'Bank', cheque: 'Cheque', card: 'Card' };

/** Payment parts from a form: repeated part_account / part_amount / part_mode / part_ref fields (split payment), or the
 *  single account_id / amount / mode / reference fields. When `total` is given the parts must add up to it. */
export function parseParts(f: FormData, total?: number | null): PayPart[] {
  const accs = f.getAll('part_account').map(String);
  let parts: PayPart[];
  if (accs.length) {
    const amts = f.getAll('part_amount').map(String), modes = f.getAll('part_mode').map(String), refs = f.getAll('part_ref').map(String);
    parts = accs.map((a, i) => ({ account_id: Number(a), amount: round2(Number(String(amts[i] ?? '').replace(/[,₹\s]/g, '')) || 0), mode: modes[i] || null, reference: (refs[i] ?? '').trim() || null }))
      .filter((p) => p.amount > 0);
  } else {
    const amount = total ?? round2(Number(String(f.get('amount') ?? '').replace(/[,₹\s]/g, '')) || 0);
    parts = [{ account_id: Number(f.get('account_id')), amount, mode: String(f.get('mode') ?? '') || null, reference: String(f.get('reference') ?? '').trim() || null }];
  }
  if (!parts.length) throw new UserError('Enter the amount.');
  const who = String(f.get('counterparty_name') ?? '').trim().slice(0, 100) || null;
  if (who) parts = parts.map((p) => ({ ...p, counterparty_name: who }));
  if (parts.some((p) => !p.account_id)) throw new UserError('Choose the account for each part.');
  if (parts.length > 5) throw new UserError('Split into at most 5 parts.');
  const sum = round2(parts.reduce((a, p) => a + p.amount, 0));
  if (total != null && Math.abs(sum - total) > 0.009) throw new UserError(`The parts add up to ${inr(sum)}, but the amount to pay is ${inr(total)}.`);
  return parts;
}
export const partsTotal = (parts: PayPart[]) => round2(parts.reduce((a, p) => a + p.amount, 0));

/** Record one payment made in several ways as linked draft entries (one per account). Returns the entry ids. */
export async function recordSplit(app: App, base: Omit<TxInput, 'account_id' | 'amount' | 'mode' | 'reference'>, parts: PayPart[]): Promise<number[]> {
  if (parts.length === 1) return [await record(app, { ...base, ...parts[0] } as TxInput)];
  const label = parts.map((p) => `${MODE_NAME[p.mode ?? ''] ?? 'Part'} ${inr(p.amount)}`).join(' + ');
  const ids: number[] = [];
  for (const [i, p] of parts.entries()) {
    ids.push(await record(app, {
      ...base, ...p,
      // a salary is marked paid (and advances recovered) once, by the first part
      ...(base.link_type === 'salary' && i > 0 ? { link_type: null, link_id: null } : {}),
      allow_duplicate: i > 0 ? true : base.allow_duplicate,
      description: `${base.description ? base.description + ' · ' : ''}Split ${i + 1}/${parts.length}: ${label}`,
    } as TxInput));
  }
  await app.db.run(`UPDATE transactions SET split_group = ? WHERE id IN (${ids.map(() => '?').join(',')})`, ids[0], ...ids);
  return ids;
}

/** Create a draft entry */
export async function record(app: App, d: TxInput): Promise<number> {
  const acc = await app.db.find('accounts', d.account_id);
  if (!acc) throw new UserError('Account not found.');
  const entityId = d.entity_id ?? acc.entity_id;
  if (acc.entity_id !== entityId) throw new UserError('The account belongs to a different entity. Each entity keeps its own books — use an inter-entity transfer instead.');
  if (!d.amount || d.amount <= 0) throw new UserError('Amount must be more than zero.');
  if (!d.allow_duplicate) {
    const dup = await findDuplicate(app, { ...d, entity_id: entityId });
    if (dup) throw new UserError(dupMessage(dup));
  }
  const { allow_duplicate, ...rest } = d;
  void allow_duplicate;
  return app.insert('transactions', {
    ...rest, entity_id: entityId, amount: round2(d.amount), voucher_no: await voucherNo(app, entityId, d.direction),
    status: 'draft', created_by: app.user?.id ?? null,
  });
}

/** Is "entry → office check → MD approval" switched on for this business? (app_settings two_step:<entity>) */
export async function twoStep(app: App, entityId: number): Promise<boolean> {
  return (await app.db.value<string>('SELECT value FROM app_settings WHERE key = ?', `two_step:${entityId}`)) === '1';
}
export async function setTwoStep(app: App, entityId: number, on: boolean) {
  await app.db.run(`INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`, `two_step:${entityId}`, on ? '1' : '0', app.now());
  await app.audit('two_step_approval', 'entities', entityId, null, { on }, entityId);
}

export async function approve(app: App, txId: number) {
  const t = await app.db.find('transactions', txId);
  if (!t) throw new UserError('Entry not found.');
  if (t.status !== 'draft') throw new UserError('Only draft entries can be approved.');
  if (!app.access.mayApprove('money')) throw new UserError('Only staff assigned for approval can approve entries.');
  if (t.created_by === app.user!.id && !app.access.isOwner) throw new UserError('Maker-checker: another authorised person must approve an entry you created.');
  // Two-step control (Organisation setting per business): entry → office cross-check by another person → MD / owner approval
  if (await twoStep(app, t.entity_id)) {
    if (!t.office_checked_at) throw new UserError('Two-step approval is on: this entry must first be office-checked by another person (Office check), then approved by the MD.');
    if (!app.access.isOwner && app.user!.role !== 'entity_admin') throw new UserError('Two-step approval is on: only the MD / owner gives the final approval.');
    if (t.office_checked_by && t.office_checked_by === app.user!.id && !app.access.isOwner) throw new UserError('The office check and the final approval must be done by different people.');
  }
  const stamp = { status: 'approved', approved_by: app.user!.id, approved_at: app.now() };
  await app.patch('transactions', t.id, stamp, t);
  await bumpLedger(app);
  await applyLink(app, t, +1);
  // the other parts of a split payment are approved together (entered together, one decision)
  if (t.split_group) {
    for (const other of await app.db.all(`SELECT * FROM transactions WHERE split_group = ? AND id != ? AND status = 'draft'`, t.split_group, t.id)) {
      await app.patch('transactions', other.id, stamp, other);
      await applyLink(app, other, +1);
    }
  }
  if (t.transfer_group) {
    for (const other of await app.db.all(`SELECT * FROM transactions WHERE transfer_group = ? AND id != ? AND status = 'draft'`, t.transfer_group, t.id)) {
      await app.patch('transactions', other.id, stamp, other);
    }
  }
}

export async function reject(app: App, txId: number, reason: string) {
  const t = await app.db.find('transactions', txId);
  if (!t || !['draft', 'approved'].includes(t.status)) throw new UserError('Only draft or approved entries can be rejected / voided.');
  const wasApproved = t.status === 'approved';
  const stamp = { status: wasApproved ? 'void' : 'rejected', reject_reason: reason, approved_by: app.user!.id, approved_at: app.now() };
  await app.patch('transactions', t.id, stamp, t);
  await bumpLedger(app);
  if (wasApproved) await applyLink(app, t, -1);
  if (t.split_group) {
    for (const other of await app.db.all(`SELECT * FROM transactions WHERE split_group = ? AND id != ? AND status IN ('draft','approved')`, t.split_group, t.id)) {
      const ow = other.status === 'approved';
      await app.patch('transactions', other.id, { status: ow ? 'void' : 'rejected', reject_reason: reason, approved_by: app.user!.id, approved_at: app.now() }, other);
      if (ow) await applyLink(app, other, -1);
    }
  }
  if (t.transfer_group) {
    for (const other of await app.db.all(`SELECT * FROM transactions WHERE transfer_group = ? AND id != ?`, t.transfer_group, t.id)) {
      await app.patch('transactions', other.id, { status: stamp.status, reject_reason: reason }, other);
    }
  }
  // a staff bill whose receipt is rejected goes back to "payment reported" so the office looks at it again
  if (t.link_type === 'staff_bill' && t.link_id) {
    await app.db.run(`UPDATE staff_bills SET status = 'reported', transaction_id = NULL, verified_by = NULL, verified_at = NULL, office_note = ?, updated_at = ? WHERE id = ? AND transaction_id = ?`,
      `Receipt ${t.voucher_no} was rejected: ${reason}`, app.now(), t.link_id, t.id);
  }
  return stamp.status;
}

/** Push an approved (or reversed) amount into the linked document */
async function applyLink(app: App, t: any, sign: 1 | -1) {
  const amt = sign * Number(t.amount);
  if (t.link_type === 'invoice') {
    const inv = await app.db.find('invoices', t.link_id);
    if (!inv) return;
    const paid = Math.max(0, round2(Number(inv.paid_amount) + amt));
    const status = paid <= 0 ? 'issued' : paid + 0.009 >= Number(inv.amount) ? 'paid' : 'partly_paid';
    await app.patch('invoices', inv.id, { paid_amount: paid, status }, inv);
  } else if (t.link_type === 'fee_installment') {
    const ins = await app.db.find('fee_installments', t.link_id);
    if (!ins) return;
    const paid = Math.max(0, round2(Number(ins.paid) + amt));
    const status = paid <= 0 ? 'due' : paid + 0.009 >= Number(ins.amount) ? 'paid' : 'partly_paid';
    await app.patch('fee_installments', ins.id, { paid, status }, ins);
    const adm = await app.db.find('admissions', ins.admission_id);
    if (adm) await app.patch('admissions', adm.id, { fee_paid: Math.max(0, round2(Number(adm.fee_paid) + amt)) }, adm);
  } else if (t.link_type === 'salary') {
    const sal = await app.db.find('salaries', t.link_id);
    if (!sal) return;
    await app.patch('salaries', sal.id, sign > 0 ? { status: 'paid', transaction_id: t.id } : { status: 'approved', transaction_id: null }, sal);
    if (sign > 0) await recoverAdvances(app, sal);
  }
  // advance / field_visit: nothing to roll up (a voided payment simply makes the claim payable again)
}

/** When a salary is paid, the advance deduction is applied oldest-first */
async function recoverAdvances(app: App, sal: any) {
  let left = Number(sal.advance_deduction);
  if (left <= 0) return;
  const rows = await app.db.all(`SELECT * FROM advances WHERE payee_type = ? AND payee_id = ? AND recovered < amount ORDER BY date, id`, sal.payee_type, sal.payee_id);
  for (const a of rows) {
    if (left <= 0) break;
    const take = Math.min(left, Number(a.amount) - Number(a.recovered));
    await app.patch('advances', a.id, { recovered: round2(Number(a.recovered) + take) }, a);
    left -= take;
  }
}

/** Contra (same entity) or inter-entity transfer: two linked drafts approved together */
export async function transfer(app: App, fromId: number, toId: number, amount: number, date: string, note: string | null, reference: string | null) {
  const from = await app.db.first('SELECT a.*, e.name AS entity_name FROM accounts a JOIN entities e ON e.id = a.entity_id WHERE a.id = ?', fromId);
  const to = await app.db.first('SELECT a.*, e.name AS entity_name FROM accounts a JOIN entities e ON e.id = a.entity_id WHERE a.id = ?', toId);
  // money leaves from the open workspace; it may go to any entity this person works with (each keeps its own entry)
  const reach = (app.access.allEntities.length ? app.access.allEntities : app.access.entities).map((e) => e.id);
  if (!from || !to || !app.access.entityIds().includes(from.entity_id) || !reach.includes(to.entity_id)) throw new UserError('Choose accounts you have access to.');
  if (from.id === to.id) throw new UserError('Choose two different accounts.');
  const inter = from.entity_id !== to.entity_id;
  const group = uuid();
  const out = await record(app, { entity_id: from.entity_id, account_id: from.id, date, direction: 'out', category: inter ? 'inter_entity_out' : 'contra_out', amount, reference, party_type: 'entity', party_name: inter ? to.entity_name : to.name, description: note, transfer_group: group, allow_duplicate: true });
  await record(app, { entity_id: to.entity_id, account_id: to.id, date, direction: 'in', category: inter ? 'inter_entity_in' : 'contra_in', amount, reference, party_type: 'entity', party_name: inter ? from.entity_name : from.name, description: note, transfer_group: group, allow_duplicate: true });
  return out;
}
