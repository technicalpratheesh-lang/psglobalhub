// Staff bills: staff make a bill on their phone and send it on WhatsApp; customers open a public bill link (with UPI pay);
// the office sees every bill and verifies the payment arrived (draft Day book receipt for the usual approval).
import { raw } from 'hono/html';
import { router, auth, need, form, notFound, forbid } from './_shared';
import { mobile, page } from '../lib/render';
import { UserError } from '../lib/app';
import { FIELD_ROLES } from '../lib/config';
import { addDays, dmy, inr, label, today } from '../lib/util';
import { Badge, Card, Empty, PostButton } from '../views/ui';
import { BarePage } from '../views/layout';
import { canReachClient, ensurePatient, myStaff, readGps, upload } from '../services/staffapp';
import { billDistance, billSettings, createBill, parsePriceList, readItems, saveBillSettings, travel, upiLink, verifyBill, waNumber, whatsappText } from '../services/bills';
import { gpsScript } from '../views/careforms';
import { ShareBox } from '../views/sharebox';
import { t } from '../i18n';

const r = router();
const tone = (s: string) => (s === 'verified' ? 'green' : s === 'reported' ? 'amber' : s === 'cancelled' ? 'slate' : 'red');
const statusText: Record<string, string> = { unpaid: 'Unpaid', reported: 'Paid — office to verify', verified: 'Payment verified', cancelled: 'Cancelled' };

/** Clients this staff member can bill */
async function billableClients(app: any) {
  const u = app.user;
  if (u.role === 'staff' || app.can('care')) {
    const s = app.access.scope('t');
    if (u.role === 'staff') return app.db.all(`SELECT id, name, location, patient_name FROM clients WHERE entity_id = ? AND status IN ('active','prospect') ORDER BY name LIMIT 800`, u.entity_id);
    return app.db.all(`SELECT t.id, t.name, t.location, t.patient_name FROM clients t WHERE t.status IN ('active','prospect') AND ${s.sql} ORDER BY t.name LIMIT 800`, ...s.params);
  }
  if (u.role === 'field_coordinator') return app.db.all(`SELECT id, name, location, patient_name FROM clients WHERE branch_id = ? AND status IN ('active','prospect') ORDER BY name`, u.branch_id);
  return app.db.all(`SELECT DISTINCT c.id, c.name, c.location, c.patient_name FROM assignments a JOIN staff_members s ON s.id = a.staff_member_id JOIN clients c ON c.id = a.client_id
    WHERE s.user_id = ? AND (a.status = 'active' OR COALESCE(a.end_date, a.updated_at) >= ?) ORDER BY c.name`, u.id, addDays(today(), -30));
}

async function myBill(app: any, id: string) {
  const b = await app.db.first('SELECT b.*, c.name AS client_name, c.phone AS client_phone, c.location FROM staff_bills b JOIN clients c ON c.id = b.client_id WHERE b.id = ?', Number(id));
  if (!b) throw notFound();
  if (b.user_id !== app.user.id && !app.can('finance') && !app.can('care')) throw forbid();
  return b;
}

/* ============================ staff: my bills ============================ */
r.get('/bills', auth, async (c) => {
  const app = c.get('app');
  const rows = await app.db.all('SELECT b.*, c.name AS client_name FROM staff_bills b JOIN clients c ON c.id = b.client_id WHERE b.user_id = ? ORDER BY b.id DESC LIMIT 60', app.user!.id);
  const due = rows.filter((b: any) => b.status === 'unpaid').reduce((a: number, b: any) => a + Number(b.total), 0);
  return mobile(app, t('Bills'), (
    <>
      <div class="card flex items-center justify-between p-4"><div><div class="text-lg font-semibold">{t('My bills')}<span class="block text-xs font-normal text-slate-500">എന്റെ ബില്ലുകൾ · {t('Unpaid')} {inr(due)}</span></div></div><a href="/bills/new" class="btn btn-p">+ {t('New bill')}</a></div>
      <div class="card p-2">{rows.length ? rows.map((b: any) => (
        <a href={`/bills/${b.id}`} class="flex items-center gap-3 border-b border-slate-100 px-2 py-2.5 last:border-0">
          <span class="min-w-0 flex-1"><span class="block truncate text-sm font-medium">{b.client_name}</span><span class="block text-xs text-slate-500">{b.bill_no} · {dmy(b.bill_date)}{b.shared_at ? ' · ✓ WhatsApp' : ''}</span></span>
          <span class="text-right"><b class="block text-sm">{inr(b.total)}</b><Badge v={statusText[b.status]} tone={tone(b.status)} /></span>
        </a>)) : <p class="p-4 text-center text-sm text-slate-500">{t('No bills yet.')}</p>}</div>
    </>
  ));
});

r.get('/bills/new', auth, async (c) => {
  const app = c.get('app');
  const clients = await billableClients(app);
  const cid = Number(c.req.query('client_id')) || (clients.length === 1 ? clients[0].id : 0);
  const cl = cid ? await canReachClient(app, cid) : null;
  if (!cl) {
    return mobile(app, t('New bill'), (
      <form method="get" action="/bills/new" class="card space-y-3 p-4">
        <div class="text-lg font-semibold">{t('New bill')}<span class="block text-xs font-normal text-slate-500">പുതിയ ബിൽ · {t('Choose the customer')}</span></div>
        {clients.length ? <select name="client_id" required class="inp">{clients.map((x: any) => <option value={x.id}>{x.name}{x.patient_name ? ` · ${x.patient_name}` : ''}{x.location ? ` · ${x.location}` : ''}</option>)}</select> : <p class="text-sm text-slate-500">{t('You have no customers to bill. Customers of your duties appear here.')}</p>}
        {clients.length ? <button class="btn btn-p w-full">{t('Next')}</button> : null}
      </form>
    ));
  }
  const s = await billSettings(app, cl.entity_id);
  const d = await billDistance(app, cl, { lat: null, lng: null });
  const tr = travel(d.km, s);
  const patients = (await ensurePatient(app, cl)) ? await app.db.all('SELECT id, name, patient_code FROM patients WHERE client_id = ? ORDER BY id', cl.id) : [];
  const prices = JSON.stringify(s.items.map((x) => x.amount));
  return mobile(app, t('New bill'), (
    <form method="post" action={`/bills?client_id=${cl.id}`} class="space-y-4" data-gps x-data={`{q:${JSON.stringify(s.items.map(() => 0))},ex:0,p:${prices},tc:${tr.charge},get sub(){return this.q.reduce((a,x,i)=>a+(Number(x)||0)*this.p[i],0)+(Number(this.ex)||0)}}`}>
      <input type="hidden" name="lat" /><input type="hidden" name="lng" /><input type="hidden" name="accuracy" />
      <div class="card p-4">
        <div class="text-xs uppercase tracking-wide text-slate-500">{t('Bill for')}</div>
        <div class="text-lg font-semibold">{cl.name}</div><div class="text-sm text-slate-500">{cl.client_code}{cl.location ? ` · ${cl.location}` : ''}</div>
        {patients.length > 1 ? <select name="patient_id" class="inp mt-2">{patients.map((p: any) => <option value={p.id}>{p.name} · {p.patient_code}</option>)}</select> : patients[0] ? <input type="hidden" name="patient_id" value={patients[0].id} /> : null}
      </div>
      <div class="card p-4">
        <div class="mb-2 font-semibold">{t('Services')} · സേവനങ്ങൾ</div>
        {s.items.length ? s.items.map((it, i) => (
          <div class="flex items-center gap-3 border-t border-slate-100 py-2 first:border-0">
            <span class="min-w-0 flex-1 text-sm">{it.name}<span class="block text-xs text-slate-500">{inr(it.amount)}</span></span>
            <button type="button" class="btn btn-g !px-3 !py-1" {...{ '@click': `q[${i}]=Math.max(0,(Number(q[${i}])||0)-1)` }}>−</button>
            <input type="number" name={`qty_${i}`} min="0" max="99" class="inp !w-14 text-center" x-model={`q[${i}]`} />
            <button type="button" class="btn btn-g !px-3 !py-1" {...{ '@click': `q[${i}]=(Number(q[${i}])||0)+1` }}>+</button>
          </div>)) : <p class="text-sm text-amber-700">{t('The office has not set the price list yet. Ask your manager.')}</p>}
        <div class="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3">
          <input name="extra_name" maxlength={80} class="inp col-span-2" placeholder={t('Other (medicines / consumables)')} />
          <input name="extra_amount" type="number" min="0" step="any" class="inp" placeholder="₹" x-model="ex" />
        </div>
      </div>
      <div class="card space-y-1 p-4 text-sm">
        <div class="flex justify-between"><span>{t('Services')}</span><b x-text="'₹'+sub.toLocaleString('en-IN')"></b></div>
        <div class="flex justify-between"><span>{t('Travel')}{d.km !== null ? ` · ${d.km} km` : ''}<span class="block text-xs text-slate-500">{t('Free up to {a} km, then ₹{b} per km', { a: s.free_km, b: s.per_km })}</span></span>
          <b>{d.km !== null ? inr(tr.charge) : <span class="text-xs font-normal text-slate-500">{d.branchSet ? t('worked out from your location when you save') : t('office location not set — no travel charge')}</span>}</b></div>
        <div class="flex justify-between border-t border-slate-100 pt-2 text-base"><span>{t('Total')}</span><b x-text="'₹'+(sub+tc).toLocaleString('en-IN')"></b></div>
      </div>
      <textarea name="notes" rows={2} maxlength={500} class="inp" placeholder={t('Note on the bill (optional)')}></textarea>
      <div class="gps-msg hidden rounded-xl bg-rose-50 p-3 text-sm text-rose-700" role="alert"></div>
      <button type="submit" class="btn btn-p w-full !py-3">{t('Make bill')} · ബിൽ ഉണ്ടാക്കുക</button>
    </form>
  ), raw(gpsScript(FIELD_ROLES.includes(app.user!.role))));
});

r.post('/bills', auth, async (c) => {
  const app = c.get('app');
  const cl = await canReachClient(app, Number(c.req.query('client_id')));
  if (!cl) throw forbid('This customer is not one of yours.');
  const f = await form(c);
  const s = await billSettings(app, cl.entity_id);
  const items = readItems(f, s.items);
  const gps = readGps(f);
  if (gps.lat === null && FIELD_ROLES.includes(app.user!.role)) throw new UserError('Location is needed to make a bill. Turn on GPS and allow location.');
  const pid = Number(f.get('patient_id')) || null;
  if (pid && !(await app.db.value('SELECT id FROM patients WHERE id = ? AND client_id = ?', pid, cl.id))) throw new UserError('Choose a patient of this customer.');
  const st = await myStaff(app);
  const id = await createBill(app, { client: cl, patientId: pid, staffId: st?.id ?? null, items, notes: String(f.get('notes') ?? '').trim().slice(0, 500) || null, gps });
  return app.back({ ok: 'Bill made. Send it to the customer on WhatsApp.' }, `/bills/${id}`);
});

r.get('/bills/:id{[0-9]+}', auth, async (c) => {
  const app = c.get('app');
  const b = await myBill(app, c.req.param('id'));
  const items: any[] = JSON.parse(b.items_json);
  const wa = waNumber(b.client_phone);
  const own = b.user_id === app.user!.id;
  return mobile(app, b.bill_no, (
    <>
      <div class="card p-4">
        <div class="flex items-start justify-between"><div><div class="text-xs text-slate-500">{b.bill_no} · {dmy(b.bill_date)}</div><div class="text-lg font-semibold">{b.client_name}</div></div><Badge v={statusText[b.status]} tone={tone(b.status)} /></div>
        <table class="tbl mt-3 w-full">{items.map((i) => <tr><td>{i.name}{i.qty > 1 ? ` × ${i.qty}` : ''}</td><td class="text-right">{inr(i.amount)}</td></tr>)}
          {Number(b.travel_charge) > 0 ? <tr><td>{t('Travel')} · {b.distance_km} km ({b.extra_km} km × {inr(b.per_km)})</td><td class="text-right">{inr(b.travel_charge)}</td></tr> : null}
          <tr><td class="font-semibold">{t('Total')}</td><td class="text-right text-lg font-bold">{inr(b.total)}</td></tr></table>
        {b.notes ? <p class="mt-2 text-sm text-slate-600">{b.notes}</p> : null}
        {b.office_note ? <p class="mt-2 text-sm text-amber-700">{t('Office')}: {b.office_note}</p> : null}
      </div>
      {own && b.status !== 'cancelled' ? (
        <form method="post" action={`/bills/${b.id}/share`} class="card p-4">
          <button class="btn w-full !bg-[#25D366] !py-3 text-white" disabled={!wa}><i data-lucide="message-circle" class="mr-1 inline h-5 w-5"></i>{t('Send on WhatsApp')}<span class="block text-[11px] font-normal">വാട്ട്‌സ്ആപ്പിൽ അയക്കുക</span></button>
          <p class="mt-2 text-center text-xs text-slate-500">{wa ? t('Opens WhatsApp on your phone with the bill and a link for the customer.') : t('This customer has no valid phone number. Ask the office to add it.')}{b.share_count ? ` · ${t('sent {n} time(s)', { n: b.share_count })}` : ''}</p>
        </form>) : null}
      {b.status !== 'cancelled' ? await (async () => { const ent = await app.db.find('entities', b.entity_id); const link = `${new URL(c.req.url).origin}/b/${b.share_token}`;
        return <details class="card p-4"><summary class="cursor-pointer text-sm font-medium text-teal-700">{t('Other ways to share (SMS, email, copy link)')}</summary><div class="mt-3">
          <ShareBox url={link} text={`${ent.name} — Bill ${b.bill_no}: ${inr(b.total)}`} wa={waNumber(b.client_phone)} title={`Bill ${b.bill_no}`} /></div></details>; })() : null}
      {own && b.status === 'unpaid' ? (
        <form method="post" action={`/bills/${b.id}/paid`} enctype="multipart/form-data" class="card space-y-3 p-4">
          <div class="font-semibold">{t('Customer paid?')} · പണം ലഭിച്ചോ?</div>
          <div class="grid grid-cols-2 gap-2">{[['cash', 'Cash'], ['upi', 'UPI / GPay']].map(([k, l]) => <label class="flex items-center gap-2 rounded-lg border border-slate-200 p-2.5 text-sm"><input type="radio" name="mode" value={k} required /> {t(l)}</label>)}</div>
          <input name="reference" maxlength={60} class="inp" placeholder={t('UPI reference / transaction ID (for UPI)')} />
          <label class="block text-sm">{t('Payment screenshot (optional)')}<input type="file" name="proof" accept="image/*,application/pdf" class="inp mt-1" /></label>
          <button class="btn btn-p w-full">{t('Mark as paid — office will verify')}</button>
        </form>) : null}
      {b.status === 'reported' ? <div class="card p-4 text-sm">{t('Paid by')} <b>{label(b.pay_mode)}</b>{b.pay_reference ? ` · ${b.pay_reference}` : ''}. {t('The office will check the money arrived.')}</div> : null}
      {own && b.status === 'unpaid' ? <div class="text-center"><PostButton action={`/bills/${b.id}/cancel`} text="Cancel this bill" style="g" confirm="Cancel this bill? The customer link will show it as cancelled." cls="text-sm" /></div> : null}
    </>
  ));
});

r.post('/bills/:id/share', auth, async (c) => {
  const app = c.get('app');
  const b = await myBill(app, c.req.param('id'));
  if (b.user_id !== app.user!.id) throw forbid();
  const wa = waNumber(b.client_phone);
  if (!wa) throw new UserError('This customer has no valid phone number.');
  const ent = await app.db.find('entities', b.entity_id);
  const cl = await app.db.find('clients', b.client_id);
  const link = `${new URL(c.req.url).origin}/b/${b.share_token}`;
  await app.db.run('UPDATE staff_bills SET shared_at = ?, share_count = share_count + 1, updated_at = ? WHERE id = ?', app.now(), app.now(), b.id);
  return c.redirect(`https://wa.me/${wa}?text=${encodeURIComponent(whatsappText(b, cl, ent.name, link))}`, 302);
});

r.post('/bills/:id/paid', auth, async (c) => {
  const app = c.get('app');
  const b = await myBill(app, c.req.param('id'));
  if (b.user_id !== app.user!.id || b.status !== 'unpaid') throw new UserError('This bill cannot be marked paid now.');
  const f = await form(c);
  const mode = String(f.get('mode') ?? '');
  if (!['cash', 'upi'].includes(mode)) throw new UserError('Choose how the customer paid.');
  const ref = String(f.get('reference') ?? '').trim().slice(0, 60) || null;
  const pf: any = f.get('proof');
  if (mode === 'upi' && !ref && !(pf instanceof File && pf.size)) throw new UserError('For UPI, enter the reference number or attach the payment screenshot.');
  const key = await upload(app, `bill-proofs/${b.id}`, f.get('proof'));
  await app.patch('staff_bills', b.id, { status: 'reported', pay_mode: mode, pay_reference: ref, pay_proof_key: key, reported_at: app.now() }, b);
  await app.alert('staff_bill', `${app.user!.name} reports ${inr(b.total)} received for bill ${b.bill_no} (${mode.toUpperCase()})`, { entity_id: b.entity_id, branch_id: b.branch_id, url: `/staff-bills/${b.id}`, dedupe_key: `sbill-${b.id}-paid` });
  return app.back({ ok: 'Marked paid. The office will verify the payment.' }, `/bills/${b.id}`);
});

r.post('/bills/:id/cancel', auth, async (c) => {
  const app = c.get('app');
  const b = await myBill(app, c.req.param('id'));
  if (b.status !== 'unpaid' || (b.user_id !== app.user!.id && !app.can('finance'))) throw new UserError('Only an unpaid bill can be cancelled.');
  await app.patch('staff_bills', b.id, { status: 'cancelled' }, b);
  return app.back({ ok: 'Bill cancelled.' }, FIELD_ROLES.includes(app.user!.role) ? '/bills' : `/staff-bills/${b.id}`);
});

/* ============================ public bill link (customer) ============================ */
r.get('/b/:token', async (c) => {
  const app = c.get('app');
  const tk = c.req.param('token');
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(tk)) throw notFound();
  const b = await app.db.first('SELECT b.*, c.name AS client_name, p.name AS patient_name FROM staff_bills b JOIN clients c ON c.id = b.client_id LEFT JOIN patients p ON p.id = b.patient_id WHERE b.share_token = ?', tk);
  if (!b) throw notFound();
  const ent = await app.db.find('entities', b.entity_id);
  const s = await billSettings(app, b.entity_id);
  const upi = b.status === 'unpaid' ? upiLink(s, b, ent.name) : null;
  const staff = await app.db.value<string>('SELECT name FROM users WHERE id = ?', b.user_id);
  const items: any[] = JSON.parse(b.items_json);
  c.header('Cache-Control', 'no-store'); c.header('X-Robots-Tag', 'noindex');
  return c.html(
    <BarePage title={`Bill ${b.bill_no}`} appName={ent.name} lang={app.lang}>
      <div class="mx-auto max-w-md p-4">
        <div class="card overflow-hidden">
          <div class="p-5 text-white" style={`background:${ent.color}`}><div class="text-xl font-bold">{ent.name}</div><div class="text-xs opacity-90">{ent.address}</div><div class="text-xs opacity-90">{ent.phone}{ent.gstin ? ` · GSTIN ${ent.gstin}` : ''}</div></div>
          <div class="p-5">
            <div class="flex justify-between text-sm"><span>Bill <b>{b.bill_no}</b></span><span>{dmy(b.bill_date)}</span></div>
            <div class="mt-1 text-sm">{b.client_name}{b.patient_name ? ` · Patient: ${b.patient_name}` : ''}</div>
            <table class="tbl mt-4 w-full text-sm">{items.map((i) => <tr><td>{i.name}{i.qty > 1 ? ` × ${i.qty}` : ''}</td><td class="text-right">{inr(i.amount)}</td></tr>)}
              {Number(b.travel_charge) > 0 ? <tr><td>Travel ({b.extra_km} km beyond {b.free_km} km)</td><td class="text-right">{inr(b.travel_charge)}</td></tr> : null}
              <tr><td class="font-semibold">Total</td><td class="text-right text-xl font-bold">{inr(b.total)}</td></tr></table>
            {b.notes ? <p class="mt-2 text-sm text-slate-600">{b.notes}</p> : null}
            <div class="mt-4 rounded-xl p-3 text-center text-sm font-medium" style={b.status === 'cancelled' ? 'background:#f1f5f9' : b.status === 'unpaid' ? 'background:#fff3d9;color:#795619' : 'background:#e4f4ec;color:#145c3c'}>
              {b.status === 'cancelled' ? 'This bill was cancelled.' : b.status === 'unpaid' ? 'Payment due · പണമടയ്ക്കാനുണ്ട്' : b.status === 'reported' ? 'Payment received — being confirmed · ലഭിച്ചു' : 'Paid — thank you · നന്ദി'}</div>
            {upi ? <a href={upi} class="btn btn-p mt-3 w-full !py-3">Pay {inr(b.total)} by UPI · UPI വഴി അടയ്ക്കുക</a> : null}
            {upi ? <p class="mt-2 text-center text-xs text-slate-500">UPI ID: {s.upi_id}. After paying, send the screenshot to {staff ?? 'our staff'} on WhatsApp.</p> : null}
            <p class="mt-4 text-center text-xs text-slate-400">Served by {staff ?? '—'} · {ent.name}</p>
          </div>
        </div>
      </div>
    </BarePage>,
  );
});

/* ============================ office: all bills ============================ */
r.get('/staff-bills', need('finance', 'care'), async (c) => {
  const app = c.get('app');
  const s = app.access.scope('t');
  const st = ['unpaid', 'reported', 'verified', 'cancelled', 'all'].includes(c.req.query('status') ?? '') ? c.req.query('status')! : 'reported';
  const from = /^\d{4}-\d{2}-\d{2}$/.test(c.req.query('from') ?? '') ? c.req.query('from')! : addDays(today(), -60);
  const rows = await app.db.all(`SELECT t.*, c.name AS client_name, u.name AS staff_name FROM staff_bills t JOIN clients c ON c.id = t.client_id LEFT JOIN users u ON u.id = t.user_id
    WHERE t.bill_date >= ? ${st === 'all' ? '' : 'AND t.status = ?'} AND ${s.sql} ORDER BY t.id DESC LIMIT 300`, from, ...(st === 'all' ? [] : [st]), ...s.params);
  const sums = await app.db.all(`SELECT t.status, COUNT(*) AS n, COALESCE(SUM(t.total), 0) AS amt FROM staff_bills t WHERE t.bill_date >= ? AND ${s.sql} GROUP BY t.status`, from, ...s.params);
  const sum = (k: string) => sums.find((x: any) => x.status === k) ?? { n: 0, amt: 0 };
  return page(app, 'Staff bills', (
    <div class="space-y-4">
      <div class="grid gap-3 sm:grid-cols-3">
        {[['unpaid', 'Unpaid', 'text-rose-600'], ['reported', 'Paid — to verify', 'text-amber-600'], ['verified', 'Verified', 'text-emerald-700']].map(([k, l, cls]) => (
          <a href={`/staff-bills?status=${k}&from=${from}`} class={`card p-4 ${st === k ? 'ring-2 ring-teal-500' : ''}`}><div class="text-xs text-slate-500">{t(l)}</div><div class={`text-2xl font-bold ${cls}`}>{inr(sum(k).amt)}</div><div class="text-xs text-slate-500">{sum(k).n} {t('bills')}</div></a>))}
      </div>
      <Card title="Staff bills" icon="receipt" right={<span class="flex items-center gap-2"><a class="text-sm text-teal-700" href={`/staff-bills?status=all&from=${from}`}>{t('All')}</a>{app.can('staff.approve') || app.can('finance') ? <a class="text-sm text-teal-700" href="/staff-bills/settings">{t('Price list & travel charge')}</a> : null}</span>} cls="overflow-x-auto">
        <table class="tbl w-full"><thead><tr><th>{t('Bill')}</th><th>{t('Customer')}</th><th>{t('Staff')}</th><th>{t('Travel')}</th><th>{t('Total')}</th><th>{t('Payment')}</th><th>{t('Status')}</th></tr></thead><tbody>
          {rows.length ? rows.map((b: any) => (
            <tr><td><a class="text-teal-700" href={`/staff-bills/${b.id}`}>{b.bill_no}</a><div class="text-xs text-slate-500">{dmy(b.bill_date)}{b.shared_at ? ' · WhatsApp ✓' : ''}</div></td><td>{b.client_name}</td><td>{b.staff_name}</td>
              <td class="text-sm">{b.distance_km != null ? `${b.distance_km} km` : '—'}{Number(b.travel_charge) > 0 ? <div class="text-xs text-slate-500">{inr(b.travel_charge)}</div> : null}</td>
              <td class="font-medium">{inr(b.total)}</td><td class="text-sm">{b.pay_mode ? label(b.pay_mode) : '—'}{b.pay_reference ? <div class="text-xs text-slate-500">{b.pay_reference}</div> : null}</td>
              <td><Badge v={t(statusText[b.status])} tone={tone(b.status)} /></td></tr>)) : <Empty cols={7} text="No bills." />}
        </tbody></table>
      </Card>
    </div>
  ));
});

r.get('/staff-bills/:id{[0-9]+}', need('finance', 'care'), async (c) => {
  const app = c.get('app');
  const s = app.access.scope('t');
  const b = await app.db.first(`SELECT t.*, c.name AS client_name, c.phone AS client_phone, u.name AS staff_name, v.name AS verifier, x.voucher_no, x.status AS tx_status FROM staff_bills t JOIN clients c ON c.id = t.client_id
    LEFT JOIN users u ON u.id = t.user_id LEFT JOIN users v ON v.id = t.verified_by LEFT JOIN transactions x ON x.id = t.transaction_id WHERE t.id = ? AND ${s.sql}`, Number(c.req.param('id')), ...s.params);
  if (!b) throw notFound();
  const items: any[] = JSON.parse(b.items_json);
  const accounts = await app.db.all('SELECT id, name, type FROM accounts WHERE entity_id = ? AND active = 1 ORDER BY name', b.entity_id);
  const proof = await app.fileUrl(b.pay_proof_key);
  const pick = accounts.find((a: any) => (b.pay_mode === 'cash' ? a.type === 'cash' : a.type !== 'cash'))?.id;
  return page(app, b.bill_no, (
    <div class="grid gap-4 lg:grid-cols-2">
      <Card title={`${b.bill_no} · ${b.client_name}`} right={<Badge v={t(statusText[b.status])} tone={tone(b.status)} />}>
        <div class="px-4 pb-4 text-sm">
          <div class="text-slate-500">{dmy(b.bill_date)} · {t('by')} {b.staff_name} · <a class="text-teal-700" href={`/m/clients/${b.client_id}`}>{t('customer')}</a> · <a class="text-teal-700" target="_blank" href={`/b/${b.share_token}`}>{t('customer view')}</a></div>
          <table class="tbl mt-2 w-full">{items.map((i) => <tr><td>{i.name}{i.qty > 1 ? ` × ${i.qty} @ ${inr(i.rate)}` : ''}</td><td class="text-right">{inr(i.amount)}</td></tr>)}
            <tr><td>{t('Travel')} · {b.distance_km != null ? `${b.distance_km} km (${b.distance_source === 'gps' ? t('from staff GPS') : t('saved customer location')})` : t('distance unknown')} · {t('free {a} km, ₹{b}/km', { a: b.free_km, b: b.per_km })}</td><td class="text-right">{inr(b.travel_charge)}</td></tr>
            <tr><td class="font-semibold">{t('Total')}</td><td class="text-right text-lg font-bold">{inr(b.total)}</td></tr></table>
          {b.notes ? <p class="mt-2">{b.notes}</p> : null}
          <p class="mt-2 text-xs text-slate-500">{b.shared_at ? `${t('Sent on WhatsApp')} ${dmy(b.shared_at, true)} (${b.share_count}×)` : t('Not sent on WhatsApp yet')}{b.lat != null ? <> · <a class="text-teal-700 underline" target="_blank" href={`https://www.google.com/maps?q=${b.lat},${b.lng}`}>{t('where the bill was made')}</a></> : null}</p>
        </div>
      </Card>
      <Card title="Payment">
        <div class="space-y-3 px-4 pb-4 text-sm">
          {b.pay_mode ? <div>{t('Staff reports')}: <b>{label(b.pay_mode)}</b>{b.pay_reference ? ` · ${b.pay_reference}` : ''} · {dmy(b.reported_at, true)}{proof ? <> · <a class="text-teal-700 underline" target="_blank" href={proof}>{t('screenshot')}</a></> : null}</div> : <div class="text-slate-500">{t('Staff have not reported a payment yet.')}</div>}
          {b.office_note ? <div class="text-amber-700">{b.office_note}</div> : null}
          {b.status === 'verified' ? <div class="rounded-lg bg-emerald-50 p-3 text-emerald-800">{t('Verified by')} {b.verifier} · {dmy(b.verified_at, true)} · {t('receipt')} <a class="underline" href={`/m/transactions/${b.transaction_id}`}>{b.voucher_no}</a> ({label(b.tx_status)})</div> : null}
          {['unpaid', 'reported'].includes(b.status) && app.can('finance') ? (
            <form method="post" action={`/staff-bills/${b.id}/verify`} class="space-y-2 rounded-xl border border-slate-200 p-3">
              <div class="font-medium">{t('Payment credited? Verify it')}</div>
              <p class="text-xs text-slate-500">{t('Check the money is in the cash box or bank / UPI statement, then record it. A draft receipt goes to the Day book for approval.')}</p>
              <select name="account_id" required class="inp">{accounts.map((a: any) => <option value={a.id} selected={a.id === pick}>{a.name} ({label(a.type)})</option>)}</select>
              <div class="grid grid-cols-2 gap-2"><input type="date" name="date" value={today()} max={today()} required class="inp" /><select name="mode" class="inp">{[['cash', 'Cash'], ['upi', 'UPI'], ['neft', 'Bank']].map(([k, l]) => <option value={k} selected={b.pay_mode === k}>{t(l)}</option>)}</select></div>
              <input name="reference" value={b.pay_reference ?? ''} maxlength={60} class="inp" placeholder={t('Reference')} />
              <input name="note" maxlength={200} class="inp" placeholder={t('Note (optional)')} />
              <button class="btn btn-p w-full">{t('Payment credited — record receipt')}</button>
            </form>) : null}
          {b.status === 'reported' && app.can('finance') ? (
            <form method="post" action={`/staff-bills/${b.id}/not-received`} class="flex gap-2"><input name="note" required maxlength={200} class="inp" placeholder={t('Why? e.g. not in bank statement')} /><button class="btn btn-d whitespace-nowrap">{t('Not received')}</button></form>) : null}
          {b.status === 'unpaid' && app.can('finance') ? <PostButton action={`/bills/${b.id}/cancel`} text="Cancel bill" style="g" confirm="Cancel this bill?" cls="text-sm" /> : null}
        </div>
      </Card>
    </div>
  ));
});

r.post('/staff-bills/:id/verify', need('finance'), async (c) => {
  const app = c.get('app');
  const s = app.access.scope('t');
  const b = await app.db.first(`SELECT t.* FROM staff_bills t WHERE t.id = ? AND ${s.sql}`, Number(c.req.param('id')), ...s.params);
  if (!b) throw notFound();
  const f = await form(c);
  const date = String(f.get('date') ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today()) throw new UserError('Choose the date the money arrived.');
  const mode = ['cash', 'upi', 'neft'].includes(String(f.get('mode'))) ? String(f.get('mode')) : null;
  await verifyBill(app, b, { account_id: Number(f.get('account_id')), date, mode, reference: String(f.get('reference') ?? '').trim() || null, note: String(f.get('note') ?? '').trim() || null });
  return app.back({ ok: 'Payment verified. A draft receipt is in the Day book for approval.' });
});

r.post('/staff-bills/:id/not-received', need('finance'), async (c) => {
  const app = c.get('app');
  const s = app.access.scope('t');
  const b = await app.db.first(`SELECT t.* FROM staff_bills t WHERE t.id = ? AND ${s.sql}`, Number(c.req.param('id')), ...s.params);
  if (!b || b.status !== 'reported') throw new UserError('Only a bill marked paid can be sent back.');
  const note = String((await form(c)).get('note') ?? '').trim().slice(0, 200);
  if (!note) throw new UserError('Give the reason.');
  await app.patch('staff_bills', b.id, { status: 'unpaid', office_note: `Payment not found: ${note}` }, b);
  await app.alert('staff_bill', `Payment for bill ${b.bill_no} was not found: ${note}`, { user_id: b.user_id, entity_id: b.entity_id, url: `/bills/${b.id}`, level: 'warning' });
  return app.back({ ok: 'Sent back to the staff member as unpaid.' });
});

/* ============================ office: price list & travel charge ============================ */
r.get('/staff-bills/settings', need('staff.approve', 'finance'), async (c) => {
  const app = c.get('app');
  const ws = app.access.workspace;
  if (!ws) throw new UserError('Open a business first.');
  const s = await billSettings(app, ws.id);
  const branches = await app.db.all('SELECT id, name, lat, lng FROM branches WHERE entity_id = ? ORDER BY name', ws.id);
  return page(app, 'Bill settings', (
    <form method="post" action="/staff-bills/settings" class="card mx-auto max-w-2xl space-y-4 p-5">
      <h1 class="text-lg font-semibold">{t('Staff bills — price list & travel charge')} · {ws.name}</h1>
      <label class="block text-sm font-medium">{t('Price list (one service per line: Name | amount)')}
        <textarea name="items" rows={10} class="inp mt-1 font-mono text-sm" placeholder={'Home visit | 300\nInjection (IM / IV) | 150\nWound dressing | 300\nCatheter change | 500\nRyles tube insertion | 600\nBP & sugar check | 100'}>{s.items.map((i) => `${i.name} | ${i.amount}`).join('\n')}</textarea>
        <span class="text-xs font-normal text-slate-500">{t('Staff can only pick these; the rate always comes from this list.')}</span></label>
      <div class="grid gap-4 sm:grid-cols-2">
        <label class="block text-sm font-medium">{t('Free distance (km)')}<input type="number" name="free_km" min="0" max="100" step="0.5" value={s.free_km} required class="inp mt-1" /></label>
        <label class="block text-sm font-medium">{t('Charge per km beyond that (₹)')}<input type="number" name="per_km" min="0" max="1000" step="any" value={s.per_km} required class="inp mt-1" /></label>
        <label class="block text-sm font-medium">{t('UPI ID for customer payments')}<input name="upi_id" value={s.upi_id} maxlength={60} pattern="[A-Za-z0-9._-]{2,}@[A-Za-z]{2,}" class="inp mt-1" placeholder="business@okaxis" /></label>
        <label class="block text-sm font-medium">{t('UPI payee name')}<input name="upi_name" value={s.upi_name} maxlength={60} class="inp mt-1" placeholder={ws.name} /></label>
      </div>
      <div class="rounded-xl bg-slate-50 p-3 text-sm">
        <div class="font-medium">{t('Distance is measured from each branch office (straight line) to the customer.')}</div>
        {branches.map((b: any) => <div class="mt-1">{b.name}: {b.lat != null ? <span class="text-emerald-700">{t('location set')}</span> : <a class="text-rose-600 underline" href={`/m/branches/${b.id}/edit`}>{t('set the branch location')}</a>}</div>)}
        <p class="mt-1 text-xs text-slate-500">{t('If a customer has no saved location, the staff phone location when the bill is made is used.')}</p>
      </div>
      <button class="btn btn-p">{t('Save')}</button>
    </form>
  ));
});

r.post('/staff-bills/settings', need('staff.approve', 'finance'), async (c) => {
  const app = c.get('app');
  const ws = app.access.workspace;
  if (!ws) throw new UserError('Open a business first.');
  const f = await form(c);
  const freeKm = Number(f.get('free_km')), perKm = Number(f.get('per_km'));
  if (!(freeKm >= 0 && freeKm <= 100) || !(perKm >= 0 && perKm <= 1000)) throw new UserError('Check the free distance and the charge per km.');
  const upi = String(f.get('upi_id') ?? '').trim();
  if (upi && !/^[A-Za-z0-9._-]{2,}@[A-Za-z]{2,}$/.test(upi)) throw new UserError('UPI ID looks wrong (example: business@okaxis).');
  await saveBillSettings(app, ws.id, { items: parsePriceList(String(f.get('items') ?? '')), free_km: freeKm, per_km: perKm, upi_id: upi, upi_name: String(f.get('upi_name') ?? '').trim().slice(0, 60) });
  return app.back({ ok: 'Bill settings saved.' });
});

/* ============================ client invoices: share link ============================ */
r.get('/i/:token', async (c) => {
  const app = c.get('app');
  const tk = c.req.param('token');
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(tk)) throw notFound();
  const inv = await app.db.first('SELECT i.*, c.name AS client_name, c.address, c.patient_name FROM invoices i JOIN clients c ON c.id = i.client_id WHERE i.share_token = ?', tk);
  if (!inv || inv.status === 'draft') throw notFound();
  const ent = await app.db.find('entities', inv.entity_id);
  const s = await billSettings(app, inv.entity_id);
  const bal = Math.max(0, Number(inv.amount) - Number(inv.paid_amount));
  const upi = bal > 0 && inv.status !== 'cancelled' ? upiLink(s, { total: bal, bill_no: inv.invoice_no }, ent.name) : null;
  c.header('Cache-Control', 'no-store'); c.header('X-Robots-Tag', 'noindex');
  return c.html(
    <BarePage title={`Invoice ${inv.invoice_no}`} appName={ent.name} lang={app.lang}>
      <div class="mx-auto max-w-md p-4">
        <div class="card overflow-hidden">
          <div class="p-5 text-white" style={`background:${ent.color}`}><div class="text-xl font-bold">{ent.name}</div><div class="text-xs opacity-90">{ent.address}</div><div class="text-xs opacity-90">{ent.phone}{ent.gstin ? ` · GSTIN ${ent.gstin}` : ''}</div></div>
          <div class="p-5">
            <div class="flex justify-between text-sm"><span>Invoice <b>{inv.invoice_no}</b></span><span>{dmy(inv.created_at)}</span></div>
            <div class="mt-1 text-sm">{inv.client_name}{inv.patient_name ? ` · Patient: ${inv.patient_name}` : ''}</div>
            <table class="tbl mt-4 w-full text-sm">
              <tr><td>Care service{inv.period_start ? <div class="text-xs text-slate-500">{dmy(inv.period_start)} to {dmy(inv.period_end)}</div> : null}</td><td class="text-right">{inv.days ? `${inv.days} days × ${inr(inv.rate)}` : ''}</td></tr>
              <tr><td class="font-semibold">Total</td><td class="text-right text-lg font-bold">{inr(inv.amount)}</td></tr>
              <tr><td>Received</td><td class="text-right">{inr(inv.paid_amount)}</td></tr>
              <tr><td class="font-semibold">Balance due</td><td class="text-right text-xl font-bold">{inr(bal)}</td></tr>
            </table>
            {inv.notes ? <p class="mt-2 text-sm text-slate-600">{inv.notes}</p> : null}
            <div class="mt-4 rounded-xl p-3 text-center text-sm font-medium" style={inv.status === 'cancelled' ? 'background:#f1f5f9' : bal > 0 ? 'background:#fff3d9;color:#795619' : 'background:#e4f4ec;color:#145c3c'}>
              {inv.status === 'cancelled' ? 'This invoice was cancelled.' : bal > 0 ? `Due ${inv.due_on ? 'by ' + dmy(inv.due_on) : ''} · പണമടയ്ക്കാനുണ്ട്` : 'Paid — thank you · നന്ദി'}</div>
            {upi ? <a href={upi} class="btn btn-p mt-3 w-full !py-3">Pay {inr(bal)} by UPI · UPI വഴി അടയ്ക്കുക</a> : null}
            {upi ? <p class="mt-2 text-center text-xs text-slate-500">UPI ID: {s.upi_id}. Please quote {inv.invoice_no} and send the screenshot to our office.</p> : null}
            <button onclick="window.print()" class="btn btn-g mt-3 w-full">Print / Save PDF</button>
          </div>
        </div>
      </div>
    </BarePage>,
  );
});

export default r;
