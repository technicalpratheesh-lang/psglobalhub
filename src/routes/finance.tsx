import { brandOf } from '../views/docs';
// Finance: approvals, contra & inter-entity transfers, daily closing, payroll runs, salaries.
import * as Svc from '../services/svccycle';
import { Ticks } from '../views/ticks';
import { t } from '../i18n';
import { raw } from 'hono/html';
import { router, need, form, num, str, notFound, approver } from './_shared';
import { page } from '../lib/render';
import { UserError } from '../lib/app';
import { REGISTRY } from '../crud/registry';
import { findScoped } from '../crud/engine';
import { ALL_CATEGORIES, FIELD_ALLOWANCE } from '../lib/config';
import { addDays, diffDays, dmy, inr, label, minDate, today } from '../lib/util';
import { PrintLayout } from '../views/layout';
import { Empty } from '../views/ui';
import * as Ledger from '../services/ledger';
import * as Payroll from '../services/payroll';
import { Opt } from '../crud/options';

const r = router();
const get = async (c: any, slug: string, id: string) => {
  const row = await findScoped(c.get('app'), REGISTRY[slug], id);
  if (!row) throw notFound();
  return row;
};

/** Everything waiting for a decision, as cards that work on a phone: one tap to approve, reject with a reason */
r.get('/finance/approvals', need('finance', 'academy'), async (c) => {
  const app = c.get('app');
  const canApprove = app.access.mayApprove('money');
  const s = app.access.scope('t', { headOffice: true });
  const fs = app.access.scope('t');
  const fin = app.can('finance');
  const tx = fin ? await app.db.all(
    `SELECT t.*, a.name AS account_name, u.name AS creator_name, e.code AS entity_code, e.color, b.name AS branch_name FROM transactions t JOIN accounts a ON a.id = t.account_id
     JOIN entities e ON e.id = t.entity_id LEFT JOIN branches b ON b.id = t.branch_id LEFT JOIN users u ON u.id = t.created_by
     WHERE t.status = 'draft' AND ${s.sql} ORDER BY t.date, t.id LIMIT 300`, ...s.params,
  ) : [];
  const sal = fin ? await app.db.all(`SELECT t.*, e.code AS entity_code, e.color, b.name AS branch_name FROM salaries t JOIN entities e ON e.id = t.entity_id LEFT JOIN branches b ON b.id = t.branch_id WHERE t.status = 'draft' AND ${s.sql} ORDER BY t.due_on LIMIT 200`, ...s.params) : [];
  const claims = fin ? await app.db.all(`SELECT t.*, u.name AS user_name, c.name AS client_name, e.code AS entity_code, e.color FROM field_visits t JOIN users u ON u.id = t.user_id JOIN entities e ON e.id = t.entity_id LEFT JOIN clients c ON c.id = t.client_id WHERE t.status = 'submitted' AND ${fs.sql} ORDER BY t.started_at DESC LIMIT 100`, ...fs.params) : [];
  const certs = app.can('academy') ? await app.db.all(`SELECT t.*, s.name AS student_name, e.code AS entity_code, e.color FROM certificates t JOIN students s ON s.id = t.student_id JOIN entities e ON e.id = t.entity_id WHERE t.status = 'draft' AND ${app.access.scope('t', { hasBranch: false }).sql} ORDER BY t.id LIMIT 100`, ...app.access.scope('t', { hasBranch: false }).params) : [];
  const urls = new Map<number, string | null>();
  for (const x of tx) urls.set(x.id, await app.fileUrl(x.attachment_key));
  const me = app.user!.id;
  const total = tx.length + sal.length + claims.length + certs.length;
  const sum = (rows: any[], k: string) => rows.reduce((a, x) => a + Number(x[k] ?? 0), 0);

  const Card = (p: { kind: string; color: string; icon: string; title: any; amount?: number; dir?: 'in' | 'out'; lines: any[]; approve?: string; approveText?: string; reject?: string; rejectText?: string; open: string; extra?: any; blocked?: string }) => (
    <div class="card ap-card flex min-w-0 flex-col p-4" data-qf-item data-kind={p.kind} style={`border-left:4px solid ${p.color}`}>
      <div class="flex items-start gap-3">
        <span class="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600"><i data-lucide={p.icon} class="h-4 w-4"></i></span>
        <div class="min-w-0 flex-1">
          <a href={p.open} class="block truncate font-semibold hover:text-teal-700">{p.title}</a>
          {p.lines.filter(Boolean).map((l) => <div class="truncate text-xs text-slate-500">{l}</div>)}
        </div>
        {p.amount !== undefined ? <div class={`whitespace-nowrap text-right text-lg font-semibold ${p.dir === 'in' ? 'text-emerald-700' : p.dir === 'out' ? 'text-rose-700' : ''}`}>{p.dir === 'in' ? '+' : p.dir === 'out' ? '−' : ''}{inr(p.amount)}</div> : null}
      </div>
      {p.extra}
      <div class="ap-msg mt-2 hidden text-sm"></div>
      {p.blocked ? <div class="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">{p.blocked}</div> : (p.approve ? (
        <div class="ap-actions mt-3 flex gap-2">
          <form method="post" action={p.approve} class="quick flex-1"><button class="btn btn-p w-full"><i data-lucide="check"></i>{p.approveText ?? 'Approve'}</button></form>
          {p.reject ? <button type="button" class="btn btn-g" onclick="this.closest('.ap-card').querySelector('.ap-reject').classList.toggle('hidden')"><i data-lucide="x"></i>{p.rejectText ?? 'Reject'}</button> : null}
        </div>
      ) : null)}
      {p.reject && !p.blocked ? (
        <form method="post" action={p.reject} class="quick ap-reject mt-2 hidden flex gap-2">
          <input name="reason" class="inp flex-1" placeholder="Reason" required /><button class="btn btn-d">{p.rejectText ?? 'Reject'}</button>
        </form>
      ) : null}
    </div>
  );

  const twoStepOn = (await Promise.all(app.access.entityIds().map((e: number) => Ledger.twoStep(app, e)))).some(Boolean);
  return page(app, 'Approvals', (
    <>
      <a href="/finance/controls" class={`mb-3 flex items-center gap-2 rounded-xl px-3 py-2 text-sm ${twoStepOn ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>
        <i data-lucide={twoStepOn ? 'shield-check' : 'shield-alert'} class="h-4 w-4"></i>
        {twoStepOn ? 'Two-step approval is on: entry → office check by another person → MD approval.' : 'Two-step approval is off: one approval by another person posts an entry.'} <span class="ml-auto underline">Change</span></a>
      <div class="mb-4 flex flex-wrap items-end gap-3">
        <div><h1 class="text-xl font-semibold">Approvals</h1>
          <p class="text-sm text-slate-500">{total ? `${total} waiting for a decision` : 'Nothing waiting. 🎉'} · Entries count in balances only after someone other than the maker approves them (the owner may approve anything).</p></div>
        {canApprove && tx.length ? (
          <form method="post" action="/transactions/approve-many" class="ml-auto" data-confirm={t('Approve every receipt and payment you are allowed to approve?')}>
            {tx.filter((x) => x.created_by !== me || app.access.isOwner).map((x) => <input type="hidden" name="ids" value={x.id} />)}
            <button class="btn btn-g"><i data-lucide="check-check"></i>Approve all entries</button>
          </form>
        ) : null}
      </div>
      <div class="mb-4 flex flex-wrap gap-2" id="apTabs">
        {([['all', 'All', total], ['tx', 'Receipts & payments', tx.length], ['sal', 'Salaries', sal.length], ['claim', 'Field claims', claims.length], ['cert', 'Certificates', certs.length]] as const)
          .filter(([k, , n]) => k === 'all' || n).map(([k, l, n], i) => <button type="button" data-tab={k} class={`chip ${i === 0 ? 'on' : ''}`}>{l} <b>{n}</b></button>)}
      </div>
      {tx.length ? <div class="mb-2 text-xs text-slate-500">Receipts {inr(sum(tx.filter((x) => x.direction === 'in'), 'amount'))} · Payments {inr(sum(tx.filter((x) => x.direction === 'out'), 'amount'))}{sal.length ? ` · Salaries ${inr(sum(sal, 'net'))}` : ''}</div> : null}
      <div class="grid gap-3 md:grid-cols-2 2xl:grid-cols-3" id="apList">
        {tx.map((x) => <Card kind="tx" color={x.color} icon={x.direction === 'in' ? 'arrow-down-left' : 'arrow-up-right'} open={`/m/transactions/${x.id}`}
          title={x.party_name || (ALL_CATEGORIES[x.category] ?? label(x.category))} amount={Number(x.amount)} dir={x.direction}
          lines={[`${ALL_CATEGORIES[x.category] ?? label(x.category)} · ${x.account_name}`, `${x.voucher_no} · ${dmy(x.date)} · ${x.entity_code}${x.branch_name ? ' · ' + x.branch_name : ''}`, `${x.creator_name ?? ''}${x.reference ? ' · ref ' + x.reference : ''}`, x.split_group ? '⇄ Split payment — approving or rejecting applies to every part' : null]}
          extra={<div class="mt-2 flex flex-wrap items-center gap-2"><Ticks tx={x} />
            {!x.office_checked_at && app.can('finance.check') && (x.created_by !== me || app.access.isOwner) ? <form method="post" action={`/transactions/${x.id}/check`}><button class="text-xs font-medium text-teal-700 underline">{t('Mark office-checked')}</button></form> : null}
            {urls.get(x.id) ? <a target="_blank" data-preview={/\.pdf$/i.test(x.attachment_key) ? 'pdf' : 'image'} href={urls.get(x.id)!} class="inline-flex items-center gap-1 text-xs text-teal-700 underline"><i data-lucide="paperclip" class="h-3 w-3"></i>Proof</a> : null}</div>}
          approve={canApprove ? `/transactions/${x.id}/approve` : undefined} reject={canApprove ? `/transactions/${x.id}/reject` : undefined}
          blocked={!canApprove ? 'Waiting for an approver.' : x.created_by === me && !app.access.isOwner ? 'You made this entry — someone else must approve it.' : undefined} />)}
        {sal.map((x) => <Card kind="sal" color={x.color} icon="banknote" open={`/m/salaries/${x.id}`} title={x.payee_name} amount={Number(x.net)}
          lines={[`Salary ${dmy(x.period_start)} – ${dmy(x.period_end)} · ${Number(x.units)} ${x.unit_label}`, `${x.entity_code}${x.branch_name ? ' · ' + x.branch_name : ''} · due ${dmy(x.due_on)}`, x.advance_deduction > 0 ? `Advance recovery ${inr(x.advance_deduction)}` : null]}
          approve={canApprove ? `/salaries/${x.id}/approve` : undefined} reject={canApprove ? `/salaries/${x.id}/cancel` : undefined} rejectText="Cancel"
          blocked={!canApprove ? 'Waiting for an approver.' : undefined} />)}
        {claims.map((x) => <Card kind="claim" color={x.color} icon="route" open={`/m/field-visits/${x.id}`} title={x.user_name} amount={Number(x.claim_amount)}
          lines={[`${label(x.work_type)} · ${x.client_name ?? x.institution ?? ''}`, `${dmy(x.started_at, true)}${x.outcome ? ' · ' + x.outcome : ''}`]}
          approve={canApprove ? `/field-visits/${x.id}/approved` : undefined} reject={canApprove ? `/field-visits/${x.id}/rejected` : undefined}
          blocked={!canApprove ? 'Waiting for an approver.' : x.user_id === me && !app.access.isOwner ? 'Your own claim — someone else must approve it.' : undefined} />)}
        {certs.map((x) => <Card kind="cert" color={x.color} icon="award" open={`/m/certificates/${x.id}`} title={x.student_name}
          lines={[x.title, `${x.certificate_no} · ${x.entity_code}`]} approve={app.access.mayApprove('staff', 'academy') ? `/certificates/${x.id}/issue` : undefined} approveText="Issue" blocked={app.access.mayApprove('staff', 'academy') ? undefined : 'Waiting for an approver.'} />)}
      </div>
      {total ? null : <div class="card p-10 text-center text-slate-500"><i data-lucide="party-popper" class="mx-auto mb-2 h-8 w-8 text-teal-600"></i>Nothing waiting for approval.</div>}
    </>
  ), { scripts: raw(`<script>
(function(){
  var tabs=document.getElementById('apTabs');
  if(tabs) tabs.addEventListener('click',function(e){var b=e.target.closest('[data-tab]');if(!b)return;tabs.querySelectorAll('.chip').forEach(function(x){x.classList.toggle('on',x===b)});
    document.querySelectorAll('.ap-card').forEach(function(c){c.style.display=(b.dataset.tab==='all'||c.dataset.kind===b.dataset.tab)?'':'none'})});
  document.querySelectorAll('form.quick').forEach(function(f){f.addEventListener('submit',function(e){
    e.preventDefault();var card=f.closest('.ap-card'),msg=card.querySelector('.ap-msg'),btns=card.querySelectorAll('button');btns.forEach(function(b){b.disabled=true});
    fetch(f.action,{method:'POST',body:new FormData(f),headers:{'x-quick':'1'},credentials:'same-origin'}).then(function(r){return r.json()}).then(function(j){
      msg.textContent=j.message||'';msg.classList.remove('hidden');msg.className='ap-msg mt-2 text-sm '+(j.ok?'text-emerald-700':'text-rose-600');
      if(window.chToast){if(j.ok)chToast(j.message,'success');else chAlert(j.message,'error');}
      if(j.ok){card.querySelectorAll('.ap-actions,.ap-reject').forEach(function(x){x.remove()});card.style.opacity='.55';
        var n=document.querySelectorAll('.ap-card .ap-actions').length;document.querySelectorAll('[data-pending]').forEach(function(x){x.textContent=n;x.style.display=n?'':'none'})}
      else btns.forEach(function(b){b.disabled=false});
    }).catch(function(){btns.forEach(function(b){b.disabled=false});f.submit()});
  })});
})();
</script>`) });
});

/* ---------- Office check (step 1 of 2): someone other than the maker ticks each entry against the cash / bank proof ---------- */
async function officeCheck(app: any, ids: number[]) {
  const s = app.access.scope('t', { headOffice: true });
  const rows = await app.db.all(`SELECT t.* FROM transactions t WHERE ${s.sql} AND t.id IN (${ids.map(() => '?').join(',') || '0'}) AND t.status IN ('draft','approved') AND t.office_checked_at IS NULL`, ...s.params, ...ids);
  const mine = rows.filter((x: any) => x.created_by === app.user!.id && !app.access.isOwner);
  const ok = rows.filter((x: any) => !mine.includes(x));
  const now = app.now();
  if (ok.length) await app.db.batch(ok.map((x: any) => app.db.d1.prepare(`UPDATE transactions SET office_checked_by = ?, office_checked_at = ?, office_checked_name = ?, updated_at = ? WHERE id = ?`).bind(app.user!.id, now, app.user!.name, now, x.id)));
  for (const x of ok) await app.audit('office_check', 'transactions', x.id, null, { office_checked_name: app.user!.name }, x.entity_id);
  return { done: ok.length, mine: mine.length };
}

r.get('/daybook-check', need('finance.check'), async (c) => {
  const app = c.get('app');
  const show = c.req.query('show') === 'all' ? 'all' : 'pending';
  const from = c.req.query('from') || addDays(today(), -30), to = c.req.query('to') || today();
  const s = app.access.scope('t', { headOffice: true });
  const rows = await app.db.all(`SELECT t.*, a.name AS account_name, u.name AS creator_name, e.code AS entity_code, e.color FROM transactions t JOIN accounts a ON a.id = t.account_id
    JOIN entities e ON e.id = t.entity_id LEFT JOIN users u ON u.id = t.created_by
    WHERE ${s.sql} AND t.status IN ('draft','approved') AND t.date BETWEEN ? AND ? ${show === 'pending' ? 'AND t.office_checked_at IS NULL' : ''} ORDER BY t.date DESC, t.id DESC LIMIT 300`, ...s.params, from, to);
  const pending = rows.filter((x) => !x.office_checked_at);
  const me = app.user!.id;
  const both = rows.filter((x) => x.office_checked_at && x.status === 'approved').length;
  return page(app, 'Office check', (
    <>
      <div class="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div><h1 class="text-xl font-semibold">{t('Office check')}</h1>
          <p class="text-sm text-slate-500">{t('Step 1 of 2: tick each entry after matching it with the cash, bank SMS or bill. Step 2 is the approval. Both done = green double tick.')}</p></div>
        <form method="get" class="flex flex-wrap items-end gap-2">
          <input type="date" name="from" value={from} class="inp !w-auto" /><input type="date" name="to" value={to} class="inp !w-auto" />
          <select name="show" class="inp !w-auto"><option value="pending" selected={show === 'pending'}>{t('Not checked yet')}</option><option value="all" selected={show === 'all'}>{t('All entries')}</option></select>
          <button class="btn btn-g">{t('Show')}</button>
        </form>
      </div>
      {pending.length ? (
        <form method="post" action="/daybook-check/all" class="mb-3" data-confirm={t('Mark all {n} entries shown as office-checked?', { n: pending.length })}>
          {pending.map((x) => <input type="hidden" name="id" value={String(x.id)} />)}
          <button class="btn btn-p"><i data-lucide="check-check"></i>{t('Office-check all {n} shown', { n: pending.length })}</button>
          <span class="ml-2 text-xs text-slate-500">{t('Your own entries are skipped — someone else must check them.')}</span>
        </form>) : null}
      {show === 'all' ? <p class="mb-2 text-sm text-slate-500">{t('{n} of {m} entries checked and approved', { n: both, m: rows.length })}</p> : null}
      {!rows.length ? <div class="card p-8 text-center text-slate-500">{t('Nothing waiting for an office check.')} 🎉</div> : null}
      <div class="grid grid-cols-1 gap-2 lg:grid-cols-2">
        {rows.map((x) => (
          <div class="card flex min-w-0 items-start gap-3 p-3" style={`border-left:4px solid ${x.color}`} data-qf-item>
            <div class="min-w-0 flex-1">
              <a href={`/m/transactions/${x.id}`} class="block truncate font-medium hover:text-teal-700">{x.party_name || (ALL_CATEGORIES[x.category] ?? label(x.category))}</a>
              <div class="truncate text-xs text-slate-500">{dmy(x.date)} · {x.voucher_no} · {ALL_CATEGORIES[x.category] ?? label(x.category)} · {x.account_name}{x.reference ? ' · ref ' + x.reference : ''}</div>
              <div class="mt-1"><Ticks tx={x} /></div>
            </div>
            <div class="text-right">
              <div class={`whitespace-nowrap font-semibold ${x.direction === 'in' ? 'text-emerald-700' : 'text-rose-700'}`}>{x.direction === 'in' ? '+' : '−'}{inr(x.amount)}</div>
              {!x.office_checked_at ? (x.created_by === me && !app.access.isOwner
                ? <div class="mt-1 text-[11px] text-slate-400">{t('your entry')}</div>
                : <form method="post" action={`/transactions/${x.id}/check`} class="mt-1"><button class="btn btn-g !px-2 !py-1 text-xs"><i data-lucide="check"></i>{t('Checked')}</button></form>)
                : <div class="mt-1 text-[11px] text-slate-500">{x.office_checked_name}</div>}
            </div>
          </div>
        ))}
      </div>
    </>
  ));
});

r.post('/transactions/:id/check', need('finance.check'), async (c) => {
  const app = c.get('app');
  const res = await officeCheck(app, [Number(c.req.param('id'))]);
  if (res.mine) throw new UserError('You made this entry — someone else must do the office check.');
  return app.back(res.done ? { ok: 'Office check done.' } : { warn: 'Already checked, or not found.' });
});

r.post('/daybook-check/all', need('finance.check'), async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const ids = f.getAll('id').map(Number).filter((n) => n > 0).slice(0, 300);
  const res = await officeCheck(app, ids);
  return app.back({ ok: `${res.done} entr${res.done === 1 ? 'y' : 'ies'} office-checked.${res.mine ? ` ${res.mine} of your own skipped.` : ''}` });
});

r.post('/transactions/:id/uncheck', approver('money'), async (c) => {
  const app = c.get('app');
  const x = await app.db.find('transactions', Number(c.req.param('id')));
  if (!x || !app.access.entities.some((e: any) => e.id === x.entity_id) && !app.access.allEntities.some((e: any) => e.id === x.entity_id)) throw notFound();
  await app.patch('transactions', x.id, { office_checked_by: null, office_checked_at: null, office_checked_name: null }, x);
  return app.back({ ok: 'Office check removed.' });
});

r.post('/transactions/:id/approve', approver('money'), async (c) => {
  const app = c.get('app');
  const t = await get(c, 'transactions', c.req.param('id'));
  await Ledger.approve(app, t.id);
  return app.back({ ok: `${t.voucher_no} approved.` });
});

r.post('/transactions/approve-many', approver('money'), async (c) => {
  const app = c.get('app');
  const ids = (await form(c)).getAll('ids').map(Number);
  let done = 0;
  const skipped: string[] = [];
  for (const id of ids) {
    const t = await findScoped(app, REGISTRY.transactions, id);
    if (!t || t.status !== 'draft') continue;
    try {
      await Ledger.approve(app, t.id);
      done++;
    } catch (e) {
      if (e instanceof UserError) skipped.push(t.voucher_no); else throw e;
    }
  }
  return app.back({ ok: `${done} entr${done === 1 ? 'y' : 'ies'} approved.${skipped.length ? ' Skipped: ' + skipped.join(', ') : ''}` });
});

r.post('/transactions/:id/reject', approver('money'), async (c) => {
  const app = c.get('app');
  const t = await get(c, 'transactions', c.req.param('id'));
  const reason = str((await form(c)).get('reason')) ?? `Rejected by ${app.user!.name}`;
  const st = await Ledger.reject(app, t.id, reason);
  return app.back({ ok: `${t.voucher_no} ${st === 'void' ? 'voided' : 'rejected'}.` });
});

r.get('/finance/transfer', need('finance'), async (c) => {
  const app = c.get('app');
  const s = app.access.scope('t', { hasBranch: false });
  const accounts = await app.db.all(`SELECT t.*, e.code AS entity_code FROM accounts t JOIN entities e ON e.id = t.entity_id WHERE t.active = 1 AND ${s.sql} ORDER BY t.entity_id, t.name`, ...s.params);
  const reach = app.access.allEntities.map((e) => e.id);
  const targets = reach.length ? await app.db.all(`SELECT t.*, e.code AS entity_code FROM accounts t JOIN entities e ON e.id = t.entity_id WHERE t.active = 1 AND t.entity_id IN (SELECT value FROM json_each(?)) ORDER BY t.entity_id = ? DESC, t.entity_id, t.name`, JSON.stringify(reach), app.access.workspace?.id ?? 0) : accounts;
  const bal = new Map<number, number>();
  for (const a of accounts) bal.set(a.id, await Ledger.accountBalance(app, a.id));
  return page(app, 'Contra / inter-entity transfer', (
    <>
      <h1 class="mb-1 text-xl font-semibold">Contra &amp; inter-entity transfer</h1>
      <p class="mb-5 max-w-2xl text-sm text-slate-500">Same entity (e.g. cash deposited to bank) is a <b>contra</b>. Between Tata, DearCare Services and DearCare Academy it is an <b>inter-entity transfer</b>: each entity's books get their own entry, balances are never merged, and neither entry counts as profit or loss.</p>
      <form method="post" action="/finance/transfer" class="card grid max-w-2xl gap-4 p-5 sm:grid-cols-2">
        <div><label class="mb-1 block text-sm font-medium">From account</label><select name="from_account_id" class="inp" required>{accounts.map((a) => <option value={a.id}>{a.entity_code} · {a.name} ({inr(bal.get(a.id))})</option>)}</select></div>
        <div><label class="mb-1 block text-sm font-medium">To account</label><select name="to_account_id" class="inp" required>{targets.map((a) => <option value={a.id}>{a.entity_code} · {a.name}</option>)}</select></div>
        <div><label class="mb-1 block text-sm font-medium">Amount (₹)</label><input type="number" step="0.01" min="1" name="amount" class="inp" required /></div>
        <div><label class="mb-1 block text-sm font-medium">Date</label><input type="date" name="date" value={today()} class="inp" required /></div>
        <div><label class="mb-1 block text-sm font-medium">Reference / UTR</label><input name="reference" class="inp" /></div>
        <div><label class="mb-1 block text-sm font-medium">Purpose</label><input name="note" class="inp" placeholder="e.g. Academy rent shared by Tata" /></div>
        <div class="sm:col-span-2"><button class="btn btn-p">Record transfer</button></div>
      </form>
    </>
  ));
});

r.post('/finance/transfer', need('finance'), async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const amount = num(f.get('amount')) ?? 0;
  const date = String(f.get('date') ?? today());
  if (amount <= 0) throw new UserError('Enter an amount.');
  if (date > today()) throw new UserError('Date cannot be in the future.');
  const out = await Ledger.transfer(app, Number(f.get('from_account_id')), Number(f.get('to_account_id')), amount, date, str(f.get('note')), str(f.get('reference')));
  return app.back({ ok: 'Transfer recorded as a linked pair of drafts. Approving one approves both.' }, `/m/transactions/${out}`);
});

r.post('/accounts/:id/close-day', need('finance.approve'), async (c) => {
  const app = c.get('app');
  const acc = await get(c, 'accounts', c.req.param('id'));
  const f = await form(c);
  const date = String(f.get('date') ?? today());
  const actual = num(f.get('actual_balance'));
  if (actual === null || date > today()) throw new UserError('Enter the actual balance for a past or current date.');
  const ledger = await Ledger.accountBalance(app, acc.id, date);
  const diff = Math.round((actual - ledger) * 100) / 100;
  const key = await app.upload('closings', f.get('evidence'));
  const row = { ledger_balance: ledger, actual_balance: actual, difference: diff, notes: str(f.get('notes')), closed_by: app.user!.id, ...(key ? { evidence_key: key } : {}) };
  const ex = await app.db.first('SELECT * FROM daily_closings WHERE account_id = ? AND date = ?', acc.id, date);
  if (ex) await app.patch('daily_closings', ex.id, row, ex); else await app.insert('daily_closings', { account_id: acc.id, date, ...row });
  if (Math.abs(diff) >= 1) {
    await app.alert('closing_difference', `${acc.name}: closing differs by ${inr(diff)} on ${dmy(date)}`, { level: 'critical', entity_id: acc.entity_id, url: `/m/accounts/${acc.id}`, dedupe_key: `close-${acc.id}-${date}-${diff}` });
    return app.back({ warn: `Closing saved with a difference of ${inr(diff)}. The owner has been alerted.` });
  }
  return app.back({ ok: 'Day closed — matches the ledger.' });
});

/* ---------- Payroll ---------- */
r.get('/payroll', need('payroll'), async (c) => {
  const app = c.get('app');
  const t = today();
  const s = app.access.scope('a');
  const where = `a.status IN ('active','completed') AND (a.end_date IS NULL OR a.end_date >= ?) AND ${s.sql}`;
  const wp = [addDays(t, -60), ...s.params];
  const duties = await app.db.all(
    `SELECT a.*, st.name AS staff_name, c.name AS client_name, b.name AS branch_name FROM assignments a JOIN staff_members st ON st.id = a.staff_member_id JOIN clients c ON c.id = a.client_id LEFT JOIN branches b ON b.id = a.branch_id
     WHERE ${where}`, ...wp,
  );
  // the two latest cycles of every duty; salaries and attendance for all of them in one go (no query per duty)
  const wins: { a: any; start: string; end: string; n: number }[] = [];
  for (const a of duties) {
    const [cs, ce, n] = cycleOf(a, minDate(t, a.end_date ?? t));
    for (const [st, en, num2] of [[cs, ce, n], [addDays(cs, -a.cycle_days), addDays(cs, -1), n - 1]] as [string, string, number][]) {
      if (num2 >= 1 && st >= a.start_date) wins.push({ a, start: st, end: en, n: num2 });
    }
  }
  const from = wins.reduce((m, w) => (w.start < m ? w.start : m), t);
  const fsc = app.access.scope('t');
  const [paid, marks, fac, claims, acc] = await Promise.all([
    wins.length ? app.db.all<any>(`SELECT assignment_id, period_start FROM salaries WHERE status != 'cancelled' AND period_start >= ? AND assignment_id IN (SELECT a.id FROM assignments a WHERE ${where})`, from, ...wp) : Promise.resolve([]),
    wins.length ? app.db.all<any>(`SELECT assignment_id, date, status FROM attendances WHERE status IN ('present','half_day') AND date >= ? AND assignment_id IN (SELECT a.id FROM assignments a WHERE ${where})`, from, ...wp) : Promise.resolve([]),
    app.db.all(`SELECT t.* FROM faculties t WHERE t.status = 'active' AND ${fsc.sql}`, ...fsc.params),
    app.db.all(
      `SELECT t.*, u.name AS user_name FROM field_visits t JOIN users u ON u.id = t.user_id WHERE t.status = 'approved' AND ${fsc.sql}
       AND NOT EXISTS (SELECT 1 FROM transactions x WHERE x.link_type = 'field_visit' AND x.link_id = t.id AND x.status NOT IN ('rejected','void'))`, ...fsc.params,
    ),
    Opt.accounts(app),
  ]);
  const paidSet = new Set(paid.map((x) => `${x.assignment_id}|${x.period_start}`));
  const byDuty = new Map<number, any[]>();
  for (const m of marks) byDuty.set(m.assignment_id, [...(byDuty.get(m.assignment_id) ?? []), m]);
  const due = wins.filter((w) => !paidSet.has(`${w.a.id}|${w.start}`)).map((w) => ({
    ...w, left: diffDays(t, w.end),
    worked: (byDuty.get(w.a.id) ?? []).reduce((n, m) => n + (m.date >= w.start && m.date <= w.end ? (m.status === 'present' ? 1 : 0.5) : 0), 0),
  }));
  due.sort((x, y) => (x.end < y.end ? -1 : 1));
  const byUser = new Map<number, any[]>();
  for (const v of claims) byUser.set(v.user_id, [...(byUser.get(v.user_id) ?? []), v]);
  const lastMonth = addDays(t.slice(0, 8) + '01', -1).slice(0, 7);
  return page(app, 'Payroll', (
    <>
      <h1 class="mb-5 text-xl font-semibold">Payroll</h1>
      <form method="post" action="/payroll/staff" class="card overflow-x-auto">
        <div class="flex flex-wrap items-center gap-3 p-4">
          <div><h2 class="font-semibold">Nurse / staff salaries by duty cycle</h2><p class="text-xs text-slate-500">Salary = days present (half day = ½) × staff rate, due the day after the cycle ends. Advances are deducted automatically and can be edited before approval.</p></div>
          <label class="ml-auto flex items-center gap-2 text-sm"><input type="checkbox" name="with_invoice" value="1" checked /> Also create client invoices</label>
          <button class="btn btn-p">Prepare selected</button>
        </div>
        <table class="tbl w-full">
          <thead><tr><th><input type="checkbox" onchange="document.querySelectorAll('.cyc').forEach(x=>x.checked=this.checked)" /></th><th>Staff</th><th>Client</th><th>Cycle</th><th>Ends</th><th>Days worked</th><th>Est. salary</th></tr></thead>
          <tbody>
            {due.length ? due.map((d) => (
              <tr class={d.left < 0 ? 'bg-rose-50/50' : ''}>
                <td><input type="checkbox" class="cyc" name="cycles" value={`${d.a.id}|${d.start}`} checked={d.left <= 0} /></td>
                <td>{d.a.staff_name}<div class="text-xs text-slate-500">{d.a.branch_name}</div></td>
                <td><a class="text-teal-700" href={`/m/duties/${d.a.id}`}>{d.a.client_name}</a></td>
                <td>#{d.n} · {dmy(d.start)} – {dmy(d.end)}</td>
                <td>{d.left < 0 ? <span class="font-medium text-rose-600">ended {-d.left} d ago</span> : d.left === 0 ? <b>today</b> : `in ${d.left} d`}</td>
                <td>{d.worked}</td><td>{inr(d.worked * d.a.staff_rate)}</td>
              </tr>
            )) : <Empty cols={7} text="No unpaid cycles." />}
          </tbody>
        </table>
      </form>
      <div class="mt-6 grid gap-4 xl:grid-cols-2">
        <form method="post" action="/payroll/faculty" class="card p-4">
          <h2 class="font-semibold">DearCare Academy — faculty payroll</h2>
          <p class="mb-3 text-xs text-slate-500">Monthly faculty get their fixed rate; per-session / per-hour faculty are paid from that month's teaching log.</p>
          <div class="flex flex-wrap items-end gap-2"><div><label class="text-xs text-slate-500">Month</label><input type="month" name="month" value={lastMonth} class="inp" /></div><button class="btn btn-p">Prepare faculty salaries</button></div>
          <table class="tbl mt-3 w-full"><tbody>{fac.map((f) => <tr><td>{f.name}</td><td>{label(f.pay_type)}</td><td>{inr(f.rate)}</td></tr>)}</tbody></table>
        </form>
        <div class="card p-4">
          <h2 class="font-semibold">Field coordinator allowances</h2>
          <p class="mb-3 text-xs text-slate-500">Approved visit claims (₹{FIELD_ALLOWANCE.perVisit}/visit) plus the daily allowance (₹{FIELD_ALLOWANCE.perDay}/day). Each visit can be paid once.</p>
          {byUser.size ? [...byUser].map(([uid, list]) => (
            <form method="post" action="/payroll/claims" class="flex flex-wrap items-end gap-2 border-t py-3">
              <input type="hidden" name="user_id" value={uid} />
              <div class="min-w-[140px] flex-1 text-sm"><b>{list[0].user_name}</b><div class="text-xs text-slate-500">{list.length} visit(s) · {inr(list.reduce((s2, v) => s2 + v.claim_amount, 0))}</div></div>
              <div><label class="text-xs text-slate-500">Days</label><input type="number" name="days" min="0" max="31" value={new Set(list.map((v) => v.started_at.slice(0, 10))).size} class="inp !w-20" /></div>
              <select name="account_id" class="inp !w-auto">{Object.entries(acc).map(([k, v]) => <option value={k}>{v}</option>)}</select>
              <button class="btn btn-g">Create payment</button>
            </form>
          )) : <p class="text-sm text-slate-500">No approved, unpaid claims.</p>}
        </div>
      </div>
    </>
  ));
});
const cycleOf = Payroll.cycleFor;

r.post('/payroll/staff', need('payroll'), async (c) => {
  const app = c.get('app');
  const f = await form(c);
  let n = 0;
  for (const v of f.getAll('cycles').map(String)) {
    const [id, start] = v.split('|');
    const d = await findScoped(app, REGISTRY.duties, id);
    if (!d) continue;
    await Payroll.staffCycle(app, d.id, start);
    if (f.get('with_invoice') && !Svc.serviceBasis(d)) await Payroll.clientCycle(app, d.id, start); // service-day duties: billed by their own cycle
    n++;
  }
  return app.back({ ok: `${n} salary record(s) prepared as drafts.` }, '/m/salaries?status=draft');
});

r.post('/payroll/faculty', need('payroll'), async (c) => {
  const app = c.get('app');
  const m = String((await form(c)).get('month') ?? today().slice(0, 7));
  const s = app.access.scope('t');
  let n = 0;
  for (const f of await app.db.all(`SELECT t.id FROM faculties t WHERE t.status = 'active' AND ${s.sql}`, ...s.params)) if (await Payroll.facultyMonth(app, f.id, m + '-01')) n++;
  return app.back({ ok: `${n} faculty salar${n === 1 ? 'y' : 'ies'} prepared for ${m}.` }, '/m/salaries?payee_type=faculty');
});

r.post('/payroll/claims', need('payroll'), async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const uid = Number(f.get('user_id'));
  const acc = await findScoped(app, REGISTRY.accounts, String(f.get('account_id')));
  if (!acc) throw new UserError('Choose an account.');
  const u = await app.db.find('users', uid);
  const s = app.access.scope('t');
  const visits = await app.db.all(
    `SELECT t.* FROM field_visits t WHERE t.user_id = ? AND t.status = 'approved' AND ${s.sql} AND NOT EXISTS (SELECT 1 FROM transactions x WHERE x.link_type = 'field_visit' AND x.link_id = t.id AND x.status NOT IN ('rejected','void'))`, uid, ...s.params,
  );
  const days = Math.max(0, Math.min(31, num(f.get('days')) ?? 0));
  const daily = days * FIELD_ALLOWANCE.perDay;
  let first = true;
  for (const v of visits) {
    await Ledger.record(app, { entity_id: acc.entity_id, branch_id: v.branch_id, account_id: acc.id, date: today(), direction: 'out', category: 'field_allowance',
      amount: v.claim_amount + (first ? daily : 0), party_name: u.name, party_type: 'staff', link_type: 'field_visit', link_id: v.id,
      description: `${label(v.work_type)} ${dmy(v.started_at)}${first && daily ? ` + ${days} day(s) allowance` : ''}`, allow_duplicate: true });
    first = false;
  }
  if (first && daily > 0) await Ledger.record(app, { entity_id: acc.entity_id, account_id: acc.id, date: today(), direction: 'out', category: 'field_allowance', amount: daily, party_name: u.name, party_type: 'staff', description: `${days} day(s) field allowance`, allow_duplicate: true });
  return app.back({ ok: 'Field allowance entries created as drafts for approval.' });
});

r.post('/salaries/:id/approve', approver('money'), async (c) => {
  const app = c.get('app');
  const s = await get(c, 'salaries', c.req.param('id'));
  if (s.status !== 'draft') throw new UserError('Only draft salaries can be approved.');
  await app.patch('salaries', s.id, { status: 'approved', approved_by: app.user!.id }, s);
  return app.back({ ok: 'Salary approved. Record the payment below.' });
});

r.post('/salaries/:id/cancel', approver('money'), async (c) => {
  const app = c.get('app');
  const s = await get(c, 'salaries', c.req.param('id'));
  if (s.status !== 'draft') throw new UserError('Only draft salaries can be cancelled.');
  await app.patch('salaries', s.id, { status: 'cancelled' }, s);
  await app.db.run('UPDATE faculty_sessions SET salary_id = NULL WHERE salary_id = ?', s.id);
  return app.back({ ok: 'Salary cancelled.' });
});

r.post('/salaries/:id/pay', need('finance.approve'), async (c) => {
  const app = c.get('app');
  const s = await get(c, 'salaries', c.req.param('id'));
  if (s.status !== 'approved') throw new UserError('Approve the salary first.');
  const f = await form(c);
  const date = String(f.get('date') ?? today());
  if (date > today()) throw new UserError('Date cannot be in the future.');
  const parts = Ledger.parseParts(f, Number(s.net));
  const ids = await Ledger.recordSplit(app, {
    entity_id: s.entity_id, branch_id: s.branch_id, date, direction: 'out',
    category: s.payee_type === 'faculty' ? 'faculty_salary' : 'staff_salary',
    party_name: s.payee_name, party_type: s.payee_type, party_id: s.payee_id, link_type: 'salary', link_id: s.id, description: `Salary ${dmy(s.period_start)} – ${dmy(s.period_end)}`,
  }, parts);
  const v = (await app.db.all<any>(`SELECT voucher_no FROM transactions WHERE id IN (${ids.join(',')})`)).map((x) => x.voucher_no).join(' + ');
  return app.back({ ok: `Payment ${v} recorded as draft${ids.length > 1 ? ` (split in ${ids.length})` : ''}. The salary is marked paid when it is approved.` });
});

r.get('/salaries/:id/slip', need('payroll'), async (c) => {
  const app = c.get('app');
  const s = await get(c, 'salaries', c.req.param('id'));
  return c.html(await slipDoc(app, s));
});

/** Printable payslip — used by payroll and by the staff member's own "My pay" page */
export async function slipDoc(app: any, s: any) {
  const e = await app.db.find('entities', s.entity_id);
  const duty = s.assignment_id ? await app.db.first('SELECT a.duty_code, c.name AS client_name FROM assignments a JOIN clients c ON c.id = a.client_id WHERE a.id = ?', s.assignment_id) : null;
  const B = brandOf(e);
  const st = s.payee_type === 'staff' ? await app.db.find('staff_members', s.payee_id) : null;
  return (
    <PrintLayout color={B.accent} title="Payslip">
      <div class="mb-6 flex items-start justify-between border-b-4 pb-4" style={`border-color:${B.accent}`}>
        <div><div class="text-2xl font-bold" style={`color:${B.navy}`}>{e.name}</div><div class="text-xs text-slate-600">{e.address}</div></div>
        <div class="text-right"><div class="text-xl font-semibold uppercase">Payslip</div><div class="text-sm">{dmy(s.period_start)} – {dmy(s.period_end)}</div></div>
      </div>
      <table class="w-full">
        <tr><th class="w-56">Name</th><td style={`background:#fff4c2;border-left:5px solid ${B.accent}`}><b class="text-xl">{s.payee_name}</b> ({label(s.payee_type)}){st ? <div class="text-sm font-semibold">{[st.staff_code, st.legacy_id ? `Old #${st.legacy_id}` : null].filter(Boolean).join(' · ')}</div> : null}</td></tr>
        {duty ? <tr><th>Duty</th><td>{duty.duty_code} · {duty.client_name}</td></tr> : null}
        <tr><th>Worked</th><td>{Number(s.units)} {s.unit_label} × {inr(s.rate)}</td></tr>
        <tr><th>Gross</th><td>{inr(s.gross)}</td></tr>
        <tr><th>Allowances / incentive</th><td>{inr(s.allowances)}</td></tr>
        <tr><th>Advance recovery</th><td>− {inr(s.advance_deduction)}</td></tr>
        <tr><th>Other deductions</th><td>− {inr(s.other_deduction)}</td></tr>
        <tr><th class="text-lg">Net pay</th><td class="text-lg font-bold">{inr(s.net)}</td></tr>
        <tr><th>Status</th><td>{label(s.status)}</td></tr>
      </table>
      {s.breakdown ? <p class="mt-4 whitespace-pre-line text-sm text-slate-600">{s.breakdown}</p> : null}
    </PrintLayout>
  );
}

export default r;
