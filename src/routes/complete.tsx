// Complete details: every client being served and every active staff member with something missing, worst first.
// Each card shows only the empty fields, so the office (or staff with care access) can fill them in on a phone.
import { t } from '../i18n';
import { router, auth, form } from './_shared';
import { page } from '../lib/render';
import { REGISTRY } from '../crud/registry';
import { scopeOf } from '../crud/engine';
import { LIVE, NEEDS, TABLE, emptySql, missingCountSql, missingOf, percentComplete, type Need } from '../lib/completeness';
import { UserError } from '../lib/app';
import { idLast4 } from '../services/importer';

const r = router();
type Kind = 'clients' | 'staff';
const PER = 25;

async function scoped(app: any, type: Kind) {
  const res = REGISTRY[type];
  if (!app.can(res.module)) throw new UserError('You cannot open this page.');
  return { res, s: scopeOf(app, res) };
}

r.get('/complete-details', auth, async (c) => {
  const app = c.get('app');
  const type: Kind = c.req.query('type') === 'staff' ? 'staff' : 'clients';
  const field = NEEDS[type].find((n) => n.key === c.req.query('field'))?.key ?? null;
  const pg = Math.max(1, Number(c.req.query('page') ?? 1) || 1);
  const one = Number(c.req.query('id') ?? 0) || 0;
  const { s } = await scoped(app, type);
  const tb = TABLE[type];
  const miss = missingCountSql(type);
  const where = `${s.sql} AND ${LIVE[type]} AND (${miss}) > 0${field ? ` AND ${emptySql('t.' + field)}` : ''}${one ? ` AND t.id = ${one}` : ''}`;
  const [counts, other, rows] = await Promise.all([
    app.db.first<any>(`SELECT COUNT(*) AS n, ${NEEDS[type].map((n) => `SUM(${emptySql('t.' + n.key)}) AS "${n.key}"`).join(', ')} FROM ${tb} t WHERE ${s.sql} AND ${LIVE[type]} AND (${miss}) > 0`, ...s.params),
    (async () => { const o = await scoped(app, type === 'clients' ? 'staff' : 'clients'); const ot: Kind = type === 'clients' ? 'staff' : 'clients'; return app.db.value<number>(`SELECT COUNT(*) FROM ${TABLE[ot]} t WHERE ${o.s.sql} AND ${LIVE[ot]} AND (${missingCountSql(ot)}) > 0`, ...o.s.params); })().catch(() => 0),
    app.db.all<any>(`SELECT t.*, (${miss}) AS missing_n FROM ${tb} t WHERE ${where} ORDER BY missing_n DESC, t.name LIMIT ${PER} OFFSET ${(pg - 1) * PER}`, ...s.params),
  ]);
  const total = field ? Number(counts?.[field] ?? 0) : Number(counts?.n ?? 0);
  const code = (x: any) => x.client_code ?? x.staff_code;
  const q = (o: Record<string, any>) => '/complete-details?' + new URLSearchParams(Object.entries({ type, ...(field ? { field } : {}), ...o }).filter(([, v]) => v !== null && v !== '') as any).toString();
  const input = (n: Need) => {
    const cls = 'inp';
    if (n.kind === 'select') return <select name={n.key} class={cls}><option value="">—</option>{Object.entries(n.options ?? {}).map(([k, v]) => <option value={k}>{t(v)}</option>)}</select>;
    if (n.kind === 'textarea') return <textarea name={n.key} rows={2} class={cls}></textarea>;
    if (n.kind === 'tel') return <input name={n.key} type="tel" inputmode="numeric" maxlength={14} class={cls} placeholder="10-digit mobile" />;
    if (n.kind === 'number') return <input name={n.key} type="number" min="0" step="1" class={cls} />;
    if (n.kind === 'date') return <input name={n.key} type="date" class={cls} />;
    if (n.key === 'id_proof_last4') return <input name={n.key} inputmode="numeric" maxlength={24} class={cls} placeholder={t('Last 4 digits only')} />;
    return <input name={n.key} class={cls} />;
  };
  return page(app, 'Complete details', (
    <>
      <div class="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div><h1 class="text-xl font-semibold">{t('Complete details')}</h1>
          <p class="text-sm text-slate-500">{t('Clients being served and active staff with empty details. Fill what you know and save; each card shows only what is missing.')}</p></div>
        <form method="post" action={`/details-link/${type}/bulk`} data-confirm={t('Make a self-fill link for everyone in this list with a mobile number and put the messages in Messages to send?')}>
          <button class="btn btn-p"><i data-lucide="send"></i>{type === 'staff' ? t('Send self-fill links to staff') : t('Send self-fill links to clients')}</button></form>
      </div>
      <div class="mb-3 flex gap-2">
        {(['clients', 'staff'] as Kind[]).map((k) => (
          <a href={`/complete-details?type=${k}`} class={`btn ${k === type ? 'btn-p' : 'btn-g'}`}>{k === 'clients' ? t('Clients') : t('Staff / nurses')}
            <span class={`ml-1 rounded-full px-2 text-xs ${k === type ? 'bg-white/25' : 'bg-slate-200'}`}>{k === type ? Number(counts?.n ?? 0) : other}</span></a>
        ))}
      </div>
      <div class="mb-4 flex flex-wrap gap-1.5" data-no-qf>
        <a href={`/complete-details?type=${type}`} class={`rounded-full border px-3 py-1 text-xs ${!field ? 'border-teal-600 bg-teal-50 text-teal-800' : 'border-slate-200'}`}>{t('All missing')}</a>
        {NEEDS[type].filter((n) => Number(counts?.[n.key] ?? 0) > 0).map((n) => (
          <a href={`/complete-details?type=${type}&field=${n.key}`} class={`rounded-full border px-3 py-1 text-xs ${field === n.key ? 'border-teal-600 bg-teal-50 text-teal-800' : 'border-slate-200'}`}>{t(n.label)} · {counts[n.key]}</a>
        ))}
      </div>
      {!rows.length ? <div class="card p-8 text-center text-slate-500">{t('Everything is complete here.')} 🎉</div> : null}
      <div class="grid gap-3 lg:grid-cols-2">
        {rows.map((x) => {
          const m = missingOf(type, x), pct = percentComplete(type, x);
          const typed = m.filter((n) => n.kind !== 'file'), files = m.filter((n) => n.kind === 'file');
          return (
            <form method="post" action={`/complete-details/${type}/${x.id}`} class="card p-4" id={`p${x.id}`} data-qf-item>
              <div class="mb-2 flex items-start gap-3">
                <div class="min-w-0 flex-1">
                  <a href={`/m/${type}/${x.id}`} class="font-semibold hover:underline">{x.name}</a>
                  <div class="text-xs text-slate-500">{code(x)}{x.phone ? ` · ${x.phone}` : ''}{x.legacy_id ? ` · old no. ${x.legacy_id}` : ''} · <a href={`/details-link/${type}/${x.id}`} class="text-teal-700 underline">{t('Send link to fill')}</a></div>
                </div>
                <div class="w-24 text-right"><div class={`text-sm font-semibold ${pct < 50 ? 'text-rose-600' : pct < 80 ? 'text-amber-600' : 'text-emerald-700'}`}>{pct}%</div>
                  <div class="mt-1 h-1.5 rounded-full bg-slate-100"><div class={`h-1.5 rounded-full ${pct < 50 ? 'bg-rose-500' : pct < 80 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={`width:${pct}%`}></div></div></div>
              </div>
              <div class="grid gap-2 sm:grid-cols-2">
                {typed.map((n) => <label class={`block ${n.kind === 'textarea' ? 'sm:col-span-2' : ''}`}><span class="mb-1 block text-xs text-slate-500">{t(n.label)}</span>{input(n)}</label>)}
              </div>
              {n_files(files, type, x.id)}
              {typed.length ? <button class="btn btn-p mt-3 w-full sm:w-auto"><i data-lucide="save"></i>{t('Save')}</button> : null}
            </form>
          );
        })}
      </div>
      {total > PER ? (
        <div class="mt-4 flex items-center justify-between text-sm">
          <span class="text-slate-500">{(pg - 1) * PER + 1}–{Math.min(pg * PER, total)} / {total}</span>
          <span class="flex gap-2">{pg > 1 ? <a class="btn btn-g" href={q({ page: pg - 1 })}>←</a> : null}{pg * PER < total ? <a class="btn btn-g" href={q({ page: pg + 1 })}>→</a> : null}</span>
        </div>) : null}
    </>
  ));
});

function n_files(files: Need[], type: Kind, id: number) {
  if (!files.length) return null;
  return <div class="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-500"><i data-lucide="paperclip" class="h-3.5 w-3.5"></i>{files.map((n) => t(n.label)).join(', ')} —
    <a href={`/m/${type}/${id}/edit`} class="font-medium text-teal-700 hover:underline">{t('upload on the full form')}</a></div>;
}

r.post('/complete-details/:type{clients|staff}/:id', auth, async (c) => {
  const app = c.get('app');
  const type = c.req.param('type') as Kind;
  const { s } = await scoped(app, type);
  const tb = TABLE[type];
  const row = await app.db.first<any>(`SELECT t.* FROM ${tb} t WHERE ${s.sql} AND t.id = ?`, ...s.params, Number(c.req.param('id')));
  if (!row) throw new UserError('Not found.');
  const f = await form(c);
  const data: Record<string, any> = {};
  for (const n of NEEDS[type]) {
    if (n.kind === 'file') continue;
    const v = String(f.get(n.key) ?? '').trim();
    if (!v) continue;
    if (n.kind === 'tel') {
      const d = v.replace(/\D/g, '');
      const p = d.length === 12 && d.startsWith('91') ? d.slice(2) : d.length === 11 && d.startsWith('0') ? d.slice(1) : d;
      if (p.length !== 10) throw new UserError(`${t(n.label)}: enter a 10-digit mobile number.`);
      data[n.key] = p;
    } else if (n.key === 'id_proof_last4') {
      const l4 = idLast4(v);
      if (!l4) throw new UserError('ID number: enter the last 4 digits.');
      data.id_proof_last4 = l4;
      if (!row.id_proof_type) data.id_proof_type = 'aadhaar';
    } else if (n.kind === 'number') {
      const num = Number(v);
      if (!Number.isFinite(num) || num < 0 || num > 120) throw new UserError(`${t(n.label)}: enter a number.`);
      data[n.key] = Math.round(num);
    } else if (n.kind === 'date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new UserError(`${t(n.label)}: choose a date.`);
      data[n.key] = v;
    } else if (n.kind === 'select') {
      if (!(v in (n.options ?? {}))) throw new UserError(`${t(n.label)}: choose from the list.`);
      data[n.key] = v;
    } else data[n.key] = v.slice(0, 1000);
  }
  if (!Object.keys(data).length) throw new UserError('Nothing filled in.');
  if (data.phone) {
    const dup = await app.db.first<any>(`SELECT name FROM ${tb} WHERE entity_id = ? AND phone = ? AND id != ?`, row.entity_id, data.phone, row.id);
    if (dup) throw new UserError(`${data.phone} is already used by ${dup.name}.`);
  }
  await app.patch(tb, row.id, data, row);
  const left = missingOf(type, { ...row, ...data }).length;
  return app.back({ ok: `${row.name}: saved ${Object.keys(data).length} detail(s).${left ? ` ${left} still missing.` : ' Profile complete.'}` }, String(c.req.header('referer') ?? '/complete-details?type=' + type).replace(/#.*$/, ''));
});

export default r;
