// Alerts, audit log, private file downloads, V1 data import, demo data.
import { raw } from 'hono/html';
import { router, auth, role, form, forbid, notFound } from './_shared';
import { page } from '../lib/render';
import { UserError } from '../lib/app';
import { verifyFileUrl } from '../lib/files';
import { ago, dmy, label, truncate, uuid } from '../lib/util';
import { Badge, Empty } from '../views/ui';
import { detect, importRows, parseRows } from '../services/importer';
import { seedDemo } from '../services/demo';

const r = router();

r.get('/alerts', auth, async (c) => {
  const app = c.get('app');
  const all = c.req.query('all') === '1';
  const s = app.alertScope();
  const rows = await app.db.all(`SELECT * FROM alerts a WHERE ${all ? '1=1' : 'a.read_at IS NULL'} AND ${s.sql} ORDER BY a.id DESC LIMIT 200`, ...s.params);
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
r.get('/import', role('owner'), async (c) => {
  const app = c.get('app');
  const job = c.req.query('job');
  return page(app, 'Data import', (
    <>
      <h1 class="mb-1 text-xl font-semibold">Import data from the old V1 system</h1>
      <p class="mb-5 max-w-3xl text-sm text-slate-500">Upload the staff or client export from the ChatGPT-Sites V1 app (JSON snapshot or CSV with the same column names). Always run <b>Preview</b> first — nothing is saved in preview. Records are matched by old ID or phone, so running an import twice updates instead of duplicating.</p>
      {job ? (
        <div class="card mb-5 max-w-2xl p-4" x-data={`importer(${JSON.stringify(job)}, ${JSON.stringify(c.req.query('mode') ?? 'preview')})`} x-init="run()">
          <b x-text="done ? (mode === 'preview' ? 'Preview finished (nothing saved)' : 'Import finished') : 'Working… ' + offset + ' / ' + total"></b>
          <div class="mt-2 text-sm"><span class="text-emerald-700" x-text="created + ' new'"></span> · <span x-text="updated + ' updated'"></span> · <span x-text="skipped + ' skipped'"></span></div>
          <ul class="mt-2 list-disc pl-5 text-xs text-rose-700"><template x-for="e in errors.slice(0,50)"><li x-text="e"></li></template></ul>
        </div>
      ) : null}
      <form method="post" enctype="multipart/form-data" action="/import" class="card grid max-w-2xl gap-4 p-5 sm:grid-cols-2">
        <div class="sm:col-span-2"><label class="mb-1 block text-sm font-medium">File (.json or .csv)</label><input type="file" name="file" required class="inp" accept=".json,.csv,application/json,text/csv" /></div>
        <div><label class="mb-1 block text-sm font-medium">Type</label><select name="type" class="inp"><option value="">Detect automatically</option><option value="staff">Staff / nurses</option><option value="clients">Clients</option></select></div>
        <div><label class="mb-1 block text-sm font-medium">Into branch</label><select name="branch_id" class="inp" required>{app.access.branches.map((b) => <option value={b.id}>{b.entity_code} · {b.name}</option>)}</select></div>
        <div class="flex gap-2 sm:col-span-2"><button name="mode" value="preview" class="btn btn-g">Preview</button><button name="mode" value="import" class="btn btn-p" onclick="return confirm('Import now?')">Import</button></div>
      </form>
    </>
  ), {
    scripts: raw(`<script>
function importer(job, mode){return{job,mode,offset:0,total:0,created:0,updated:0,skipped:0,errors:[],done:false,
async run(){while(!this.done){const r=await fetch('/import/chunk',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({job:this.job,offset:this.offset,mode:this.mode})});
if(!r.ok){this.errors.push('Server error '+r.status);this.done=true;break}const d=await r.json();this.total=d.total;this.offset=d.next;this.created+=d.created;this.updated+=d.updated;this.skipped+=d.skipped;this.errors.push(...d.errors);if(d.next>=d.total)this.done=true}}}}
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
  const rows = parseRows(await upload.text());
  const type = (String(f.get('type') ?? '') || detect(rows)) as 'staff' | 'clients' | null;
  if (!type || !rows.length) throw new UserError('Could not recognise the file. Use the V1 staff/client export (JSON or CSV with the same headers).');
  const branch = app.access.branchById(Number(f.get('branch_id')));
  if (!branch) throw new UserError('Choose a branch.');
  const job = uuid();
  await app.env.FILES.put(`imports/${job}.json`, JSON.stringify({ type, branch_id: branch.id, entity_id: branch.entity_id, rows }), { httpMetadata: { contentType: 'application/json' } });
  return c.redirect(`/import?job=${job}&mode=${f.get('mode') === 'import' ? 'import' : 'preview'}`);
});

r.post('/import/chunk', role('owner'), async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const job = String(f.get('job') ?? '').replace(/[^a-f0-9-]/g, '');
  const obj = await app.env.FILES.get(`imports/${job}.json`);
  if (!obj) throw notFound();
  const data = await obj.json<{ type: 'staff' | 'clients'; branch_id: number; entity_id: number; rows: any[] }>();
  const offset = Math.max(0, Number(f.get('offset') ?? 0));
  const SIZE = 200;
  const stats = await importRows(app, data.type, data.rows.slice(offset, offset + SIZE), { id: data.branch_id, entity_id: data.entity_id }, f.get('mode') !== 'import');
  stats.errors = stats.errors.map((e) => e.replace(/Row (\d+)/, (_m, n) => `Row ${Number(n) + offset}`));
  const next = offset + SIZE;
  if (next >= data.rows.length) await app.env.FILES.delete(`imports/${job}.json`);
  return c.json({ ...stats, next, total: data.rows.length });
});

/* ---------- Demo data (test copies only: ALLOW_DEMO = "true") ---------- */
r.post('/demo', role('owner'), async (c) => {
  const app = c.get('app');
  if (app.env.ALLOW_DEMO !== 'true') throw forbid('Demo data is disabled. Set ALLOW_DEMO = "true" only on a test copy.');
  const msg = await seedDemo(app);
  return app.back({ ok: msg }, '/');
});

export default r;
