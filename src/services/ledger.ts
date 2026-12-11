// All money movement goes through here.
// - Every entry starts as a draft; another authorised person (or the owner) approves it.
// - Linked documents (invoice, salary, fee instalment) change only on approval, so balances never include unapproved money.
// - Duplicate guard: same entity/date/amount/direction + same reference, party or linked document.
import type { App } from '../lib/app';
import { UserError } from '../lib/app';
import { dmy, inr, round2, uuid } from '../lib/util';

export type TxInput = {
  entity_id?: number; branch_id?: number | null; account_id: number; date: string; direction: 'in' | 'out';
  category: string; amount: number; mode?: string | null; reference?: string | null; party_name?: string | null;
  party_type?: string | null; party_id?: number | null; batch_id?: number | null; link_type?: string | null;
  link_id?: number | null; transfer_group?: string | null; description?: string | null; attachment_key?: string | null;
  allow_duplicate?: boolean;
};

export async function accountBalance(app: App, accountId: number, upto?: string): Promise<number> {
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

export async function approve(app: App, txId: number) {
  const t = await app.db.find('transactions', txId);
  if (!t) throw new UserError('Entry not found.');
  if (t.status !== 'draft') throw new UserError('Only draft entries can be approved.');
  if (t.created_by === app.user!.id && !app.access.isOwner) throw new UserError('Maker-checker: another authorised person must approve an entry you created.');
  const stamp = { status: 'approved', approved_by: app.user!.id, approved_at: app.now() };
  await app.patch('transactions', t.id, stamp, t);
  await applyLink(app, t, +1);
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
  if (wasApproved) await applyLink(app, t, -1);
  if (t.transfer_group) {
    for (const other of await app.db.all(`SELECT * FROM transactions WHERE transfer_group = ? AND id != ?`, t.transfer_group, t.id)) {
      await app.patch('transactions', other.id, { status: stamp.status, reject_reason: reason }, other);
    }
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
