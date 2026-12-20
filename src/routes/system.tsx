// Alerts, audit log, private file downloads, V1 data import, demo data.
import { t } from '../i18n';
import { raw } from 'hono/html';
import { router, auth, role, form, forbid, notFound } from './_shared';
import { page } from '../lib/render';
import { UserError } from '../lib/app';
import { verifyFileUrl } from '../lib/files';
import { ago, dmy, label, today, truncate, uuid } from '../lib/util';
import { Badge, Empty } from '../views/ui';
import { detect, importRows, parseRows, templateRows } from '../services/importer';
import { dutySheetRows, importDutySheet } from '../services/dutysheet';
import { importMigrationBook, migrationBookRows } from '../services/migrationbook';
import { importTataMaster, tataMasterRows } from '../services/tatamaster';
import { daybookMdRows, importDaybookMd } from '../services/daybookmd';
import { bumpLedger } from '../lib/cache';
import { isXlsx, readXlsx } from '../lib/xlsx';
import { detectHistory, flattenHistory, importHistory, jsonFromTarGz, HISTORY_LABEL, type HistoryKind } from '../services/import_v1';
import { seedDemo } from '../services/demo';

const r = router();

r.get('/alerts', auth, async (c) => {
  const app = c.get('app');
  const all = c.req.query('all') === '1';
  const s = app.alertScope();
  const rows = await app.db.all(`SELECT * FROM alerts a WHERE ${all ? '1=1' : 'a.read_at IS NULL'} AND a.created_at >= datetime('now', '-${all ? 180 : 60} days') AND ${s.sql} ORDER BY a.created_at DESC LIMIT 200`, ...s.params);
  const dot: Record<string, string> = { critical: 'bg-rose-500', warning: 'bg-amber-500' };
  return page(app, 'Alerts', (
    <>
      <div class="mb-5 flex items-center gap-3"><h1 class="text-xl font-semibold">Alerts</h1>
        <a href={all ? '/alerts' : '/alerts?all=1'} class="text-sm text-teal-700">{all ? 'Unread only' : 'Show all'}</a>
        <form method="post" action="/alerts/read-all" class="ml-auto"><button class="btn btn-g">Mark all read</button></form></div>
      <div class="card divide-y">
        {rows.length ? rows.map((a) => (
          <a href={`/alerts/${a.id}/open`} class={`flex gap-3 p-4 hover:bg-slate-50 ${a.read_at ? 'opacity-60' : ''}`}>
            <span class={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${dot[a.level] ?? 'bg-sky-500'}`}></span>
            <div><div class="font-medium">{a.title}</div>{a.body ? <div class="text-sm text-slate-600">{a.body}</div> : null}<div class="text-xs text-slate-400">{ago(a.created_at)} · {label(a.type)}</div></div>
          </a>
        )) : <p class="p-6 text-center text-slate-500">No alerts.</p>}
      </div>
    </>
  ));
});

r.get('/alerts/:id/open', auth, async (c) => {
  const app = c.get('app');
  const s = app.alertScope();
  const a = await app.db.first(`SELECT * FROM alerts a WHERE a.id = ? AND ${s.sql}`, Number(c.req.param('id')), ...s.params);
  if (!a) throw notFound();
  await app.db.run('UPDATE alerts SET read_at = ? WHERE id = ?', app.now(), a.id);
  return c.redirect(a.url && a.url.startsWith('/') ? a.url : '/alerts');
});

r.post('/alerts/read-all', auth, async (c) => {
  const app = c.get('app');
  const s = app.alertScope();
  await app.db.run(`UPDATE alerts SET read_at = ? WHERE read_at IS NULL AND id IN (SELECT a.id FROM alerts a WHERE ${s.sql})`, app.now(), ...s.params);
  return app.back({ ok: 'All alerts marked as read.' });
});

r.get('/audit', role('owner'), async (c) => {
  const app = c.get('app');
  const q = c.req.query();
  const where: string[] = ['1=1'];
  const params: any[] = [];
  if (q.subject_type) { where.push('l.subject_type = ?'); params.push(q.subject_type); }
  if (q.subject_id) { where.push('l.subject_id = ?'); params.push(Number(q.subject_id)); }
  if (q.action) { where.push('l.action = ?'); params.push(q.action); }
  const rows = await app.db.all(`SELECT l.*, u.name AS user_name FROM audit_logs l LEFT JOIN users u ON u.id = l.user_id WHERE ${where.join(' AND ')} ORDER BY l.id DESC LIMIT 200`, ...params);
  const types = (await app.db.all('SELECT DISTINCT subject_type FROM audit_logs ORDER BY subject_type')).map((x) => x.subject_type);
  const show = (v: any) => truncate(typeof v === 'string' ? v : JSON.stringify(v), 60);
  return page(app, 'Audit log', (
    <>
      <h1 class="mb-4 text-xl font-semibold">Audit log</h1>
      <form class="card mb-4 flex flex-wrap items-end gap-3 p-3">
        <div><label class="text-xs text-slate-500">Record type</label><select name="subject_type" class="inp"><option value="">All</option>{types.map((t) => <option selected={q.subject_type === t}>{t}</option>)}</select></div>
        <div><label class="text-xs text-slate-500">Record ID</label><input name="subject_id" value={q.subject_id ?? ''} class="inp !w-28" /></div>
        <div><label class="text-xs text-slate-500">Action</label><select name="action" class="inp"><option value="">All</option>{['created', 'updated', 'deleted', 'bulk_present'].map((a) => <option selected={q.action === a}>{a}</option>)}</select></div>
        <button class="btn btn-g">Filter</button>
      </form>
      <div class="card overflow-x-auto">
        <table class="tbl w-full"><thead><tr><th>When</th><th>Who</th><th>Action</th><th>Record</th><th>Changes</th><th>IP</th></tr></thead><tbody>
          {rows.length ? rows.map((l) => {
            const before = l.before_json ? JSON.parse(l.before_json) : {};
            const after = l.after_json ? JSON.parse(l.after_json) : null;
            return (
              <tr><td class="whitespace-nowrap">{dmy(l.created_at, true)}</td><td>{l.user_name ?? 'system'}</td>
                <td><Badge v={l.action} tone={({ created: 'green', updated: 'blue', deleted: 'red' } as any)[l.action] ?? 'slate'} /></td>
                <td>{l.subject_type} #{l.subject_id}</td>
                <td class="max-w-xl text-xs">{l.action === 'updated' && after ? Object.entries(after).map(([k, v]) => <div><b>{k}</b>: <span class="text-rose-600 line-through">{show(before[k])}</span> → <span class="text-emerald-700">{show(v)}</span></div>)
                  : <span class="text-slate-500">{truncate(l.after_json ?? l.before_json, 160)}</span>}</td>
                <td class="text-xs">{l.ip}</td></tr>
            );
          }) : <Empty cols={6} />}
        </tbody></table>
      </div>
    </>
  ));
});

/* Private uploads — only through signed links created by app.fileUrl() */
r.get('/files', async (c) => {
  const app = c.get('app');
  const key = await verifyFileUrl(app.secret, c.req.query('k') ?? '', c.req.query('e') ?? '', c.req.query('s') ?? '');
  if (!key) throw forbid('This link has expired. Go back and open the file again.');
  const obj = await app.env.FILES.get(key);
  if (!obj) throw notFound();
  return new Response(obj.body, { headers: { 'Content-Type': obj.httpMetadata?.contentType ?? 'application/octet-stream', 'Cache-Control': 'private, max-age=600', 'X-Content-Type-Options': 'nosniff' } });
});

/* ---------- V1 data import (owner): upload once to R2, then process in chunks ---------- */
const IMPORT_PAGE = 1000; // rows per stored piece
r.get('/import', role('owner'), async (c) => {
  const app = c.get('app');
  const job = c.req.query('job');
  return page(app, 'Data import', (
    <>
      <h1 class="mb-1 text-xl font-semibold">Import data</h1>
      <div class="mb-4 flex max-w-3xl flex-wrap items-center gap-3 rounded-xl border border-teal-200 bg-teal-50 p-4 text-sm text-teal-900">
        <i data-lucide="file-spreadsheet" class="h-8 w-8 text-teal-600"></i>
        <div class="min-w-0 flex-1"><b>{t('Active staff and clients from Excel')}</b><br />{t('Fill the template (one sheet for staff, one for clients) and upload it below. Name, mobile number and proof of identity are required; rows without them are listed and not imported.')}</div>
        <a href="/templates/psglobalhub-import-template.xlsx" download class="btn btn-p"><i data-lucide="download"></i>{t('Download Excel template')}</a>
      </div>
      <h2 class="mb-1 font-semibold">{t('Old V1 system files')}</h2>
      <p class="mb-3 max-w-3xl text-sm text-slate-500">Bring in the data from the old systems. Always run <b>Preview</b> first — nothing is saved in preview. Every record remembers its old ID, so importing the same file twice never duplicates.</p>
      <ol class="mb-5 max-w-3xl list-decimal space-y-1 rounded-xl bg-slate-50 p-4 pl-8 text-sm text-slate-600 ring-1 ring-slate-200">
        <li><b>Staff</b> — <code>nurse-review-*.json</code> (V1) into the Tata branch</li>
        <li><b>Clients</b> — <code>client-master-*.json</code> (V1) into the Tata branch</li>
        <li><b>Duties</b> — <code>duty-review-*.json</code> (V1). Needs staff first; clients missing by name are created.</li>
        <li><b>Receipts + salary history</b> — <code>payment-history-*.json</code> (V1). Receipts become approved day-book entries; salaries are kept as read-only <i>history</i> (not due, not in payroll).</li>
        <li><b>DearCare Daybook</b> — the backup <code>DearCare_Daybook_*.tar.gz</code> as it is (or its Services.json / Academy.json). Goes to DearCare Services / Academy automatically.</li>
      </ol>
      <p class="mb-5 max-w-3xl text-xs text-amber-700">After importing old receipts, set each bank/cash account's <b>opening balance and opening date</b> (Finance → Cash &amp; bank) to the real balance on your start date — older entries then stay in reports but don't change today's balance.</p>
      {job ? (
        <div class="card mb-5 max-w-2xl p-4" x-data={`importer(${JSON.stringify(job)}, ${JSON.stringify(c.req.query('mode') ?? 'preview')})`} x-init="run()">
          <b x-text="done ? (mode === 'preview' ? 'Preview finished (nothing saved)' : 'Import finished') : stopped ? 'Paused at ' + offset + ' / ' + total : 'Working… ' + offset + ' / ' + total + (tries ? ' (retrying…)' : '')"></b>
          <div class="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div class="h-full rounded-full bg-teal-600 transition-all" {...{ ':style': "'width:' + pct() + '%'" }}></div></div>
          <button type="button" class="btn btn-p mt-3" x-show="stopped" x-cloak {...{ '@click': 'resume()' }}>Resume</button>
          <p class="mt-2 text-xs text-slate-500" x-show="!done" x-cloak>Keep this tab open until it reaches 100%. A failed batch is retried automatically; rows already imported are skipped, never duplicated.</p>
          <div class="mt-2 text-sm"><span class="text-emerald-700" x-text="created + ' new'"></span> · <span x-text="updated + ' updated'"></span> · <span x-text="skipped + ' skipped'"></span></div>
          <div class="mt-1 text-sm text-slate-600" x-show="info" x-cloak x-text="info"></div>
          <ul class="mt-2 list-disc pl-5 text-xs text-rose-700"><template x-for="e in errors.slice(0,80)"><li x-text="e" {...{ ':class': "e.startsWith('⚠') ? 'text-amber-700' : ''" }}></li></template></ul>
        </div>
      ) : null}
      <form method="post" enctype="multipart/form-data" action="/import" class="card grid max-w-2xl gap-4 p-5 sm:grid-cols-2">
        <div class="sm:col-span-2"><label class="mb-1 block text-sm font-medium">File (Excel template, duty sheet or Tata migration register .xlsx, Daybook report .md, .json, .csv or Daybook .tar.gz)</label><input type="file" name="file" required class="inp" accept=".xlsx,.md,.json,.csv,.gz,.tgz,application/json,text/csv,application/gzip,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" /></div>
        <div><label class="mb-1 block text-sm font-medium">Type</label><select name="type" class="inp"><option value="">Detect automatically</option><option value="staff">Staff / nurses</option><option value="clients">Clients</option></select></div>
        <div><label class="mb-1 block text-sm font-medium">Into branch</label><select name="branch_id" id="importBranch" class="inp" required>{app.access.openBranches.map((b) => <option value={b.id}>{b.entity_code} · {b.name}</option>)}</select></div>
        <div class="flex gap-2 sm:col-span-2"><button name="mode" value="preview" class="btn btn-g">Preview</button><button name="mode" value="import" class="btn btn-p" data-confirm={t('Import now?')}>Import</button></div>
      </form>
    </>
  ), {
    scripts: raw(`<script>
function importer(job, mode){return{job,mode,info:'',offset:0,total:0,created:0,updated:0,skipped:0,errors:[],done:false,stopped:false,size:100,tries:0,
pct(){return this.total?Math.min(100,Math.round(this.offset*100/this.total)):0},
async run(){this.stopped=false;while(!this.done&&!this.stopped){let r=null,d=null;
try{r=await fetch('/import/chunk',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({job:this.job,offset:this.offset,mode:this.mode,size:this.size})});d=await r.json().catch(()=>null)}catch(e){}
if(r&&r.status===410){this.errors.push((d&&d.message)||'Import expired.');this.done=true;break}
if(!r||!r.ok||!d){this.tries++;this.size=Math.max(20,Math.floor(this.size/2));
if(this.tries>8){this.stopped=true;this.errors.push('Stopped at row '+this.offset+' after several server errors. Press Resume to continue from here.');break}
await new Promise(ok=>setTimeout(ok,1500*this.tries));continue}
this.tries=0;if(this.size<100)this.size=Math.min(100,this.size+20);
this.total=d.total;this.offset=d.next;this.created+=d.created;this.updated+=d.updated;this.skipped+=d.skipped;this.errors.push(...d.errors);if(d.entries!=null)this.info=d.entries+' Daybook entries ('+d.receipts+' receipts, '+d.payments+' payments'+(d.drafts?', '+d.drafts+' held as drafts for approval':'')+') · '+d.advances+' salary advances ('+d.linkedAdvances+' matched to duty-sheet advances'+(d.staffAdded?', '+d.staffAdded+' staff records added':'')+')'+(d.accountsAdded&&d.accountsAdded.length?' · new accounts: '+d.accountsAdded.join(', '):'');if(d.duties!=null)this.info=d.clients+' clients · '+d.staff+' staff · '+d.duties+' duties · '+d.advances+' staff advances';if(d.next>=d.total)this.done=true}},
resume(){this.tries=0;this.errors=this.errors.filter(e=>!e.startsWith('Stopped at row'));this.run()}}}
document.addEventListener('DOMContentLoaded',function(){var b=document.getElementById('importBranch');if(!b)return;try{var v=localStorage.getItem('ch_import_branch');if(v&&b.querySelector('option[value="'+v+'"]'))b.value=v;b.addEventListener('change',function(){localStorage.setItem('ch_import_branch',b.value)})}catch(e){}});
</script>`),
  });
});

r.post('/import', role('owner'), async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const file = f.get('file');
  if (!((file as any) instanceof File) || !(file as any).size) throw new UserError('Choose a file.');
  const upload = file as unknown as File;
  if (upload.size > 20 * 1024 * 1024) throw new UserError('File is larger than 20 MB.');
  const branch = app.access.branchById(Number(f.get('branch_id')));
  if (!branch) throw new UserError('Choose a branch.');
  let payload: any;
  const name = upload.name.toLowerCase();
  if (name.endsWith('.gz') || name.endsWith('.tgz')) {
    const files = await jsonFromTarGz(await upload.arrayBuffer());
    const rows = files.filter((j) => detectHistory(j) === 'daybook').flatMap((j) => flattenHistory('daybook', j));
    if (!rows.length) throw new UserError('No DearCare Daybook data found inside this archive.');
    payload = { type: 'history', kind: 'daybook', rows };
  } else if (name.endsWith('.xlsx') || isXlsx(new Uint8Array(await upload.slice(0, 4).arrayBuffer()))) {
    // the PSGlobalHub Excel template: sheets "Staff" and "Clients"
    let book;
    try { book = readXlsx(new Uint8Array(await upload.arrayBuffer())); } catch { throw new UserError('Could not read this Excel file. Save it as .xlsx and try again.'); }
    const tata = tataMasterRows(book);
    const mig = tata ? null : migrationBookRows(book);
    const duty = tata || mig ? null : dutySheetRows(book);
    if (tata) {
      // Tata staff & customer master workbook: staff, customers, V1 customers, December office duties (conservative)
      payload = { type: 'tatamaster', rows: tata };
    } else if (mig) {
      // Tata migration register (owner review workbook): office duties + Daybook transactions, conservative
      if (mig.length <= 1) throw new UserError('The migration workbook has no rows in "Office duties" or "Transactions".');
      payload = { type: 'migration', rows: mig };
    } else if (duty) {
      // Tata duty intake sheet: one row per running duty (client + staff on the same line)
      if (!duty.rows.length) throw new UserError('The "Duty Entry" sheet has no filled rows.');
      payload = { type: 'dutysheet', rows: duty.rows, viewDate: duty.viewDate };
    } else {
      const rows = templateRows(book);
      if (!rows.length) throw new UserError('No rows found. Use the PSGlobalHub import template and fill the "Staff" and/or "Clients" sheets.');
      payload = { type: 'template', rows };
    }
  } else if (/\.(md|markdown|txt)$/.test(name)) {
    // owner-review report with a "Full saved Daybook register" table
    const rows = daybookMdRows(await upload.text());
    if (!rows) throw new UserError('This text file has no "Full saved Daybook register" table.');
    if (!rows.length) throw new UserError('The Daybook register table is empty.');
    payload = { type: 'daybookmd', rows };
  } else {
    const text = await upload.text();
    let json: any = null;
    try { json = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { /* CSV */ }
    const kind: HistoryKind | null = json ? detectHistory(json) : null;
    if (kind) payload = { type: 'history', kind, rows: flattenHistory(kind, json) };
    else {
      const rows = parseRows(text);
      const type = (String(f.get('type') ?? '') || detect(rows)) as 'staff' | 'clients' | null;
      if (!type || !rows.length) throw new UserError('Could not recognise the file. Use a V1 export (staff, clients, duties, payment history) or a DearCare Daybook backup.');
      payload = { type, rows };
    }
  }
  // stored once, split into pages, so each chunk request reads only a small piece (big files never time out)
  const job = uuid();
  const rows: any[] = payload.rows;
  const pages = Math.ceil(rows.length / IMPORT_PAGE);
  const json = { httpMetadata: { contentType: 'application/json' } };
  for (let i = 0; i < pages; i++) await app.env.FILES.put(`imports/${job}/p${i}.json`, JSON.stringify(rows.slice(i * IMPORT_PAGE, (i + 1) * IMPORT_PAGE)), json);
  await app.env.FILES.put(`imports/${job}/meta.json`, JSON.stringify({ type: payload.type, kind: payload.kind ?? null, viewDate: payload.viewDate ?? null, branch_id: branch.id, entity_id: branch.entity_id, total: rows.length }), json);
  return c.redirect(`/import?job=${job}&mode=${f.get('mode') === 'import' ? 'import' : 'preview'}`);
});

r.post('/import/chunk', role('owner'), async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const job = String(f.get('job') ?? '').replace(/[^a-f0-9-]/g, '');
  const metaObj = await app.env.FILES.get(`imports/${job}/meta.json`);
  if (!metaObj) return c.json({ gone: true, message: t('This import has finished or expired. Upload the file again.') }, 410);
  const meta = await metaObj.json<{ type: 'staff' | 'clients' | 'history' | 'template' | 'dutysheet' | 'daybookmd' | 'migration' | 'tatamaster'; kind: HistoryKind | null; viewDate?: string | null; branch_id: number; entity_id: number; total: number }>();
  const offset = Math.max(0, Math.min(meta.total, Number(f.get('offset') ?? 0)));
  const want = Math.max(10, Math.min(200, Number(f.get('size') ?? 0) || (meta.type === 'history' ? 100 : 200)));
  const pageNo = Math.floor(offset / IMPORT_PAGE);
  const page = (await (await app.env.FILES.get(`imports/${job}/p${pageNo}.json`))?.json<any[]>()) ?? [];
  const from = offset - pageNo * IMPORT_PAGE;
  // a duty sheet is read whole: rows of the same client or staff member are merged across the sheet
  const whole = meta.type === 'dutysheet' || meta.type === 'daybookmd' || meta.type === 'migration';
  let slice = whole ? page : page.slice(from, from + want); // never crosses a page
  if (meta.type === 'tatamaster') {
    // profiles in chunks; the duty rows at the end go together (rows of one client are merged across the sheet)
    const isDuty = (x: any) => x?.__part === 'duty' || x?.__part === 'tx';
    if (isDuty(page[from])) { let e = from; while (e < page.length && isDuty(page[e])) e++; slice = page.slice(from, e); }
    else { const cut = slice.findIndex(isDuty); if (cut > 0) slice = slice.slice(0, cut); }
  }
  const dry = f.get('mode') !== 'import';
  const where = { id: meta.branch_id, entity_id: meta.entity_id };
  let stats;
  if (meta.type === 'dutysheet') {
    stats = await importDutySheet(app, slice, meta.viewDate ?? today(), where, dry);
  } else if (meta.type === 'daybookmd') {
    stats = await importDaybookMd(app, slice, where, dry);
  } else if (meta.type === 'migration') {
    stats = await importMigrationBook(app, slice, where, dry);
  } else if (meta.type === 'tatamaster') {
    stats = await importTataMaster(app, slice, where, dry);
  } else if (meta.type === 'template') {
    // staff and client rows from the Excel template, each with its own Excel row number
    const a = await importRows(app, 'staff', slice.filter((x) => x.__type === 'staff'), where, dry);
    const b = await importRows(app, 'clients', slice.filter((x) => x.__type === 'clients'), where, dry);
    stats = { created: a.created + b.created, updated: a.updated + b.updated, skipped: a.skipped + b.skipped, errors: [...a.errors, ...b.errors] };
  } else stats = meta.type === 'history' ? await importHistory(app, slice, where, dry, offset) : await importRows(app, meta.type, slice, where, dry);
  if (!dry) await bumpLedger(app); // imported money entries change balances
  if (!whole) stats.errors = stats.errors.map((e) => e.replace(/Row (\d+)/, (_m, n) => `Row ${Number(n) + offset}`));
  const next = whole ? meta.total : offset + Math.max(1, slice.length);
  if (next >= meta.total && !dry) await removeJob(app, job);
  return c.json({ ...stats, next, total: meta.total, label: meta.type === 'history' ? HISTORY_LABEL[meta.kind!] : meta.type === 'template' ? 'Excel template (staff & clients)' : meta.type === 'dutysheet' ? 'Duty sheet (clients, staff & duties)' : meta.type === 'daybookmd' ? 'Daybook register (report)' : meta.type === 'migration' ? 'Migration register (office duties + Daybook)' : meta.type === 'tatamaster' ? 'Tata staff & customer master' : meta.type });
});

/** Delete an import's stored pieces (also run nightly for imports left unfinished) */
export async function removeJob(app: any, job: string) {
  const list = await app.env.FILES.list({ prefix: `imports/${job}/` });
  for (const o of list.objects) await app.env.FILES.delete(o.key);
}

/* ---------- Demo data (test copies only: ALLOW_DEMO = "true") ---------- */
r.post('/demo', role('owner'), async (c) => {
  const app = c.get('app');
  if (app.env.ALLOW_DEMO !== 'true') throw forbid('Demo data is disabled. Set ALLOW_DEMO = "true" only on a test copy.');
  const msg = await seedDemo(app);
  return app.back({ ok: msg }, '/');
});

export default r;
