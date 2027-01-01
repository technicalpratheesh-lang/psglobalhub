// Generic module engine: list / search / filter / CSV, create & edit forms with validation, detail page.
import { coordsText, mapLink, resolveCoords } from '../lib/coords';
import type { Child } from 'hono/jsx';
import type { App } from '../lib/app';
import { UserError } from '../lib/app';
import { page } from '../lib/render';
import { UploadError } from '../lib/files';
import { dmy, istLocalToUtc, utcToIstLocal, today } from '../lib/util';
import type { Field, Options, OptionSource, Resource } from './types';
import { t } from '../i18n';
import { Badge } from '../views/ui';
import { timeline } from '../services/timeline';
import { Timeline } from '../views/timeline';

export async function opts(app: App, src: OptionSource | undefined): Promise<Options> {
  if (!src) return {};
  return typeof src === 'function' ? src(app) : src;
}

/** Columns this person may see */
const columnsFor = (app: App, r: Resource) => r.columns.filter((c) => !c.feature || app.access.sees(c.feature));
const writable = (app: App, r: Resource) => app.can(r.writeModule ?? r.module) || (r.writeAlso ?? []).some((m) => app.can(m));

export function scopeOf(app: App, r: Resource) {
  if (r.scopeSql) return r.scopeSql(app);
  if (!r.hasEntity) return { sql: '1=1', params: [] };
  return app.access.scope('t', { hasBranch: r.hasBranch, headOffice: r.headOffice });
}

/** Fetch one record the user is allowed to see, or null */
export async function findScoped(app: App, r: Resource, id: number | string) {
  const s = scopeOf(app, r);
  return app.db.first(`SELECT t.* ${r.select ?? ''} FROM ${r.table} t ${r.joins ?? ''} WHERE t.id = ? AND ${s.sql}`, Number(id), ...s.params);
}

/* ======================= SEARCH ======================= */

/** Words of a search term. A phone number typed with spaces, dashes or +91 becomes its digits. */
export function searchWords(term: string): string[] {
  const t = term.trim().slice(0, 80);
  if (!t) return [];
  const digits = t.replace(/[\s()+-]/g, '');
  if (/^\d{4,}$/.test(digits)) return [digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits];
  return t.split(/\s+/).filter(Boolean).slice(0, 5);
}

/** Every word must appear in at least one of the columns. */
export function searchWhere(cols: string[], term: string) {
  const words = searchWords(term);
  if (!words.length || !cols.length) return { sql: '1=1', params: [] as any[] };
  const esc = (w: string) => `%${w.replace(/[\\%_]/g, (m) => '\\' + m)}%`;
  return {
    sql: words.map(() => `(${cols.map((c) => `${c} LIKE ? ESCAPE '\\'`).join(' OR ')})`).join(' AND '),
    params: words.flatMap((w) => cols.map(() => esc(w))),
  };
}

/** Top matches from one module, inside the user's access scope (used by the global search). */
export async function quickSearch(app: App, r: Resource, term: string, select: string, limit = 6) {
  if (!r.search?.length || !app.can(r.module)) return [];
  const s = scopeOf(app, r);
  const w = searchWhere(r.search, term);
  return app.db.all<any>(`SELECT t.id, ${select} FROM ${r.table} t ${r.joins ?? ''} WHERE ${s.sql} AND ${w.sql} ORDER BY ${r.orderBy ?? 't.id DESC'} LIMIT ${limit}`, ...s.params, ...w.params);
}

/* ======================= LIST ======================= */

export async function listPage(app: App, r: Resource) {
  const q = new URL(app.c!.req.url).searchParams;
  const s = scopeOf(app, r);
  const where = [s.sql];
  const params: any[] = [...s.params];
  const term = (q.get('q') ?? '').trim();
  if (term && r.search?.length) {
    const w = searchWhere(r.search, term);
    where.push(w.sql);
    params.push(...w.params);
  }
  for (const name of Object.keys(r.filters ?? {})) {
    const v = q.get(name);
    if (v && !(r.customFilters ?? []).includes(name)) {
      where.push(`t.${name} = ?`);
      params.push(v);
    }
  }
  if (r.hasBranch && r.hasEntity && q.get('branch')) {
    where.push('t.branch_id = ?');
    params.push(Number(q.get('branch')));
  }
  const extra = r.where?.(app, q);
  if (extra) {
    where.push(extra.sql);
    params.push(...extra.params);
  }
  const base = `FROM ${r.table} t ${r.joins ?? ''} WHERE ${where.join(' AND ')}`;
  const csv = q.get('export') === 'csv';
  const per = 25;
  const pageNo = Math.max(1, Number(q.get('page') ?? 1));
  // count without the display joins when the filters only use the main table, and stop at 1,000 ("1,000+")
  const whereSql = where.join(' AND ');
  const countBase = /(^|[^a-z_.])(?!t\.)[a-z]{1,2}\.[a-z_]/.test(whereSql) ? base : `FROM ${r.table} t WHERE ${whereSql}`;
  const CAP = 1000;
  // count, rows, summary and filter lists are independent: one round trip for all of them
  const fl = Object.entries(r.filters ?? {});
  const [countedRaw, rows, summary, fopts] = await Promise.all([
    csv ? Promise.resolve(0) : app.db.value<number>(`SELECT COUNT(*) FROM (SELECT 1 ${countBase} LIMIT ${CAP + 1})`, ...params),
    app.db.all(`SELECT t.* ${r.select ?? ''} ${base} ORDER BY ${r.orderBy} LIMIT ? OFFSET ?`, ...params, csv ? 20000 : per, csv ? 0 : (pageNo - 1) * per),
    r.summary && !csv ? r.summary(app, base, params) : Promise.resolve(null),
    csv ? Promise.resolve([] as Options[]) : Promise.all(fl.map(([, [, src]]) => opts(app, src))),
  ]);
  const counted = countedRaw ?? 0;
  const capped = counted > CAP;
  const total = Math.min(counted, CAP);

  if (csv) return csvResponse(app, r, rows);

  const filters: [string, string, Options][] = fl.map(([name, [lbl]], i) => [name, lbl, fopts[i]]);
  const cells: Child[][] = [];
  for (const row of rows) {
    const line: Child[] = [];
    for (const col of columnsFor(app, r)) line.push(col.render ? await col.render(row, app) : cellText(row[col.key]));
    cells.push(line);
  }
  const pages = capped ? Math.max(Math.ceil(CAP / per), pageNo + (rows.length === per ? 1 : 0)) : Math.ceil(total / per);
  const qs = (p: number) => {
    const n = new URLSearchParams(q);
    n.set('page', String(p));
    return `?${n}`;
  };
  const exportQs = new URLSearchParams(q);
  exportQs.set('export', 'csv');

  const title = t(r.title);
  const active = Object.keys(r.filters ?? {}).filter((n) => q.get(n)).length + (term ? 1 : 0) + (q.get('branch') ? 1 : 0);
  const firstFilter = filters[0];
  return page(app, title, (
    <>
      <div class="mb-4 flex flex-wrap items-center gap-3">
        <div>
          <h1 class="text-xl font-bold tracking-tight text-slate-800 sm:text-2xl">{title}</h1>
          <p class="text-sm text-slate-500">{t('{n} records', { n: total.toLocaleString('en-IN') + (capped ? '+' : '') })}</p>
        </div>
        <div class="ml-auto flex gap-2">
          <a href={`?${exportQs}`} class="btn btn-g" title={t('Download CSV')}><i data-lucide="download"></i><span class="hidden sm:inline">CSV</span></a>
          {r.bulk && writable(app, r) ? <a href={r.bulk} class="btn btn-p"><i data-lucide="upload"></i>{t('Upload many')}</a> : null}
          {r.canCreate && writable(app, r) ? <a href={`/m/${r.slug}/new`} class="btn btn-p"><i data-lucide="plus"></i>{t('New')} <span class="hidden sm:inline">{t(r.singular).toLowerCase()}</span></a> : null}
        </div>
      </div>
      {(r.chipRows ?? []).map((name) => { const f = filters.find((x) => x[0] === name)!; const to = (v: string) => { const n = new URLSearchParams(q); if (v) n.set(name, v); else n.delete(name); n.delete('page'); return `?${n}`; }; return (
        <div class="mb-2 flex gap-2 overflow-x-auto pb-1">
          <a href={to('')} class={`chip whitespace-nowrap ${!q.get(name) ? 'on' : ''}`}>{t('All')}</a>
          {Object.entries(f[2]).map(([k, v]) => <a href={to(k)} class={`chip whitespace-nowrap ${q.get(name) === k ? 'on' : ''}`}>{t(String(v))}</a>)}
        </div>
      ); })}
      {!r.chipRows && firstFilter && Object.keys(firstFilter[2]).length <= 8 ? (
        <div class="mb-3 flex gap-2 overflow-x-auto pb-1">
          <a href={`/m/${r.slug}`} class={`chip ${!q.get(firstFilter[0]) ? 'on' : ''}`}>{t('All')}</a>
          {Object.entries(firstFilter[2]).map(([k, v]) => { const n = new URLSearchParams(q); n.set(firstFilter[0], k); n.delete('page'); return <a href={`?${n}`} class={`chip whitespace-nowrap ${q.get(firstFilter[0]) === k ? 'on' : ''}`}>{t(String(v))}</a>; })}
        </div>
      ) : null}
      <form class="card mb-4 p-3" x-data={`{more:${Object.keys(r.filters ?? {}).some((n) => q.get(n) && !r.chipRows?.includes(n)) || q.get('branch') ? 'true' : 'false'}}`}>
        <div class="flex flex-wrap items-center gap-2">
          {r.search?.length ? <div class="relative min-w-[140px] flex-1"><i data-lucide="search" class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"></i><input name="q" value={term} class="inp !pl-9" placeholder={t('Search name, phone, code…')} /></div> : <div class="flex-1"></div>}
          {r.dateRange ? <div class="order-first grid w-full grid-cols-2 gap-2 sm:order-none sm:w-auto">
            <label class="min-w-0 text-xs text-slate-500">{t('From')}<input type="date" name="from" value={q.get('from') ?? ''} class="inp" /></label>
            <label class="min-w-0 text-xs text-slate-500">{t('To')}<input type="date" name="to" value={q.get('to') ?? ''} class="inp" /></label>
          </div> : null}
          {filters.length || (r.hasBranch && r.hasEntity && app.access.branches.length > 1) ? <button type="button" class="btn btn-g" {...{ '@click': 'more=!more' }}><i data-lucide="sliders-horizontal"></i>{t('Filters')}{active ? <span class="rounded-full bg-teal-600 px-1.5 text-[10px] text-white">{active}</span> : null}</button> : null}
          <button class="btn btn-p"><i data-lucide="search"></i><span class="hidden sm:inline">{t('Apply')}</span></button>
          {[...q.keys()].filter((k) => k !== 'page').length ? <a href={`/m/${r.slug}`} class="btn btn-g" title={t('Reset')}><i data-lucide="x"></i></a> : null}
        </div>
        <div x-show="more" x-cloak class="mt-3 grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-4">
          {filters.map(([name, lbl, o]) => (
            <div><label class="mb-1 block text-xs font-medium text-slate-500">{t(lbl)}</label>
              <select name={name} class="inp"><option value="">{t('All')}</option>{Object.entries(o).map(([k, v]) => <option value={k} selected={q.get(name) === k}>{t(String(v))}</option>)}</select></div>
          ))}
          {r.hasBranch && r.hasEntity && app.access.branches.length > 1 ? (
            <div><label class="mb-1 block text-xs font-medium text-slate-500">{t('Branch')}</label>
              <select name="branch" class="inp"><option value="">{t('All')}</option>{app.access.branches.map((b) => <option value={b.id} selected={q.get('branch') === String(b.id)}>{b.entity_code} · {b.name}</option>)}</select></div>
          ) : null}
        </div>
      </form>
      {summary}
      <div class="card overflow-hidden">
        <div class="overflow-auto md:max-h-[72vh]">
          <table class="tbl tbl-cards w-full">
            <thead><tr>{columnsFor(app, r).map((c) => <th>{t(c.label)}</th>)}<th></th></tr></thead>
            <tbody>
              {rows.length ? rows.map((row, i) => (
                <tr class="cursor-pointer" onclick={`if(!event.target.closest('a,button,form'))location.href='/m/${r.slug}/${row.id}'`}>
                  {cells[i].map((c, j) => <td data-label={t(columnsFor(app, r)[j].label)}>{c}</td>)}
                  <td class="whitespace-nowrap text-right"><a href={`/m/${r.slug}/${row.id}`} class="inline-flex items-center gap-1 text-sm font-medium text-teal-700 hover:underline">{t('Open')}<i data-lucide="chevron-right" class="h-4 w-4"></i></a></td>
                </tr>
              )) : <tr><td colspan={99} class="py-14 text-center text-slate-500"><i data-lucide="inbox" class="mx-auto mb-2 block h-8 w-8 opacity-40"></i>{active ? t('Nothing matches these filters.') : t('No records yet.')}{!active && r.canCreate && writable(app, r) ? <div class="mt-3"><a href={`/m/${r.slug}/new`} class="btn btn-p"><i data-lucide="plus"></i>{t('New')} {t(r.singular).toLowerCase()}</a></div> : null}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      {pages > 1 ? (
        <div class="mt-4 flex items-center justify-between gap-2 text-sm">
          <span class="text-slate-500">{t('Page {p} of {n}', { p: pageNo, n: pages })}</span>
          <div class="flex gap-2">
            {pageNo > 1 ? <a class="btn btn-g" href={qs(pageNo - 1)}><i data-lucide="chevron-left"></i>{t('Previous')}</a> : null}
            {pageNo < pages ? <a class="btn btn-g" href={qs(pageNo + 1)}>{t('Next')}<i data-lucide="chevron-right"></i></a> : null}
          </div>
        </div>
      ) : null}
    </>
  ));
}

function cellText(v: any): Child {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2}:\d{2})?$/.test(v)) return dmy(v, v.length > 10);
  return String(v);
}

async function csvResponse(app: App, r: Resource, rows: any[]) {
  const esc = (s: string) => (/[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const strip = (h: string) => h.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
  const lines = [columnsFor(app, r).map((c) => esc(t(c.label))).join(',')];
  for (const row of rows) {
    const vals: string[] = [];
    for (const c of columnsFor(app, r)) {
      const v = c.render ? await c.render(row, app) : cellText(row[c.key]);
      vals.push(esc(strip(String(await Promise.resolve(v ?? '')))));
    }
    lines.push(vals.join(','));
  }
  return new Response('﻿' + lines.join('\n'), {
    headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${r.slug}-${today()}.csv"` },
  });
}

/* ======================= FORM ======================= */

function fieldValue(f: Field, record: any, values: Record<string, any> | null) {
  let v = values ? values[f.name] : record?.[f.name];
  if ((v === null || v === undefined || v === '') && !record?.id && f.default !== undefined) v = f.default;
  if (!values && record?.id && f.initial) v = f.initial(record);
  if (f.type === 'datetime') v = values ? v : utcToIstLocal(v);
  if (f.type === 'coords' && !values) v = coordsText(record?.[f.name], record?.[f.pair!]);
  return v;
}

async function FieldInput({ app, f, record, values, errors }: { app: App; f: Field; record: any; values: Record<string, any> | null; errors: Record<string, string> }) {
  if (f.type === 'custom') return <div class="sm:col-span-2">{await f.render!(app, record)}</div>;
  if (f.type === 'section') return <div class="form-sec -mx-5 mt-3 flex items-center gap-2 border-y px-5 py-2 text-xs font-semibold uppercase tracking-wider text-teal-700 sm:col-span-2"><i data-lucide="chevrons-right" class="h-3.5 w-3.5"></i>{t(f.label)}</div>;
  const v = fieldValue(f, record, values);
  const err = errors[f.name];
  const lbl = f.type !== 'bool' ? <label class="mb-1 block text-sm font-medium text-slate-700">{t(f.label)} {f.required ? <span class="text-rose-500">*</span> : null}</label> : null;
  let input: Child;
  switch (f.type) {
    case 'textarea':
      input = <textarea name={f.name} rows={3} class="inp" readonly={f.readonly}>{v ?? ''}</textarea>;
      break;
    case 'select': {
      const o = await opts(app, f.options);
      input = (
        <select name={f.name} class="inp" required={f.required} disabled={f.readonly}>
          {!f.required ? <option value="">—</option> : null}
          {Object.entries(o).map(([k, l]) => <option value={k} selected={String(v ?? '') === k}>{t(String(l))}</option>)}
        </select>
      );
      break;
    }
    case 'multiselect': {
      const o = await opts(app, f.options);
      const sel = values ? ([] as string[]).concat(values[f.name] ?? []) : (f.selected && record?.id ? await f.selected(app, record) : []);
      input = <><select name={f.name} multiple size={5} class="inp">{Object.entries(o).map(([k, l]) => <option value={k} selected={sel.includes(k)}>{l}</option>)}</select><p class="mt-1 text-xs text-slate-500">{t('Ctrl/⌘-click to choose several.')}</p></>;
      break;
    }
    case 'bool':
      input = <label class="mt-6 flex items-center gap-2 text-sm"><input type="checkbox" name={f.name} value="1" checked={!!Number(v ?? 0) || v === 'on'} class="h-4 w-4 accent-teal-600" /> {t(f.label)}</label>;
      break;
    case 'coords': {
      const ll = record?.[f.name] != null && record?.[f.pair!] != null ? mapLink(record[f.name], record[f.pair!]) : null;
      input = <>
        <div class="flex gap-2"><input type="text" name={f.name} value={v ?? ''} class="inp" placeholder={f.placeholder ? t(f.placeholder) : undefined} autocomplete="off" />
          <button type="button" class="btn btn-g shrink-0" title={t('Use my current location')} onclick="var i=this.previousElementSibling;if(!navigator.geolocation){alert('Location is not available on this device');return;}this.disabled=true;var b=this;navigator.geolocation.getCurrentPosition(function(p){i.value=p.coords.latitude.toFixed(6)+', '+p.coords.longitude.toFixed(6);b.disabled=false;},function(){alert('Could not get the location. Allow location access and try again.');b.disabled=false;},{enableHighAccuracy:true,timeout:15000});"><i data-lucide="locate-fixed"></i><span class="hidden sm:inline">{t('My location')}</span></button></div>
        {ll ? <a href={ll} target="_blank" rel="noopener" class="mt-1 inline-block text-xs text-teal-700 underline">{t('Open in Google Maps')}</a> : null}
      </>;
      break;
    }
    case 'file': {
      const url = record?.[f.name] ? await app.fileUrl(record[f.name]) : null;
      input = <><input type="file" name={f.name} data-scan={f.scan ? '1' : undefined} class="inp" accept={f.media === 'video' ? 'video/mp4,video/webm' : f.media === 'any' ? 'image/*,video/mp4,video/webm,application/pdf' : f.imageOnly || f.media === 'image' ? 'image/*' : 'application/pdf,image/*'} />{f.media && record?.[f.name] ? <label class="mt-1 flex items-center gap-1.5 text-xs text-slate-500"><input type="checkbox" name={`${f.name}__clear`} value="1" /> {t('Remove current file')}</label> : null}{url ? <a href={url} target="_blank" data-preview={previewKind(record[f.name])} class="mt-1 inline-block text-xs text-teal-700 underline">{t('View current file')}</a> : null}</>;
      break;
    }
    default:
      input = (
        <input type={f.type === 'datetime' ? 'datetime-local' : f.type} name={f.name} value={v ?? ''} class="inp" required={f.required} readonly={f.readonly}
          step={f.type === 'number' ? (f.integer ? '1' : 'any') : undefined} placeholder={f.placeholder ? t(f.placeholder) : undefined} inputmode={f.type === 'tel' ? 'tel' : f.type === 'number' ? 'decimal' : undefined} />
      );
  }
  return (
    <div class={f.wide ? 'sm:col-span-2' : ''} data-when={f.showWhen?.join('=')}>
      {lbl}{input}
      {f.help ? <p class="mt-1 text-xs text-slate-500">{t(f.help)}</p> : null}
      {err ? <p class="mt-1 text-xs text-rose-600">{err}</p> : null}
    </div>
  );
}

export async function formPage(app: App, r: Resource, record: any | null, values: Record<string, any> | null = null, errors: Record<string, string> = {}, status = 200) {
  const editing = !!record?.id;
  const prefill = editing ? record : Object.fromEntries(new URL(app.c!.req.url).searchParams);
  const fields = r.fields(app, editing ? record : null).filter((f) => !(editing && f.createOnly) && !(editing && f.feature && !app.access.sees(f.feature)));
  const kind = r.entityKind;
  const branches = app.access.branches.filter((b) => (!kind || b.entity_kind === kind) && (b.active !== 0 || b.id === record?.branch_id));
  const entities = app.access.entities.filter((e) => !kind || e.kind === kind);
  const d = app.access.defaults(kind);
  const own = values ?? record ?? {};
  const general = Object.values(errors).length && !fields.some((f) => errors[f.name]) ? Object.values(errors) : [];
  const inputs: Child[] = [];
  for (const f of fields) inputs.push(await FieldInput({ app, f, record: prefill, values, errors }));

  const single = t(r.singular);
  const heading = editing ? t('Edit {thing}', { thing: single }) : t('New {thing}', { thing: single.toLowerCase() });
  const back = editing ? `/m/${r.slug}/${record.id}` : `/m/${r.slug}`;
  return page(app, heading, (
    <>
      <div class="mb-5 flex items-center gap-3">
        <a href={back} class="btn btn-g !p-2" aria-label={t('Back')}><i data-lucide="arrow-left"></i></a>
        <div><div class="text-xs font-medium uppercase tracking-wider text-slate-500">{t(r.title)}</div><h1 class="text-xl font-bold tracking-tight text-slate-800">{editing ? `${heading} · ${r.display?.(record) ?? '#' + record.id}` : heading}</h1></div>
      </div>
      {Object.keys(errors).length ? <div class="mb-4 max-w-4xl rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><b>{t('Please fix the highlighted fields.')}</b>{general.length ? <ul class="mt-1 list-disc pl-4">{general.map((e) => <li>{e}</li>)}</ul> : null}</div> : null}
      <form method="post" enctype="multipart/form-data" action={editing ? `/m/${r.slug}/${record.id}` : `/m/${r.slug}`} class="card max-w-4xl overflow-hidden" x-data="{busy:false}" {...{ '@submit': 'busy=true' }}>
        <div class="grid gap-4 p-5 sm:grid-cols-2">
          {r.hasEntity && r.hasBranch ? (
            <div><label class="mb-1 block text-sm font-medium text-slate-700">{t('Branch')} <span class="text-rose-500">*</span></label>
              <select name="branch_id" class="inp" required>{branches.map((b) => <option value={b.id} selected={Number(own.branch_id ?? prefill.branch_id ?? d.branch_id) === b.id}>{b.entity_name} · {b.name}</option>)}</select>
              {errors.branch_id ? <p class="mt-1 text-xs text-rose-600">{errors.branch_id}</p> : null}</div>
          ) : r.hasEntity ? (
            <div><label class="mb-1 block text-sm font-medium text-slate-700">{t('Entity')} <span class="text-rose-500">*</span></label>
              <select name="entity_id" class="inp" required>{entities.map((e) => <option value={e.id} selected={Number(own.entity_id ?? prefill.entity_id ?? d.entity_id) === e.id}>{e.name}</option>)}</select></div>
          ) : null}
          {inputs}
        </div>
        <div class="sticky bottom-0 z-10 flex gap-2 border-t border-slate-100 bg-white/95 px-5 py-3 backdrop-blur max-md:bottom-[60px]">
          <button class="btn btn-p" x-bind:disabled="busy"><i data-lucide="save"></i><span x-show="!busy">{t('Save')}</span><span x-show="busy" x-cloak>{t('Saving…')}</span></button>
          <a href={back} class="btn btn-g">{t('Cancel')}</a>
        </div>
      </form>
    </>
  ), { status });
}

/* ======================= SAVE ======================= */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function save(app: App, r: Resource, record: any | null, form: FormData) {
  const creating = !record;
  const fields = r.fields(app, record).filter((f) => f.type !== 'section' && f.type !== 'custom' && !(record && f.createOnly) && !f.readonly && !(record && f.feature && !app.access.sees(f.feature)));
  const errors: Record<string, string> = {};
  const values: Record<string, any> = {};
  const data: Record<string, any> = {};

  for (const f of fields) {
    if (f.type === 'multiselect') {
      values[f.name] = form.getAll(f.name).map(String);
      continue;
    }
    if (f.type === 'file') continue;
    if (f.type === 'coords') {
      let raw = String(form.get(f.name) ?? '').trim();
      const second = String(form.get(f.pair!) ?? '').trim(); // older forms / scripts send the two numbers separately
      if (raw && second && /^-?\d+(\.\d+)?$/.test(raw) && /^-?\d+(\.\d+)?$/.test(second)) raw = `${raw}, ${second}`;
      values[f.name] = raw;
      if (!raw) { if (f.required) errors[f.name] = t('{label} is required.', { label: t(f.label) }); data[f.name] = null; data[f.pair!] = null; continue; }
      const ll = await resolveCoords(raw);
      if (!ll) { errors[f.name] = t('Enter the location as "latitude, longitude" (e.g. 11.2588, 75.7804) or paste a Google Maps link.'); continue; }
      data[f.name] = ll.lat; data[f.pair!] = ll.lng;
      continue;
    }
    let v: any = form.get(f.name);
    v = typeof v === 'string' ? v.trim() : v;
    values[f.name] = v;
    if (f.type === 'bool') {
      if (!f.virtual) data[f.name] = v ? 1 : 0; // a virtual tick box (e.g. "not a duplicate") is read by hooks, never saved
      continue;
    }
    if (v === null || v === '') {
      if (f.required) errors[f.name] = t('{label} is required.', { label: t(f.label) });
      v = f.default !== undefined && f.default !== null && f.default !== '' ? f.default : null;
    } else if (f.type === 'number') {
      const n = Number(v);
      if (!Number.isFinite(n)) errors[f.name] = t('{label} must be a number.', { label: t(f.label) });
      else if (f.integer && !Number.isInteger(n)) errors[f.name] = t('{label} must be a whole number.', { label: t(f.label) });
      else if (f.min !== undefined && n < f.min) errors[f.name] = t('{label} must be at least {n}.', { label: t(f.label), n: f.min });
      else if (f.max !== undefined && n > f.max) errors[f.name] = t('{label} must be at most {n}.', { label: t(f.label), n: f.max });
      v = n;
    } else if (f.type === 'date') {
      if (!DATE_RE.test(v)) errors[f.name] = t('{label} must be a date.', { label: t(f.label) });
    } else if (f.type === 'datetime') {
      v = istLocalToUtc(v);
      if (!v) errors[f.name] = t('{label} must be a date and time.', { label: t(f.label) });
    } else if (f.type === 'email') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) errors[f.name] = t('{label} must be a valid email.', { label: t(f.label) });
      v = v.toLowerCase();
    } else if (f.type === 'select') {
      const o = await opts(app, f.options);
      if (!(v in o)) errors[f.name] = t('Choose a valid {label}.', { label: t(f.label).toLowerCase() });
    } else if (f.maxLength && String(v).length > f.maxLength) {
      errors[f.name] = t('{label} is too long.', { label: t(f.label) });
    }
    if (f.unique && v !== null && !errors[f.name]) {
      const dup = await app.db.value(`SELECT id FROM ${r.table} WHERE ${f.name} = ? AND id != ?`, v, record?.id ?? 0);
      if (dup) errors[f.name] = t('This {label} is already used.', { label: t(f.label).toLowerCase() });
    }
    if (!f.virtual) data[f.name] = v;
  }

  // Ownership: the branch decides the entity; both must be within the user's access
  if (r.hasEntity) {
    const kind = r.entityKind;
    if (r.hasBranch) {
      const bid = Number(form.get('branch_id'));
      const b = app.access.branches.find((x) => x.id === bid && (!kind || x.entity_kind === kind));
      values.branch_id = bid;
      if (!b) errors.branch_id = t('Choose a branch you have access to.');
      else {
        data.branch_id = b.id;
        data.entity_id = b.entity_id;
      }
    } else {
      const eid = Number(form.get('entity_id'));
      values.entity_id = eid;
      if (!app.access.entities.some((e) => e.id === eid && (!kind || e.kind === kind))) errors.entity_id = t('Choose an entity you have access to.');
      else data.entity_id = eid;
    }
  }

  if (!Object.keys(errors).length) {
    try {
      for (const f of fields.filter((x) => x.type === 'file')) {
        const key = await app.upload(r.slug, form.get(f.name), f.media ? { media: f.media } : { imageOnly: f.imageOnly });
        if (key) data[f.name] = key;
        else if (form.get(`${f.name}__clear`)) data[f.name] = null;
      }
      if (creating && r.codeField && !data[r.codeField]) data[r.codeField] = await app.nextCode(data.entity_id, r.codeType!, r.codeYearly);
      if (creating && r.hasCreatedBy) data.created_by = app.user!.id;
      await r.beforeSave?.(app, data, record, form);
    } catch (e) {
      if (e instanceof UserError) e.list.forEach((m, i) => (errors['_' + i] = m));
      else if (e instanceof UploadError) errors._upload = e.message;
      else throw e;
    }
  }

  if (Object.keys(errors).length) return { ok: false as const, errors, values };

  let id: number;
  if (creating) id = await app.insert(r.table, data);
  else {
    id = record.id;
    await app.patch(r.table, id, data, record);
  }
  try {
    await r.afterSave?.(app, id, data, creating, form);
  } catch (e) {
    if (e instanceof UserError) return { ok: true as const, id, warn: e.message };
    throw e;
  }
  return { ok: true as const, id };
}

const previewKind = (key: unknown) => (/\.pdf$/i.test(String(key)) ? 'pdf' : /\.(jpe?g|png|webp|gif|svg)$/i.test(String(key)) ? 'image' : undefined);

/* ======================= SHOW ======================= */

export async function showPage(app: App, r: Resource, row: any) {
  const fields = r.fields(app, row).filter((f) => f.type !== 'section' && f.type !== 'custom' && !f.virtual && f.type !== 'multiselect' && !(f.feature && !app.access.sees(f.feature)));
  const items: Child[] = [];
  // a linked record whose name the page query already joined (client_id → client_name …) needs no option list:
  // loading every client or staff member just to show one name was slow on big lists
  const joined = (f: any) => {
    if (!/_id$/.test(f.name)) return null;
    const base = f.name.replace(/_id$/, '');
    const v = row[`${base}_name`] ?? row[`${base.split('_')[0]}_name`];
    return v ? String(v) : null;
  };
  const sel = fields.filter((f) => f.type === 'select' && row[f.name] !== null && row[f.name] !== undefined && !joined(f));
  const [optLists, fileUrls] = await Promise.all([
    Promise.all(sel.map((f) => opts(app, f.options))),
    Promise.all(fields.map((f) => (f.type === 'file' && row[f.name] ? app.fileUrl(row[f.name]) : Promise.resolve(null)))),
  ]);
  for (const [i, f] of fields.entries()) {
    const v = row[f.name];
    let shown: Child = v === null || v === undefined || v === '' ? '—' : String(v);
    if (f.type === 'file') {
      const url = fileUrls[i];
      shown = url ? <a class="inline-flex items-center gap-1 text-teal-700 underline" target="_blank" data-preview={previewKind(v)} href={url}><i data-lucide="paperclip" class="h-3.5 w-3.5"></i>{t('Preview')}</a> : '—';
    } else if (f.type === 'select' && v !== null && v !== undefined) { const j = sel.indexOf(f); shown = j < 0 ? (joined(f) ?? String(v)) : t(String(optLists[j][v] ?? v)); }
    else if (f.type === 'bool') shown = Number(v) ? t('Yes') : t('No');
    else if (f.type === 'date') shown = dmy(v);
    else if (f.type === 'datetime') shown = dmy(v, true);
    else if (f.type === 'coords') shown = v !== null && v !== undefined && row[f.pair!] != null ? <a class="text-teal-700 underline" target="_blank" rel="noopener" href={mapLink(v, row[f.pair!])}>{coordsText(v, row[f.pair!])}</a> : '—';
    items.push(<div class={f.wide || f.type === 'textarea' ? 'sm:col-span-2 lg:col-span-3' : ''}><dt class="text-xs font-medium text-slate-500">{t(f.label)}</dt><dd class="mt-0.5 whitespace-pre-line text-sm text-slate-800">{shown}</dd></div>);
  }
  const actions = (await r.actions?.(app, row)) ?? [];
  const entity = r.hasEntity ? app.access.entities.find((e) => e.id === row.entity_id) : null;
  const branch = r.hasBranch ? app.access.branchById(row.branch_id) : null;
  let panels: any = null;
  if (r.panels) {
    try { panels = await r.panels(app, row); }
    catch (err: any) {
      console.error(err);
      let ref: number | null = null;
      try {
        const res = await app.db.d1.prepare(`INSERT INTO error_logs (path, method, message, stack, user_id) VALUES (?, 'GET', ?, ?, ?)`)
          .bind(`/m/${r.slug}/${row.id} (panels)`, String(err?.message ?? err).slice(0, 1000), String(err?.stack ?? '').slice(0, 4000), app.user?.id ?? null).run();
        ref = Number(res.meta?.last_row_id ?? 0) || null;
      } catch { /* ignore */ }
      panels = <div class="card border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">Part of this page (duties, attendance, documents…) could not be shown{ref ? ` — error #${ref}` : ''}. The details above are complete; the owner can see the error under Organisation → Errors.</div>;
    }
  }
  // who entered and edited: this record, plus whatever the resource links to it
  const history = await timeline(app, r.timeline ? await r.timeline(app, row) : [[r.table, row.id]]).catch((err) => { console.error(err); return []; });
  const btn = (s?: string) => ({ p: 'btn-p', d: 'btn-d' } as Record<string, string>)[s ?? ''] ?? 'btn-g';

  const single = t(r.singular);
  return page(app, `${single} · ${r.display?.(row) ?? row.id}`, (
    <>
      <div class="mb-5 flex flex-wrap items-center gap-3">
        <a href={`/m/${r.slug}`} class="btn btn-g !p-2" aria-label={t('Back')}><i data-lucide="arrow-left"></i></a>
        <div class="min-w-0"><div class="text-xs font-medium uppercase tracking-wider text-slate-500">{single}{r.codeField && row[r.codeField] ? <span class="ml-2 font-mono normal-case tracking-normal text-slate-400">{row[r.codeField]}</span> : null}</div><h1 class="truncate text-xl font-bold tracking-tight text-slate-800 sm:text-2xl">{r.display?.(row) ?? `#${row.id}`}</h1></div>
        {row.status ? <Badge v={row.status} /> : null}
        <div class="flex w-full flex-wrap gap-2 sm:ml-auto sm:w-auto">
          {actions.map((a) => a.post ? (
            <form method="post" action={a.href} data-confirm={a.confirm ? t(a.confirm) : undefined} data-danger={a.style === 'd' ? '1' : undefined}><button class={`btn ${btn(a.style)}`}>{t(a.label)}</button></form>
          ) : <a href={a.href} target={a.blank ? '_blank' : undefined} class={`btn ${btn(a.style)}`}>{t(a.label)}</a>)}
          {r.canEdit && writable(app, r) ? <a href={`/m/${r.slug}/${row.id}/edit`} class="btn btn-g"><i data-lucide="pencil"></i>{t('Edit')}</a> : null}
          {r.canDelete && writable(app, r) ? <form method="post" action={`/m/${r.slug}/${row.id}/delete`} data-confirm={t('Delete this record?')} data-danger="1"><button class="btn btn-d" aria-label={t('Delete')}><i data-lucide="trash-2"></i></button></form> : null}
        </div>
      </div>
      <div class="card p-5">
        <dl class="grid gap-x-6 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">
          {entity ? <div><dt class="text-xs font-medium text-slate-500">{t('Entity / branch')}</dt><dd class="mt-0.5 text-sm font-medium">{entity.name}{branch ? ` · ${branch.name}` : ''}</dd></div> : null}
          {items}
          <div><dt class="text-xs font-medium text-slate-500">{t('Last updated')}</dt><dd class="mt-0.5 text-sm">{dmy(row.updated_at, true)}</dd></div>
        </dl>
      </div>
      {panels ? <div class="mt-5">{panels}</div> : null}
      <Timeline events={history} />
    </>
  ));
}
