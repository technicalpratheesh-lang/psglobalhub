// Generic module engine: list / search / filter / CSV, create & edit forms with validation, detail page.
import type { Child } from 'hono/jsx';
import type { App } from '../lib/app';
import { UserError } from '../lib/app';
import { page } from '../lib/render';
import { UploadError } from '../lib/files';
import { dmy, istLocalToUtc, utcToIstLocal, today } from '../lib/util';
import type { Field, Options, OptionSource, Resource } from './types';

export async function opts(app: App, src: OptionSource | undefined): Promise<Options> {
  if (!src) return {};
  return typeof src === 'function' ? src(app) : src;
}

const writable = (app: App, r: Resource) => app.can(r.writeModule ?? r.module);

function scopeOf(app: App, r: Resource) {
  if (r.scopeSql) return r.scopeSql(app);
  if (!r.hasEntity) return { sql: '1=1', params: [] };
  return app.access.scope('t', { hasBranch: r.hasBranch, headOffice: r.headOffice });
}

/** Fetch one record the user is allowed to see, or null */
export async function findScoped(app: App, r: Resource, id: number | string) {
  const s = scopeOf(app, r);
  return app.db.first(`SELECT t.* ${r.select ?? ''} FROM ${r.table} t ${r.joins ?? ''} WHERE t.id = ? AND ${s.sql}`, Number(id), ...s.params);
}

/* ======================= LIST ======================= */

export async function listPage(app: App, r: Resource) {
  const q = new URL(app.c!.req.url).searchParams;
  const s = scopeOf(app, r);
  const where = [s.sql];
  const params: any[] = [...s.params];
  const term = (q.get('q') ?? '').trim();
  if (term && r.search?.length) {
    where.push(`(${r.search.map((c) => `${c} LIKE ?`).join(' OR ')})`);
    params.push(...r.search.map(() => `%${term}%`));
  }
  for (const name of Object.keys(r.filters ?? {})) {
    const v = q.get(name);
    if (v) {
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
  const total = (await app.db.value<number>(`SELECT COUNT(*) ${base}`, ...params)) ?? 0;
  const rows = await app.db.all(`SELECT t.* ${r.select ?? ''} ${base} ORDER BY ${r.orderBy} LIMIT ? OFFSET ?`, ...params, csv ? 20000 : per, csv ? 0 : (pageNo - 1) * per);

  if (csv) return csvResponse(app, r, rows);

  const filters: [string, string, Options][] = [];
  for (const [name, [lbl, src]] of Object.entries(r.filters ?? {})) filters.push([name, lbl, await opts(app, src)]);
  const cells: Child[][] = [];
  for (const row of rows) {
    const line: Child[] = [];
    for (const col of r.columns) line.push(col.render ? await col.render(row, app) : cellText(row[col.key]));
    cells.push(line);
  }
  const pages = Math.ceil(total / per);
  const qs = (p: number) => {
    const n = new URLSearchParams(q);
    n.set('page', String(p));
    return `?${n}`;
  };
  const exportQs = new URLSearchParams(q);
  exportQs.set('export', 'csv');

  return page(app, r.title, (
    <>
      <div class="mb-5 flex flex-wrap items-center gap-3">
        <h1 class="text-xl font-semibold text-slate-800">{r.title}</h1>
        <span class="text-sm text-slate-500">{total.toLocaleString('en-IN')} records</span>
        <div class="ml-auto flex gap-2">
          <a href={`?${exportQs}`} class="btn btn-g"><i data-lucide="download"></i>CSV</a>
          {r.canCreate && writable(app, r) ? <a href={`/m/${r.slug}/new`} class="btn btn-p"><i data-lucide="plus"></i>New {r.singular.toLowerCase()}</a> : null}
        </div>
      </div>
      <form class="card mb-4 flex flex-wrap items-end gap-3 p-3">
        {r.search?.length ? <div class="min-w-[220px] flex-1"><label class="text-xs text-slate-500">Search</label><input name="q" value={term} class="inp" placeholder="Name, phone, code…" /></div> : null}
        {filters.map(([name, lbl, o]) => (
          <div><label class="text-xs text-slate-500">{lbl}</label>
            <select name={name} class="inp"><option value="">All</option>{Object.entries(o).map(([k, v]) => <option value={k} selected={q.get(name) === k}>{v}</option>)}</select></div>
        ))}
        {r.hasBranch && r.hasEntity && app.access.branches.length > 1 ? (
          <div><label class="text-xs text-slate-500">Branch</label>
            <select name="branch" class="inp"><option value="">All</option>{app.access.branches.map((b) => <option value={b.id} selected={q.get('branch') === String(b.id)}>{b.entity_code} · {b.name}</option>)}</select></div>
        ) : null}
        <button class="btn btn-g"><i data-lucide="search"></i>Apply</button>
        {[...q.keys()].length ? <a href={`/m/${r.slug}`} class="text-sm text-slate-500 underline">Reset</a> : null}
      </form>
      <div class="card overflow-x-auto">
        <table class="tbl w-full">
          <thead><tr>{r.columns.map((c) => <th>{c.label}</th>)}<th></th></tr></thead>
          <tbody>
            {rows.length ? rows.map((row, i) => (
              <tr class="hover:bg-slate-50">{cells[i].map((c) => <td>{c}</td>)}<td class="whitespace-nowrap text-right"><a href={`/m/${r.slug}/${row.id}`} class="text-sm text-teal-700 hover:underline">Open →</a></td></tr>
            )) : <tr><td colspan={99} class="py-10 text-center text-slate-500">No records yet.</td></tr>}
          </tbody>
        </table>
      </div>
      {pages > 1 ? (
        <div class="mt-4 flex items-center gap-2 text-sm">
          {pageNo > 1 ? <a class="btn btn-g" href={qs(pageNo - 1)}>← Prev</a> : null}
          <span class="text-slate-500">Page {pageNo} of {pages}</span>
          {pageNo < pages ? <a class="btn btn-g" href={qs(pageNo + 1)}>Next →</a> : null}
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
  const lines = [r.columns.map((c) => esc(c.label)).join(',')];
  for (const row of rows) {
    const vals: string[] = [];
    for (const c of r.columns) {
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
  if (f.type === 'datetime') v = values ? v : utcToIstLocal(v);
  return v;
}

async function FieldInput({ app, f, record, values, errors }: { app: App; f: Field; record: any; values: Record<string, any> | null; errors: Record<string, string> }) {
  if (f.type === 'section') return <div class="mt-2 border-b pb-1 text-xs font-semibold uppercase tracking-wider text-teal-700 sm:col-span-2">{f.label}</div>;
  const v = fieldValue(f, record, values);
  const err = errors[f.name];
  const lbl = f.type !== 'bool' ? <label class="mb-1 block text-sm font-medium text-slate-700">{f.label} {f.required ? <span class="text-rose-500">*</span> : null}</label> : null;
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
          {Object.entries(o).map(([k, l]) => <option value={k} selected={String(v ?? '') === k}>{l}</option>)}
        </select>
      );
      break;
    }
    case 'multiselect': {
      const o = await opts(app, f.options);
      const sel = values ? ([] as string[]).concat(values[f.name] ?? []) : (f.selected && record?.id ? await f.selected(app, record) : []);
      input = <><select name={f.name} multiple size={5} class="inp">{Object.entries(o).map(([k, l]) => <option value={k} selected={sel.includes(k)}>{l}</option>)}</select><p class="mt-1 text-xs text-slate-500">Ctrl/⌘-click to choose several.</p></>;
      break;
    }
    case 'bool':
      input = <label class="mt-6 flex items-center gap-2 text-sm"><input type="checkbox" name={f.name} value="1" checked={!!Number(v ?? 0) || v === 'on'} class="h-4 w-4" /> {f.label}</label>;
      break;
    case 'file': {
      const url = record?.[f.name] ? await app.fileUrl(record[f.name]) : null;
      input = <><input type="file" name={f.name} class="inp" accept={f.media === 'video' ? 'video/mp4,video/webm' : f.media === 'any' ? 'image/*,video/mp4,video/webm,application/pdf' : f.imageOnly || f.media === 'image' ? 'image/*' : 'application/pdf,image/*'} />{f.media && record?.[f.name] ? <label class="mt-1 flex items-center gap-1.5 text-xs text-slate-500"><input type="checkbox" name={`${f.name}__clear`} value="1" /> Remove current file</label> : null}{url ? <a href={url} target="_blank" class="mt-1 inline-block text-xs text-teal-700 underline">View current file</a> : null}</>;
      break;
    }
    default:
      input = (
        <input type={f.type === 'datetime' ? 'datetime-local' : f.type} name={f.name} value={v ?? ''} class="inp" required={f.required} readonly={f.readonly}
          step={f.type === 'number' ? (f.integer ? '1' : 'any') : undefined} placeholder={f.placeholder} />
      );
  }
  return (
    <div class={f.wide ? 'sm:col-span-2' : ''}>
      {lbl}{input}
      {f.help ? <p class="mt-1 text-xs text-slate-500">{f.help}</p> : null}
      {err ? <p class="mt-1 text-xs text-rose-600">{err}</p> : null}
    </div>
  );
}

export async function formPage(app: App, r: Resource, record: any | null, values: Record<string, any> | null = null, errors: Record<string, string> = {}, status = 200) {
  const editing = !!record?.id;
  const prefill = editing ? record : Object.fromEntries(new URL(app.c!.req.url).searchParams);
  const fields = r.fields(app, editing ? record : null).filter((f) => !(editing && f.createOnly));
  const kind = r.entityKind;
  const branches = app.access.branches.filter((b) => !kind || b.entity_kind === kind);
  const entities = app.access.entities.filter((e) => !kind || e.kind === kind);
  const d = app.access.defaults(kind);
  const own = values ?? record ?? {};
  const general = Object.values(errors).length && !fields.some((f) => errors[f.name]) ? Object.values(errors) : [];
  const inputs: Child[] = [];
  for (const f of fields) inputs.push(await FieldInput({ app, f, record: prefill, values, errors }));

  return page(app, `${editing ? 'Edit' : 'New'} ${r.singular}`, (
    <>
      <div class="mb-5 flex items-center gap-3">
        <a href={editing ? `/m/${r.slug}/${record.id}` : `/m/${r.slug}`} class="btn btn-g !p-2"><i data-lucide="arrow-left"></i></a>
        <h1 class="text-xl font-semibold text-slate-800">{editing ? `Edit ${r.singular} · ${r.display?.(record) ?? '#' + record.id}` : `New ${r.singular.toLowerCase()}`}</h1>
      </div>
      {Object.keys(errors).length ? <div class="mb-4 max-w-4xl rounded-lg border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800">Please fix the highlighted fields.{general.length ? <ul class="mt-1 list-disc pl-4">{general.map((e) => <li>{e}</li>)}</ul> : null}</div> : null}
      <form method="post" enctype="multipart/form-data" action={editing ? `/m/${r.slug}/${record.id}` : `/m/${r.slug}`} class="card max-w-4xl p-5">
        <div class="grid gap-4 sm:grid-cols-2">
          {r.hasEntity && r.hasBranch ? (
            <div><label class="mb-1 block text-sm font-medium text-slate-700">Branch <span class="text-rose-500">*</span></label>
              <select name="branch_id" class="inp" required>{branches.map((b) => <option value={b.id} selected={Number(own.branch_id ?? prefill.branch_id ?? d.branch_id) === b.id}>{b.entity_name} · {b.name}</option>)}</select>
              {errors.branch_id ? <p class="mt-1 text-xs text-rose-600">{errors.branch_id}</p> : null}</div>
          ) : r.hasEntity ? (
            <div><label class="mb-1 block text-sm font-medium text-slate-700">Entity <span class="text-rose-500">*</span></label>
              <select name="entity_id" class="inp" required>{entities.map((e) => <option value={e.id} selected={Number(own.entity_id ?? prefill.entity_id ?? d.entity_id) === e.id}>{e.name}</option>)}</select></div>
          ) : null}
          {inputs}
        </div>
        <div class="mt-6 flex gap-2 border-t pt-4">
          <button class="btn btn-p"><i data-lucide="save"></i>Save</button>
          <a href={editing ? `/m/${r.slug}/${record.id}` : `/m/${r.slug}`} class="btn btn-g">Cancel</a>
        </div>
      </form>
    </>
  ), { status });
}

/* ======================= SAVE ======================= */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function save(app: App, r: Resource, record: any | null, form: FormData) {
  const creating = !record;
  const fields = r.fields(app, record).filter((f) => f.type !== 'section' && !(record && f.createOnly) && !f.readonly);
  const errors: Record<string, string> = {};
  const values: Record<string, any> = {};
  const data: Record<string, any> = {};

  for (const f of fields) {
    if (f.type === 'multiselect') {
      values[f.name] = form.getAll(f.name).map(String);
      continue;
    }
    if (f.type === 'file') continue;
    let v: any = form.get(f.name);
    v = typeof v === 'string' ? v.trim() : v;
    values[f.name] = v;
    if (f.type === 'bool') {
      data[f.name] = v ? 1 : 0;
      continue;
    }
    if (v === null || v === '') {
      if (f.required) errors[f.name] = `${f.label} is required.`;
      v = f.default !== undefined && f.default !== null && f.default !== '' ? f.default : null;
    } else if (f.type === 'number') {
      const n = Number(v);
      if (!Number.isFinite(n)) errors[f.name] = `${f.label} must be a number.`;
      else if (f.integer && !Number.isInteger(n)) errors[f.name] = `${f.label} must be a whole number.`;
      else if (f.min !== undefined && n < f.min) errors[f.name] = `${f.label} must be at least ${f.min}.`;
      else if (f.max !== undefined && n > f.max) errors[f.name] = `${f.label} must be at most ${f.max}.`;
      v = n;
    } else if (f.type === 'date') {
      if (!DATE_RE.test(v)) errors[f.name] = `${f.label} must be a date.`;
    } else if (f.type === 'datetime') {
      v = istLocalToUtc(v);
      if (!v) errors[f.name] = `${f.label} must be a date and time.`;
    } else if (f.type === 'email') {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) errors[f.name] = `${f.label} must be a valid email.`;
      v = v.toLowerCase();
    } else if (f.type === 'select') {
      const o = await opts(app, f.options);
      if (!(v in o)) errors[f.name] = `Choose a valid ${f.label.toLowerCase()}.`;
    } else if (f.maxLength && String(v).length > f.maxLength) {
      errors[f.name] = `${f.label} is too long.`;
    }
    if (f.unique && v !== null && !errors[f.name]) {
      const dup = await app.db.value(`SELECT id FROM ${r.table} WHERE ${f.name} = ? AND id != ?`, v, record?.id ?? 0);
      if (dup) errors[f.name] = `This ${f.label.toLowerCase()} is already used.`;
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
      if (!b) errors.branch_id = 'Choose a branch you have access to.';
      else {
        data.branch_id = b.id;
        data.entity_id = b.entity_id;
      }
    } else {
      const eid = Number(form.get('entity_id'));
      values.entity_id = eid;
      if (!app.access.entities.some((e) => e.id === eid && (!kind || e.kind === kind))) errors.entity_id = 'Choose an entity you have access to.';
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

/* ======================= SHOW ======================= */

export async function showPage(app: App, r: Resource, row: any) {
  const fields = r.fields(app, row).filter((f) => f.type !== 'section' && !f.virtual && f.type !== 'multiselect');
  const items: Child[] = [];
  for (const f of fields) {
    const v = row[f.name];
    let shown: Child = v === null || v === undefined || v === '' ? '—' : String(v);
    if (f.type === 'file') {
      const url = v ? await app.fileUrl(v) : null;
      shown = url ? <a class="text-teal-700 underline" target="_blank" href={url}>Open file</a> : '—';
    } else if (f.type === 'select' && v !== null && v !== undefined) shown = (await opts(app, f.options))[v] ?? String(v);
    else if (f.type === 'bool') shown = Number(v) ? 'Yes' : 'No';
    else if (f.type === 'date') shown = dmy(v);
    else if (f.type === 'datetime') shown = dmy(v, true);
    items.push(<div class={f.wide ? 'sm:col-span-2 lg:col-span-3' : ''}><dt class="text-xs text-slate-500">{f.label}</dt><dd class="whitespace-pre-line text-sm text-slate-800">{shown}</dd></div>);
  }
  const actions = (await r.actions?.(app, row)) ?? [];
  const entity = r.hasEntity ? app.access.entities.find((e) => e.id === row.entity_id) : null;
  const branch = r.hasBranch ? app.access.branchById(row.branch_id) : null;
  const panels = r.panels ? await r.panels(app, row) : null;
  const btn = (s?: string) => ({ p: 'btn-p', d: 'btn-d' } as Record<string, string>)[s ?? ''] ?? 'btn-g';

  return page(app, `${r.singular} · ${r.display?.(row) ?? row.id}`, (
    <>
      <div class="mb-5 flex flex-wrap items-center gap-3">
        <a href={`/m/${r.slug}`} class="btn btn-g !p-2"><i data-lucide="arrow-left"></i></a>
        <div><div class="text-xs uppercase tracking-wider text-slate-500">{r.singular}</div><h1 class="text-xl font-semibold text-slate-800">{r.display?.(row) ?? `#${row.id}`}</h1></div>
        <div class="ml-auto flex flex-wrap gap-2">
          {actions.map((a) => a.post ? (
            <form method="post" action={a.href} onsubmit={a.confirm ? `return confirm(${JSON.stringify(a.confirm)})` : undefined}><button class={`btn ${btn(a.style)}`}>{a.label}</button></form>
          ) : <a href={a.href} target={a.blank ? '_blank' : undefined} class={`btn ${btn(a.style)}`}>{a.label}</a>)}
          {r.canEdit && writable(app, r) ? <a href={`/m/${r.slug}/${row.id}/edit`} class="btn btn-g"><i data-lucide="pencil"></i>Edit</a> : null}
          {r.canDelete && writable(app, r) ? <form method="post" action={`/m/${r.slug}/${row.id}/delete`} onsubmit="return confirm('Delete this record?')"><button class="btn btn-d"><i data-lucide="trash-2"></i></button></form> : null}
        </div>
      </div>
      <div class="card p-5">
        <dl class="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
          {entity ? <div><dt class="text-xs text-slate-500">Entity / branch</dt><dd class="text-sm font-medium">{entity.name}{branch ? ` · ${branch.name}` : ''}</dd></div> : null}
          {r.codeField ? <div><dt class="text-xs text-slate-500">Code</dt><dd class="font-mono text-sm">{row[r.codeField]}</dd></div> : null}
          {items}
          <div><dt class="text-xs text-slate-500">Last updated</dt><dd class="text-sm">{dmy(row.updated_at, true)}</dd></div>
        </dl>
      </div>
      {panels ? <div class="mt-5">{panels}</div> : null}
    </>
  ));
}
