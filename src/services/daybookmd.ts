// "Owner review" Daybook register (Markdown report with a "Full saved Daybook register" table): final entries of the
// business being imported become approved Daybook entries. Drafts, entries held as possible duplicates, personal /
// unassigned payments and other businesses' entries are listed and skipped. Salary advances also become advances
// (recovered from salary); an advance already loaded from the duty sheet for the same staff and amount is linked
// instead of added twice. Re-importing the same report changes nothing (Record ID is kept as legacy_ref).
import type { App } from '../lib/app';

const clean = (v: any) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim(); return s || null; };
const money = (v: any) => { const n = Number(String(v ?? '').replace(/[₹,\s]/g, '')); return Number.isFinite(n) ? n : 0; };
const key = (h: string) => h.toLowerCase().replace(/[₹.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Rows of the "Full saved Daybook register" tables, keyed by heading. Null when the text is not such a report. */
export function daybookMdRows(text: string): Record<string, string>[] | null {
  const start = text.search(/^##\s+Full saved Daybook register/im);
  if (start < 0) return null;
  const rest = text.slice(start + 3);
  const endRel = rest.search(/^##\s/m);
  const block = endRel >= 0 ? rest.slice(0, endRel) : rest;
  const out: Record<string, string>[] = [];
  let head: string[] | null = null;
  let date = '';
  for (const line of block.split(/\r?\n/)) {
    const h = /^#{2,4}\s+(\d{4}-\d{2}-\d{2})\b/.exec(line.trim());
    if (h) { date = h[1]; continue; }
    if (!line.trim().startsWith('|')) continue;
    const cells = line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
    if (cells.every((c) => /^:?-{3,}:?$/.test(c))) continue;
    if (cells.map(key).includes('state') && cells.map(key).includes('kind')) { head = cells.map(key); continue; }
    if (!head) continue;
    const o: Record<string, string> = { __date: date };
    head.forEach((h, i) => { o[h] = cells[i] ?? ''; });
    out.push(o);
  }
  return out;
}

/** Office-expense category from the payee and notes. */
export function expenseCategory(payee: string, notes: string): string {
  const s = `${payee} ${notes}`.toLowerCase();
  if (/donation|charity|temple|church|mosque|masjid|sponsor|സംഭാവന/.test(s)) return 'donation';
  if (/\bfood\b|room food|meals?\b|tea\b|snacks?|breakfast|lunch|dinner|ഭക്ഷണം/.test(s)) return 'staff_food';
  if (/stationery|printing|print out|xerox|photocopy|\bpen\b|paper/.test(s)) return 'stationery';
  if (/bank charge|sms charge|service charge/.test(s)) return 'bank_charges';
  if (/kseb|electric|bsnl|landline|recharge|internet|telephone|phone bill|water bill/.test(s)) return 'utilities';
  if (/\brent\b/.test(s)) return 'rent';
  if (/ksfe|kuri|chit|\bloan\b|കടം|borrow/.test(s)) return 'loan_repayment';
  if (/daily collection|deposit/.test(s)) return 'contra_out';
  if (/bus|auto|taxi|travel|lodge|room|fuel|petrol|diesel/.test(s)) return 'travel';
  if (/assessment visit|allowance|visits?\b/.test(s)) return 'field_allowance';
  if (/salary advance/.test(s)) return 'staff_advance';
  return 'office_expense';
}

const MODE = (m: string) => /cash/i.test(m) ? 'cash' : /upi|gpay|google pay/i.test(m) ? 'upi' : /cheque/i.test(m) ? 'cheque' : /card/i.test(m) ? 'card' : 'neft';
const BANKS: [RegExp, string][] = [[/\bsib\b|south indian/i, 'SIB'], [/\biob\b|indian overseas/i, 'IOB'], [/federal/i, 'Federal'], [/hdfc/i, 'HDFC'], [/sbi\b|state bank/i, 'SBI'], [/canara/i, 'Canara']];

type Acc = { id: number; name: string; type: string };

export async function importDaybookMd(app: App, rows: Record<string, string>[], where: { id: number; entity_id: number }, dry: boolean) {
  const E = where.entity_id;
  const ent = await app.db.find('entities', E);
  const entName = String(ent?.name ?? '').toLowerCase();
  const stats = { created: 0, updated: 0, skipped: 0, errors: [] as string[], entries: 0, receipts: 0, payments: 0, advances: 0, linkedAdvances: 0, accountsAdded: [] as string[] };
  const accounts: Acc[] = await app.db.all(`SELECT id, name, type FROM accounts WHERE entity_id = ? AND active = 1`, E);
  const newAccounts = new Map<string, { name: string; type: string }>();
  const accountFor = (modeBank: string): string => {
    if (/cash/i.test(modeBank)) {
      const a = accounts.find((x) => x.type === 'cash' && /office/i.test(x.name)) ?? accounts.find((x) => x.type === 'cash');
      if (a) return 'id:' + a.id;
      newAccounts.set('cash', { name: 'Office Cash', type: 'cash' });
      return 'new:cash';
    }
    const bank = BANKS.find(([re]) => re.test(modeBank));
    if (bank) {
      const a = accounts.find((x) => x.type !== 'cash' && bank[0].test(x.name));
      if (a) return 'id:' + a.id;
      newAccounts.set(bank[1], { name: `${bank[1]} Bank`, type: 'bank' });
      return 'new:' + bank[1];
    }
    const a = accounts.find((x) => x.type !== 'cash');
    if (a) return 'id:' + a.id;
    newAccounts.set('bank', { name: 'Bank account', type: 'bank' });
    return 'new:bank';
  };

  const allClients = await app.db.all<any>(`SELECT id, legacy_id, name FROM clients WHERE entity_id = ?`, E);
  const allStaff = await app.db.all<any>(`SELECT id, legacy_id, name FROM staff_members WHERE entity_id = ?`, E);
  const clients = new Map(allClients.filter((x) => x.legacy_id).map((x) => [String(x.legacy_id), x]));
  const staff = new Map(allStaff.filter((x) => x.legacy_id).map((x) => [String(x.legacy_id), x]));
  const norm = (n: string) => n.toLowerCase().replace(/\b(dr|mr|mrs|ms)\b\.?/g, '').replace(/[^a-z]/g, '');
  /** by old number; else by name when exactly one person has it */
  const find = (list: any[], byReg: Map<string, any>, reg: string | null, name: string) => {
    const r = reg ? byReg.get(reg) : null;
    if (r) return { p: r, how: 'reg' };
    const same = list.filter((x) => norm(x.name) === norm(name));
    return same.length === 1 ? { p: same[0], how: 'name' } : { p: null, how: same.length > 1 ? 'many' : 'none' };
  };
  const newStaff = new Map<string, { name: string; reg: string | null }>();
  const done = new Set((await app.db.all<any>(`SELECT legacy_ref FROM transactions WHERE entity_id = ? AND legacy_ref LIKE 'DB:%'`, E)).map((x) => x.legacy_ref));
  const openSheetAdv = await app.db.all<any>(`SELECT id, payee_id, amount FROM advances WHERE entity_id = ? AND transaction_id IS NULL AND notes LIKE 'XL:%'`, E);

  const plan: any[] = [];
  const skip = (why: string, r: Record<string, string>) => { stats.skipped++; stats.errors.push(`⚠ ${r.__date ?? ''} ${clean(r['registered client payee']) ?? ''} ₹${money(r['amount'])}: ${why} — not imported`.replace(/\s+/g, ' ')); };
  for (const r of rows) {
    const state = (clean(r.state) ?? '').toLowerCase(), biz = clean(r.business) ?? '', kind = (clean(r.kind) ?? '').toLowerCase();
    const amount = money(r.amount), id = clean(r['record id']);
    if (!id || !amount) { skip('no record ID or amount', r); continue; }
    if (state !== 'final') { skip('draft', r); continue; }
    if (!biz.toLowerCase().includes(entName.split(' ')[0])) { skip(biz && !/not assigned/i.test(biz) ? `belongs to ${biz}` : `personal / unassigned (${clean(r.kind)})`, r); continue; }
    // "held" = possible duplicate in the old system: loaded as a draft for the owner to approve or reject
    const held = /held/i.test(r['v1 transfer reference'] ?? '');
    if (held) stats.errors.push(`⚠ ${r.__date} ${clean(r['registered client payee'])} ₹${money(r.amount)}: held as a possible duplicate — saved as a DRAFT; approve or reject it in Approvals`);
    const legacy = 'DB:' + id;
    if (done.has(legacy)) { stats.updated++; continue; }
    const payee = clean(r['registered client payee']) ?? '', patient = clean(r['patient client field']), reg = clean(r['reg no']);
    const notes = clean(r.notes) ?? '', ptype = clean(r['payment type']) ?? '';
    let direction = 'out', category = 'office_expense', party_type: string | null = 'vendor', party: any = null;
    let how = '';
    if (kind.includes('client receipt')) { direction = 'in'; category = 'client_receipt'; party_type = 'client'; ({ p: party, how } = find(allClients, clients, reg, payee)); }
    else if (kind.includes('staff payment')) { party_type = 'staff'; ({ p: party, how } = find(allStaff, staff, reg, payee)); category = /advance/i.test(ptype) ? 'staff_advance' : 'staff_salary'; }
    else if (kind.includes('office expense')) { category = expenseCategory(payee, notes); party_type = /^staff$/i.test(payee) ? 'other' : 'vendor'; }
    else if (kind.includes('loan received')) { direction = 'in'; category = 'loan_received'; party_type = 'other'; }
    else if (kind.includes('client refund')) { category = 'refund'; party_type = 'client'; ({ p: party, how } = find(allClients, clients, reg, payee)); }
    else if (kind.includes('contra')) {
      // a transfer between two of this business's accounts: one entry out, one in, both drafts for cross-approval
      const from = clean(r['contra from']), to = clean(r['contra to']), date = (r.__date ?? '').slice(0, 10);
      if (!from || !to || !/^\d{4}-\d{2}-\d{2}$/.test(date)) { skip('contra without from / to account', r); continue; }
      if (done.has(legacy + ':out')) { stats.updated++; continue; }
      const common = { date, amount, mode: 'neft', reference: clean(r.ref), checker: clean(r['cross approval']), party_type: 'entity', party_id: null, newKey: null, held: true, sheetAdv: null, transfer_group: legacy,
        description: `Contra ${from} → ${to}${clean(r.notes) ? ' · ' + clean(r.notes) : ''} — check both bank statements, then approve` };
      plan.push({ ...common, legacy: legacy + ':out', direction: 'out', category: 'contra_out', account: accountFor(from), party_name: to, staffName: to });
      plan.push({ ...common, legacy: legacy + ':in', direction: 'in', category: 'contra_in', account: accountFor(to), party_name: from, staffName: from });
      stats.errors.push(`⚠ ${date} contra ₹${amount} ${from} → ${to}: saved as two DRAFT entries (out and in) — approve after checking the bank statements`);
      continue;
    }
    else { skip(`kind "${clean(r.kind)}" is not loaded automatically`, r); continue; }
    const desc = [
      kind.includes('client') ? (patient ? `Patient: ${patient}` : null) : kind.includes('staff') ? (patient ? `Client: ${patient}` : null) : null,
      clean(r.duty), clean(r.start) ? `${clean(r.start)} → ${clean(r.end) ?? ''}` : null, clean(r.status), reg ? `Reg ${reg}` : null,
      notes || null, clean(r['v1 transfer reference'])?.replace(/^Transferred — /, 'V1 ') ?? null,
    ].filter(Boolean).join(' · ');
    const date = (r.__date ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { skip('no date', r); continue; }
    const who = kind.includes('client') ? 'client' : 'staff member';
    if (party && how === 'name' && reg) stats.errors.push(`⚠ ${date} ${payee}: old no. ${reg} not found, matched ${who} ${party.name} by name — check the number`);
    let newKey: string | null = null;
    if (!party && category === 'staff_advance') {
      // an advance must belong to a staff record so it can be recovered from salary
      newKey = reg ? 'R:' + reg : 'N:' + norm(payee);
      if (!newStaff.has(newKey)) newStaff.set(newKey, { name: payee, reg });
      stats.errors.push(`⚠ ${date} ${payee}${reg ? ` (old no. ${reg})` : ''}: not in the duty sheet — staff record added for this advance; complete the profile`);
    } else if (!party && kind.includes('staff')) newKey = reg ? 'R:' + reg : 'N:' + norm(payee); // linked below if an advance creates this person
    else if (!party && kind.includes('client')) stats.errors.push(`⚠ ${date} ${payee}${reg ? ` (old no. ${reg})` : ''}: no client found${how === 'many' ? ' (several with this name)' : ''} — saved with the name only`);
    let sheetAdv: any = null;
    if (category === 'staff_advance' && party) {
      const i = openSheetAdv.findIndex((a) => a.payee_id === party.id && Math.abs(Number(a.amount) - amount) < 0.01);
      if (i >= 0) { sheetAdv = openSheetAdv[i]; openSheetAdv.splice(i, 1); }
    }
    plan.push({ legacy, date, direction, category, amount, mode: MODE(clean(r['mode bank']) ?? ''), account: accountFor(clean(r['mode bank']) ?? ''),
      reference: clean(r.ref), checker: clean(r['cross approval']), party_name: party?.name ?? payee, party_type, party_id: party?.id ?? null, newKey, description: held ? `HELD — possible duplicate, check before approving · ${desc}` : desc, held, sheetAdv: held ? null : sheetAdv, staffName: party?.name ?? payee });
    if (held && sheetAdv) openSheetAdv.push(sheetAdv);
  }
  for (const p of plan) if (p.newKey && !newStaff.has(p.newKey)) {
    stats.errors.push(`⚠ ${p.date} ${p.party_name}${p.newKey.startsWith('R:') ? ` (old no. ${p.newKey.slice(2)})` : ''}: no staff member found — saved with the name only`);
    p.newKey = null;
  }
  stats.entries = plan.length;
  (stats as any).drafts = plan.filter((p) => p.held).length;
  stats.receipts = plan.filter((p) => p.direction === 'in').length;
  stats.payments = plan.length - stats.receipts;
  stats.advances = plan.filter((p) => p.category === 'staff_advance').length;
  stats.linkedAdvances = plan.filter((p) => p.sheetAdv).length;
  stats.accountsAdded = [...newAccounts.values()].map((a) => a.name);
  (stats as any).staffAdded = newStaff.size;
  stats.created = plan.length;
  if (dry || !plan.length) return stats;

  // accounts that do not exist yet
  const accId = new Map<string, number>(accounts.map((a) => ['id:' + a.id, a.id]));
  for (const [k, a] of newAccounts) accId.set('new:' + k, await app.insert('accounts', { entity_id: E, name: a.name, type: a.type, opening_balance: 0, active: 1 }));

  // staff who received an advance but are not in the system yet
  if (newStaff.size) {
    const codes = await app.reserveCodes(E, 'ST', newStaff.size);
    const list = [...newStaff.entries()];
    await app.db.batch(list.map(([, x], i) => app.db.insertStmt('staff_members', { entity_id: E, branch_id: where.id, staff_code: codes[i], legacy_id: x.reg ?? null, name: x.name.replace(/\b\w/g, (ch) => ch.toUpperCase()), status: 'available', verification: 'pending', employment: 'temporary', designation: 'Home Nurse', notes: 'Added from the Daybook (salary advance). Complete phone, ID proof and other details.' })));
    const ids = await app.db.all<any>(`SELECT id, legacy_id, name FROM staff_members WHERE entity_id = ? AND staff_code IN (${codes.map(() => '?').join(',')})`, E, ...codes);
    for (const p of plan) if (p.newKey) {
      const x = newStaff.get(p.newKey)!;
      const row = ids.find((y) => (x.reg && y.legacy_id === x.reg) || (!x.reg && norm(y.name) === norm(x.name)));
      if (row) { p.party_id = row.id; p.party_name = row.name; p.staffName = row.name; }
    }
  }

  // advances first (staff advances become recoverable), then the Daybook entries, then link both ways
  const advNew = plan.filter((p) => p.category === 'staff_advance' && !p.sheetAdv && p.party_id && !p.held);
  await app.db.batch(advNew.map((p) => app.db.insertStmt('advances', { entity_id: E, branch_id: where.id, payee_type: 'staff', payee_id: p.party_id, payee_name: p.staffName, date: p.date, amount: p.amount, recovered: 0, kind: 'advance', notes: `${p.legacy} Salary advance (Daybook)` })));
  const advIds = new Map((await app.db.all<any>(`SELECT id, notes FROM advances WHERE entity_id = ? AND notes LIKE 'DB:%'`, E)).map((x) => [String(x.notes).split(' ')[0], x.id]));
  const [rv, pv] = await Promise.all([
    stats.receipts ? app.reserveCodes(E, 'RV', stats.receipts, true) : [], stats.payments ? app.reserveCodes(E, 'PV', stats.payments, true) : [],
  ]);
  let ri = 0, pi = 0;
  const now = app.now();
  const stmts = plan.map((p) => {
    const advId = p.category === 'staff_advance' ? (p.sheetAdv?.id ?? advIds.get(p.legacy) ?? null) : null;
    return app.db.insertStmt('transactions', {
      entity_id: E, branch_id: where.id, account_id: accId.get(p.account), voucher_no: p.direction === 'in' ? rv[ri++] : pv[pi++], date: p.date, direction: p.direction,
      category: p.category, amount: p.amount, mode: p.mode, reference: p.reference, party_name: p.party_name, party_type: p.party_type, party_id: p.party_id,
      link_type: advId ? 'advance' : null, link_id: advId, description: p.description, status: p.held ? 'draft' : 'approved', created_by: app.user?.id ?? null,
      approved_by: p.held ? null : app.user?.id ?? null, approved_at: p.held ? null : now, legacy_ref: p.legacy, ...(p.transfer_group ? { transfer_group: p.transfer_group } : {}),
      ...(p.checker ? { office_checked_name: p.checker, office_checked_at: now } : {}),
    });
  });
  for (let i = 0; i < stmts.length; i += 100) await app.db.batch(stmts.slice(i, i + 100));
  const links = plan.filter((p) => p.category === 'staff_advance' && (p.sheetAdv || advIds.has(p.legacy))).map((p) => app.db.d1
    .prepare(`UPDATE advances SET transaction_id = (SELECT id FROM transactions WHERE legacy_ref = ?), date = ?, updated_at = datetime('now') WHERE id = ?`)
    .bind(p.legacy, p.date, p.sheetAdv?.id ?? advIds.get(p.legacy)));
  for (let i = 0; i < links.length; i += 100) await app.db.batch(links.slice(i, i + 100));
  return stats;
}
