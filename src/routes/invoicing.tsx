// Service invoices (injection, IV drip, dressing … rates typed on the invoice), branded invoice + receipt documents,
// and the customer links for receipts.
import { receiptSections } from '../services/docdata';
import { raw } from 'hono/html';
import { router, need, form, notFound } from './_shared';
import { page } from '../lib/render';
import { UserError } from '../lib/app';
import { SERVICE_TYPES } from '../lib/config';
import { addDays, dmy, inr, round2, today } from '../lib/util';
import { Card } from '../views/ui';
import { Opt } from '../crud/options';
import { parseServiceLines, readInvoiceRows, saveServiceList, serviceList } from '../services/invoicing';
import { billSettings, upiLink } from '../services/bills';
import { ensurePatient } from '../services/staffapp';
import { actionBar, invoiceHtml, invoiceItems, paymentForText, receiptHtml, type ReceiptData } from '../views/docs';
import { t } from '../i18n';

const r = router();

async function scopedRow(app: any, table: string, id: number | string, headOffice = false) {
  const s = app.access.scope('t', { headOffice });
  const row = await app.db.first(`SELECT t.* FROM ${table} t WHERE t.id = ? AND ${s.sql}`, Number(id), ...s.params);
  if (!row) throw notFound();
  return row;
}

/* ============================ service invoice form ============================ */
async function invoiceForm(app: any, opts: { client?: any; inv?: any }) {
  const ws = app.access.workspace;
  const entityId = opts.client?.entity_id ?? opts.inv?.entity_id ?? ws?.id;
  const list = entityId ? await serviceList(app, entityId) : [];
  const clients = opts.client ? null : await Opt.clients(app);
  const rows = opts.inv?.items_json ? JSON.parse(opts.inv.items_json) : [{ name: '', qty: 1, rate: 0 }];
  const action = opts.inv ? `/invoices/${opts.inv.id}/service` : '/invoices/service';
  return page(app, opts.inv ? `Edit ${opts.inv.invoice_no}` : 'New service invoice', (
    <form method="post" action={action} class="mx-auto max-w-4xl space-y-4" x-data={`invForm(${JSON.stringify(rows)}, ${JSON.stringify(Number(opts.inv?.discount ?? 0))})`}>
      <div class="card space-y-4 p-5">
        <h1 class="text-lg font-semibold">{opts.inv ? `${t('Edit invoice')} ${opts.inv.invoice_no}` : t('New service invoice')}<span class="block text-sm font-normal text-slate-500">{t('Injection, IV drip, dressing and other services. Rates start at ₹0 — type the rate on the invoice.')}</span></h1>
        <div class="grid gap-4 sm:grid-cols-3">
          {opts.client ? <div class="sm:col-span-1"><div class="text-xs text-slate-500">{t('Client')}</div><div class="font-medium">{opts.client.name}</div><div class="text-xs text-slate-500">{opts.client.client_code}</div><input type="hidden" name="client_id" value={opts.client.id} /></div>
            : <label class="block text-sm font-medium sm:col-span-1">{t('Client')} *<select name="client_id" required class="inp mt-1"><option value="">—</option>{Object.entries(clients!).map(([k, v]) => <option value={k} selected={String(opts.inv?.client_id ?? '') === k}>{v}</option>)}</select></label>}
          <label class="block text-sm font-medium">{t('Invoice date')}<input type="date" name="invoice_date" value={opts.inv?.invoice_date ?? today()} max={today()} required class="inp mt-1" /></label>
          <label class="block text-sm font-medium">{t('Due on')}<input type="date" name="due_on" value={opts.inv?.due_on ?? today()} required class="inp mt-1" /></label>
        </div>
      </div>
      <div class="card overflow-x-auto p-0">
        <datalist id="svc">{list.map((x) => <option value={x.name}></option>)}</datalist>
        <table class="tbl w-full"><thead><tr><th>{t('Service')}</th><th class="w-24">{t('Qty')}</th><th class="w-36">{t('Rate (₹)')}</th><th class="w-32 text-right">{t('Amount')}</th><th class="w-10"></th></tr></thead>
          <tbody>
            <template x-for="(row, i) in rows" {...{ ':key': 'i' }}>
              <tr>
                <td><input name="item_name" list="svc" x-model="row.name" {...{ '@change': 'pick(row)' }} class="inp" placeholder={t('Choose or type a service')} /></td>
                <td><input name="item_qty" type="number" min="0.5" step="0.5" x-model="row.qty" class="inp text-right" /></td>
                <td><input name="item_rate" type="number" min="0" step="any" x-model="row.rate" class="inp text-right" /></td>
                <td class="text-right font-medium" x-text="money((Number(row.qty)||0)*(Number(row.rate)||0))"></td>
                <td><button type="button" class="text-slate-400 hover:text-rose-600" {...{ '@click': 'rows.splice(i,1); if(!rows.length) add()' }} aria-label="Remove">✕</button></td>
              </tr>
            </template>
          </tbody>
          <tfoot>
            <tr><td colspan={5}><button type="button" class="btn btn-g !py-1.5 text-sm" {...{ '@click': 'add()' }}>+ {t('Add a service')}</button></td></tr>
            <tr><td colspan={3} class="text-right text-sm">{t('Subtotal')}</td><td class="text-right" x-text="money(sub())"></td><td></td></tr>
            <tr><td colspan={3} class="text-right text-sm">{t('Discount (₹)')}</td><td><input name="discount" type="number" min="0" step="any" x-model="disc" class="inp text-right" /></td><td></td></tr>
            <tr><td colspan={3} class="text-right font-semibold">{t('Total')}</td><td class="text-right text-lg font-bold" x-text="money(Math.max(0, sub() - (Number(disc)||0)))"></td><td></td></tr>
          </tfoot></table>
      </div>
      <div class="card space-y-3 p-5">
        <label class="block text-sm font-medium">{t('Notes on the invoice')}<textarea name="notes" rows={2} maxlength={600} class="inp mt-1">{opts.inv?.notes ?? ''}</textarea></label>
        <label class="flex items-center gap-2 text-sm"><input type="checkbox" name="remember" value="1" class="h-4 w-4" /> {t('Remember these rates as the default for next time')}</label>
        <button class="btn btn-p">{opts.inv ? t('Save invoice') : t('Create invoice')}</button>
      </div>
      {raw(`<script>function invForm(rows,disc){var L=${JSON.stringify(Object.fromEntries(list.map((x) => [x.name, x.rate])))};return{rows:rows.map(function(r){return{name:r.name,qty:r.qty,rate:r.rate}}),disc:disc,
add:function(){this.rows.push({name:'',qty:1,rate:0})},pick:function(row){if(L[row.name]!==undefined&&!(Number(row.rate)>0))row.rate=L[row.name]},
sub:function(){return this.rows.reduce(function(a,r){return a+(Number(r.qty)||0)*(Number(r.rate)||0)},0)},money:function(n){return '₹'+(Math.round(n*100)/100).toLocaleString('en-IN')}}}</script>`)}
    </form>
  ));
}

r.get('/invoices/service/new', need('finance', 'care'), async (c) => {
  const app = c.get('app');
  const cid = Number(c.req.query('client_id')) || 0;
  const client = cid ? await scopedRow(app, 'clients', cid) : null;
  return invoiceForm(app, { client });
});

async function saveService(app: any, f: FormData, inv: any | null) {
  const client = await scopedRow(app, 'clients', String(f.get('client_id') ?? inv?.client_id ?? 0));
  const rows = readInvoiceRows(f);
  const sub = round2(rows.reduce((a, x) => a + x.amount, 0));
  const discount = round2(Number(f.get('discount') || 0));
  if (!(discount >= 0) || discount > sub) throw new UserError('Discount cannot be more than the subtotal.');
  const total = round2(sub - discount);
  if (!(total > 0)) throw new UserError('Enter the rates — the invoice total is ₹0.');
  const date = String(f.get('invoice_date') ?? today()), due = String(f.get('due_on') ?? date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today()) throw new UserError('Invoice date must be today or earlier.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(due) || due < date) throw new UserError('Due date cannot be before the invoice date.');
  if (f.get('remember')) {
    const list = await serviceList(app, client.entity_id);
    const map = new Map(list.map((x) => [x.name, x]));
    for (const x of rows) { const it = map.get(x.name); if (it) it.rate = x.rate; else list.push({ name: x.name, rate: x.rate }); }
    await saveServiceList(app, client.entity_id, list);
  }
  const data = { client_id: client.id, items_json: JSON.stringify(rows), discount, amount: total, invoice_date: date, due_on: due, notes: String(f.get('notes') ?? '').trim().slice(0, 600) || null };
  if (inv) { await app.patch('invoices', inv.id, data, inv); return inv.id; }
  await ensurePatient(app, client);
  return app.insert('invoices', { ...data, entity_id: client.entity_id, branch_id: client.branch_id, invoice_no: await app.nextCode(client.entity_id, 'INV'), kind: 'service', status: 'issued', paid_amount: 0 });
}

r.post('/invoices/service', need('finance', 'care'), async (c) => {
  const app = c.get('app');
  const id = await saveService(app, await form(c), null);
  return app.back({ ok: 'Invoice created. Send it to the client with WhatsApp or Share.' }, `/m/invoices/${id}`);
});

r.get('/invoices/:id{[0-9]+}/edit-service', need('finance', 'care'), async (c) => {
  const app = c.get('app');
  const inv = await scopedRow(app, 'invoices', c.req.param('id'));
  if (inv.kind !== 'service') throw new UserError('Only service invoices are edited here.');
  if (Number(inv.paid_amount) > 0 || inv.status === 'cancelled') throw new UserError('This invoice already has a payment (or is cancelled) and cannot be changed.');
  return invoiceForm(app, { inv, client: await app.db.find('clients', inv.client_id) });
});

r.post('/invoices/:id{[0-9]+}/service', need('finance', 'care'), async (c) => {
  const app = c.get('app');
  const inv = await scopedRow(app, 'invoices', c.req.param('id'));
  if (inv.kind !== 'service' || Number(inv.paid_amount) > 0 || inv.status === 'cancelled') throw new UserError('This invoice cannot be changed now.');
  if (await app.db.value(`SELECT id FROM transactions WHERE link_type = 'invoice' AND link_id = ? AND status = 'draft'`, inv.id)) throw new UserError('A receipt for this invoice is waiting for approval. Decide it first.');
  await saveService(app, await form(c), inv);
  return app.back({ ok: 'Invoice updated.' }, `/m/invoices/${inv.id}`);
});

/* ============================ service list ============================ */
r.get('/invoices/services', need('finance', 'care'), async (c) => {
  const app = c.get('app');
  const ws = app.access.workspace;
  if (!ws) throw new UserError('Open a business first.');
  const list = await serviceList(app, ws.id);
  return page(app, 'Service list', (
    <form method="post" action="/invoices/services" class="card mx-auto max-w-2xl space-y-4 p-5">
      <h1 class="text-lg font-semibold">{t('Services for invoices')} · {ws.name}</h1>
      <p class="text-sm text-slate-600">{t('One service per line. Add a default rate after a | if you like (e.g. "Injection — IM | 150"); without one the rate starts at ₹0 and is typed on each invoice.')}</p>
      <textarea name="list" rows={18} class="inp font-mono text-sm">{list.map((x) => (x.rate ? `${x.name} | ${x.rate}` : x.name)).join('\n')}</textarea>
      <button class="btn btn-p">{t('Save list')}</button>
    </form>
  ));
});

r.post('/invoices/services', need('finance', 'care'), async (c) => {
  const app = c.get('app');
  const ws = app.access.workspace;
  if (!ws) throw new UserError('Open a business first.');
  await saveServiceList(app, ws.id, parseServiceLines(String((await form(c)).get('list') ?? '')));
  return app.back({ ok: 'Service list saved.' });
});

/* ============================ documents ============================ */
export async function invoiceDoc(app: any, inv: any, bar: string) {
  const [ent, client, s] = await Promise.all([app.db.find('entities', inv.entity_id), app.db.find('clients', inv.client_id), billSettings(app, inv.entity_id)]);
  const duty = inv.assignment_id ? await app.db.find('assignments', inv.assignment_id) : null;
  const items = invoiceItems(inv, SERVICE_TYPES[duty?.service_type ?? client?.service_type] ?? 'Care service');
  const bal = Math.max(0, Number(inv.amount) - Number(inv.paid_amount));
  return invoiceHtml({ ent, inv, client: client ?? {}, items, upi: upiLink(s, { total: bal, bill_no: inv.invoice_no }, ent.name), upiId: s.upi_id });
}

export async function receiptData(app: any, tx: any): Promise<ReceiptData> {
  const ent = await app.db.find('entities', tx.entity_id);
  const by = tx.created_by ? await app.db.value('SELECT name FROM users WHERE id = ?', tx.created_by) : null;
  let acct: number | null = null, paid: number | null = null, due: number | null = null, extra: string | null = tx.description ?? null, course: string | null | undefined, period: string | null = null;
  if (tx.link_type === 'invoice' && tx.link_id) {
    const inv = await app.db.find('invoices', tx.link_id);
    if (inv) { acct = Number(inv.amount); paid = Number(inv.paid_amount) + (tx.status === 'draft' ? Number(tx.amount) : 0); due = Math.max(0, acct - paid); extra = `Invoice ${inv.invoice_no}`; if (inv.period_start) period = `${dmy(inv.period_start)} to ${dmy(inv.period_end)}`; }
  } else if (tx.link_type === 'fee_installment' && tx.link_id) {
    const ins = await app.db.first(`SELECT i.*, a.total_fee, a.fee_paid, co.name AS course FROM fee_installments i JOIN admissions a ON a.id = i.admission_id JOIN batches b ON b.id = a.batch_id JOIN courses co ON co.id = b.course_id WHERE i.id = ?`, tx.link_id).catch(() => null);
    if (ins) { acct = Number(ins.total_fee ?? ins.amount); paid = Number(ins.fee_paid ?? 0) + (tx.status === 'draft' ? Number(tx.amount) : 0); due = Math.max(0, acct - paid); course = ins.course; extra = ins.course; }
  } else if (tx.link_type === 'staff_bill' && tx.link_id) {
    const b = await app.db.find('staff_bills', tx.link_id);
    if (b) { acct = Number(b.total); paid = Number(tx.amount); due = Math.max(0, acct - paid); extra = `Bill ${b.bill_no}`; }
  }
  let total: number | undefined, modes: string[] | undefined, parts: any[] = [];
  if (tx.split_group) {
    parts = await app.db.all(`SELECT amount, mode, reference FROM transactions WHERE split_group = ? AND status IN ('draft','approved')`, tx.split_group);
    if (parts.length > 1) { total = parts.reduce((a: number, p: any) => a + Number(p.amount), 0); modes = parts.map((p: any) => String(p.mode ?? '')); if (paid !== null && tx.status === 'draft') paid = paid - Number(tx.amount) + total!; if (acct !== null && paid !== null) due = Math.max(0, acct - paid); }
  }
  if (course === undefined && ent?.code === 'DCA') course = tx.batch_id ? await app.db.value('SELECT co.name FROM batches b JOIN courses co ON co.id = b.course_id WHERE b.id = ?', tx.batch_id) : null;
  if (!course && ent?.code === 'DCA') course = /\b(ANM|GDA|care\s*giver)\b/i.exec(String(tx.description ?? ''))?.[1] ?? course ?? null;
  const extraDocs = await receiptSections(app, tx, parts);
  return { ent, tx, sections: extraDocs.sections, clientId: extraDocs.clientId, location: extraDocs.location, receivedBy: by, acct, paid, due, paymentFor: paymentForText(tx, extra?.replace(/ · Split \d\/\d:.*$/, '') ?? null), course, status: tx.status, total, modes, period };
}

r.get('/r/:token', async (c) => {
  const app = c.get('app');
  const tk = c.req.param('token');
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(tk)) throw notFound();
  const tx = await app.db.first(`SELECT * FROM transactions WHERE share_token = ? AND direction = 'in'`, tk);
  if (!tx) throw notFound();
  c.header('Cache-Control', 'no-store'); c.header('X-Robots-Tag', 'noindex');
  return c.html(receiptHtml({ ...(await receiptData(app, tx)), customer: true }, actionBar()));
});

/* ============================ the old print pages now use the branded documents ============================ */
r.get('/invoices/:id{[0-9]+}/print', need('finance', 'care'), async (c) => {
  const app = c.get('app');
  const inv = await scopedRow(app, 'invoices', c.req.param('id'), true);
  return c.html(await invoiceDoc(app, inv, actionBar({ back: `/m/invoices/${inv.id}` })));
});

r.get('/transactions/:id{[0-9]+}/receipt', need('finance', 'finance.check'), async (c) => {
  const app = c.get('app');
  const tx = await scopedRow(app, 'transactions', c.req.param('id'), true);
  if (tx.direction !== 'in') throw new UserError('Receipts are for money received.');
  return c.html(receiptHtml(await receiptData(app, tx), actionBar({ back: `/m/transactions/${tx.id}` })));
});

void addDays; void dmy; void inr; void Card;
export default r;
