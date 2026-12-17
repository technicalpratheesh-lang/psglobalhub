// Owner tools: nurse matching, profit by duty, risk checks, staff documents, backups, Tally / GST exports.
import { router, need, role, form, str, notFound } from './_shared';
import { page } from '../lib/render';
import { UserError } from '../lib/app';
import { REGISTRY } from '../crud/registry';
import { findScoped } from '../crud/engine';
import { SERVICE_TYPES, STAFF_DOC_TYPES } from '../lib/config';
import { addDays, addMonths, dmy, inr, label, monthStart, today } from '../lib/util';
import { Badge, Empty } from '../views/ui';
import { rank, type Target } from '../services/matching';
import { dutyProfit, groupBy } from '../services/profit';
import { runChecks } from '../services/risk';
import { docLabel, expiring, missing } from '../services/documents';
import { expiryTone } from '../views/staffdocs';
import { BACKUP_PREFIX, listBackups, runBackup } from '../services/backup';
import { recentBackup, resetCounts, resetEntity } from '../services/reset';
import { dayBookCsv, gstCsv, tallyXml } from '../services/exports';
import { t } from '../i18n';
import { NON_PL_CATEGORIES } from '../lib/config';
import { MENU, kindOf, tabOn } from '../lib/menu';
import { ROLES } from '../lib/config';
import { TEST_PASSWORD, createTestUsers, listTestUsers, removeTestUsers, testEntries } from '../services/testusers';
import { accountBalances } from '../services/ledger';

const r = router();
const isDate = (v?: string) => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v);
const range = (c: any, def: [string, string]): [string, string] => [isDate(c.req.query('from')) ? c.req.query('from') : def[0], isDate(c.req.query('to')) ? c.req.query('to') : def[1]];
const RangeForm = ({ from, to, extra }: { from: string; to: string; extra?: any }) => (
  <form class="ml-auto flex flex-wrap items-end gap-2">
    {extra}
    <div><label class="text-xs text-slate-500">From</label><input type="date" name="from" value={from} class="inp" /></div>
    <div><label class="text-xs text-slate-500">To</label><input type="date" name="to" value={to} class="inp" /></div>
    <button class="btn btn-g">Show</button>
  </form>
);
const TONE: Record<string, string> = { red: 'bg-rose-50 text-rose-700 ring-rose-200', amber: 'bg-amber-50 text-amber-700 ring-amber-200', green: 'bg-emerald-50 text-emerald-700 ring-emerald-200', slate: 'bg-slate-100 text-slate-600 ring-slate-200' };
const Pill = ({ tone, children }: { tone: string; children: any }) => <span class={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ${TONE[tone] ?? TONE.slate}`}>{children}</span>;

/* ======================= Find a nurse ======================= */
r.get('/match', need('care'), async (c) => {
  const app = c.get('app');
  const q = c.req.query();
  let target: Target | null = null;
  let heading = 'Find a nurse';
  let sub = '';
  let assign = (sid: number) => `/m/duties/new?staff_member_id=${sid}`;
  let back: string | null = null;
  if (q.duty_id) {
    const d = await findScoped(app, REGISTRY.duties, q.duty_id);
    if (!d) throw notFound();
    const cl = await app.db.find('clients', d.client_id);
    target = { entity_id: d.entity_id, branch_id: d.branch_id, lat: cl.lat, lng: cl.lng, area: cl.location ?? cl.address, district: null, service_type: d.service_type ?? cl.service_type, pref_gender: cl.pref_gender, pref_language: cl.pref_language, condition: cl.condition, exclude: d.staff_member_id };
    heading = `Replacement for ${d.staff_name}`;
    sub = `${d.duty_code} · ${cl.name}${cl.patient_name ? ' · patient ' + cl.patient_name : ''}`;
    const carry = new URLSearchParams({ client_id: String(d.client_id), replaces_id: String(d.id), client_rate: String(d.client_rate), staff_rate: String(d.staff_rate), shift: d.shift, cycle_days: String(d.cycle_days), billing_mode: d.billing_mode, auto_renew: String(d.auto_renew), ...(d.plan_name ? { plan_name: d.plan_name } : {}), ...(d.plan_amount ? { plan_amount: String(d.plan_amount) } : {}) });
    assign = (sid) => `/m/duties/new?${carry}&staff_member_id=${sid}`;
    back = `/m/duties/${d.id}`;
  } else if (q.client_id) {
    const cl = await findScoped(app, REGISTRY.clients, q.client_id);
    if (!cl) throw notFound();
    target = { entity_id: cl.entity_id, branch_id: cl.branch_id, lat: cl.lat, lng: cl.lng, area: cl.location ?? cl.address, district: null, service_type: cl.service_type, pref_gender: cl.pref_gender, pref_language: cl.pref_language, condition: cl.condition };
    heading = `Nurses for ${cl.name}`;
    sub = [cl.patient_name ? `patient ${cl.patient_name}` : null, cl.location, cl.condition].filter(Boolean).join(' · ');
    assign = (sid) => `/m/duties/new?client_id=${cl.id}&staff_member_id=${sid}`;
    back = `/m/clients/${cl.id}`;
  } else if (q.enquiry_id) {
    const e = await findScoped(app, REGISTRY.enquiries, q.enquiry_id);
    if (!e) throw notFound();
    target = { entity_id: e.entity_id, branch_id: e.branch_id, area: e.location, district: null, service_type: e.service_type, condition: e.notes };
    heading = `Nurses for enquiry ${e.name}`;
    sub = [e.location, SERVICE_TYPES[e.service_type] ?? null].filter(Boolean).join(' · ');
    assign = () => '';
    back = `/m/enquiries/${e.id}`;
  }
  // the form lets the office adjust the search without editing the client
  const entityId = Number(q.entity_id) || target?.entity_id || app.access.entities.find((x) => x.kind !== 'academy')?.id;
  if (!entityId || !app.access.entities.some((x) => x.id === entityId)) throw notFound();
  const tg: Target = { ...(target ?? { entity_id: entityId }), entity_id: entityId };
  if (q.area !== undefined) tg.area = q.area || null;
  if (q.service_type !== undefined) tg.service_type = q.service_type || null;
  if (q.pref_gender !== undefined) tg.pref_gender = q.pref_gender || null;
  if (q.pref_language !== undefined) tg.pref_language = q.pref_language || null;
  if (q.need !== undefined) tg.condition = q.need || null;
  const busy = q.busy === '1';
  const list = await rank(app, tg, { includeBusy: busy, limit: 40 });
  const keep = Object.entries({ duty_id: q.duty_id, client_id: q.client_id, enquiry_id: q.enquiry_id }).filter(([, v]) => v);

  return page(app, 'Find a nurse', (
    <>
      <div class="mb-4 flex flex-wrap items-start gap-3">
        {back ? <a href={back} class="btn btn-g !p-2" aria-label="Back"><i data-lucide="arrow-left"></i></a> : null}
        <div><h1 class="text-xl font-semibold">{heading}</h1>{sub ? <p class="text-sm text-slate-500">{sub}</p> : null}</div>
      </div>
      <form class="card mb-4 grid gap-2 p-4 sm:grid-cols-2 lg:grid-cols-6">
        {keep.map(([k, v]) => <input type="hidden" name={k} value={v} />)}
        {target ? <input type="hidden" name="entity_id" value={entityId} /> : (
          <select name="entity_id" class="inp">{app.access.entities.filter((x) => x.kind !== 'academy').map((x) => <option value={x.id} selected={x.id === entityId}>{x.name}</option>)}</select>
        )}
        <input name="area" class="inp" value={tg.area ?? ''} placeholder="Area / district" />
        <select name="service_type" class="inp"><option value="">Any service</option>{Object.entries(SERVICE_TYPES).map(([k, v]) => <option value={k} selected={tg.service_type === k}>{v}</option>)}</select>
        <select name="pref_gender" class="inp"><option value="">Any gender</option><option value="female" selected={tg.pref_gender === 'female'}>Female nurse</option><option value="male" selected={tg.pref_gender === 'male'}>Male nurse</option></select>
        <input name="pref_language" class="inp" value={tg.pref_language ?? ''} placeholder="Language" />
        <input name="need" class="inp" value={tg.condition ?? ''} placeholder="Care needs (e.g. Ryles tube, bed sore)" />
        <label class="flex items-center gap-2 text-sm sm:col-span-2 lg:col-span-3"><input type="checkbox" name="busy" value="1" checked={busy} /> Also show nurses on duty or on leave</label>
        <button class="btn btn-p sm:col-span-2 lg:col-span-3"><i data-lucide="search"></i>Search</button>
      </form>
      {tg.lat == null ? <p class="mb-3 text-xs text-amber-700">Tip: add the client's map location (latitude/longitude) and the nurses' home location for distance-based matching. Until then, area names are compared.</p> : null}
      <div class="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {list.length ? list.map((m, i) => (
          <div data-qf-item class={`card min-w-0 p-4 ${!m.available ? 'opacity-70' : ''}`}>
            <div class="flex items-start gap-3">
              <div class={`grid h-12 w-12 shrink-0 place-items-center rounded-full text-lg font-bold ${m.score >= 70 ? 'bg-emerald-100 text-emerald-700' : m.score >= 45 ? 'bg-amber-100 text-amber-700' : 'bg-slate-100 text-slate-600'}`}>{m.score}</div>
              <div class="min-w-0 flex-1">
                <a href={`/m/staff/${m.staff.id}`} class="font-semibold hover:text-teal-700">{i === 0 && m.available ? '★ ' : ''}{m.staff.name}</a>
                <div class="text-xs text-slate-500">{m.staff.staff_code} · {m.staff.designation}{m.staff.grade ? ' · ' + m.staff.grade : ''} · {label(m.staff.gender)}</div>
                <div class="text-xs text-slate-500">{m.staff.phone} · {m.staff.home_area ?? m.staff.district ?? '—'}</div>
              </div>
              <Badge v={m.staff.status} />
            </div>
            <div class="mt-3 flex flex-wrap gap-1">{m.reasons.map((x) => <Pill tone="green">{x}</Pill>)}{m.warnings.map((x) => <Pill tone="amber">{x}</Pill>)}</div>
            <div class="mt-3 flex gap-2">
              {assign(m.staff.id) && m.available ? <a href={assign(m.staff.id)} class="btn btn-p flex-1"><i data-lucide="user-check"></i>Assign</a> : null}
              <a href={`tel:${m.staff.phone}`} class="btn btn-g"><i data-lucide="phone"></i></a>
              {m.staff.phone ? <a target="_blank" href={`https://wa.me/91${String(m.staff.phone).replace(/\D/g, '').slice(-10)}`} class="btn btn-g"><i data-lucide="message-circle"></i></a> : null}
            </div>
          </div>
        )) : <div class="card p-8 text-center text-slate-500 md:col-span-2 xl:col-span-3">No available nurses in this entity. Tick "Also show nurses on duty" to see everyone.</div>}
      </div>
      <p class="mt-4 text-xs text-slate-500">Score out of 100: distance 30, service 15, care skills 10, gender preference 15, language 10, reviews 15, grade/experience 5. Unverified staff or an expired police clearance lose 10 points.</p>
    </>
  ));
});

/* ======================= Profit by duty ======================= */
r.get('/reports/profit', need('reports'), async (c) => {
  const app = c.get('app');
  const [from, to] = range(c, [monthStart(), today()]);
  const by = ['client', 'staff', 'branch', 'service'].includes(c.req.query('by') ?? '') ? c.req.query('by')! : 'duty';
  const rows = await dutyProfit(app, from, to);
  const tot = rows.reduce((a, x) => ({ rev: a.rev + x.revenue, cost: a.cost + x.cost, m: a.m + x.margin }), { rev: 0, cost: 0, m: 0 });
  const flagged = rows.filter((x) => x.flags.length);
  const groups = by === 'duty' ? null : groupBy(rows,
    (x) => String(by === 'client' ? x.duty.client_id : by === 'staff' ? x.duty.staff_member_id : by === 'branch' ? x.duty.branch_id : x.duty.service_type ?? '-'),
    (x) => by === 'client' ? x.duty.client_name : by === 'staff' ? x.duty.staff_name : by === 'branch' ? `${x.duty.entity_code} · ${x.duty.branch_name ?? '—'}` : SERVICE_TYPES[x.duty.service_type] ?? label(x.duty.service_type) ?? '—');
  const sorted = [...rows].sort((a, b) => b.flags.length - a.flags.length || a.margin - b.margin);
  const qs = (b: string) => `?from=${from}&to=${to}&by=${b}`;
  const pct = tot.rev > 0 ? Math.round((tot.m / tot.rev) * 1000) / 10 : null;
  return page(app, 'Profit by duty', (
    <>
      <div class="mb-5 flex flex-wrap items-end gap-3">
        <div><h1 class="text-xl font-semibold">Profit by duty</h1><p class="text-sm text-slate-500">Earned in the period from attendance × agreed rates (fixed plans: the plan amount). Before office costs.</p></div>
        <RangeForm from={from} to={to} extra={<input type="hidden" name="by" value={by} />} />
      </div>
      <div class="grid gap-3 sm:grid-cols-4">
        <div class="card kpi p-4"><div class="text-xs text-slate-500">Earned from clients</div><div class="text-2xl font-semibold text-emerald-700">{inr(tot.rev)}</div></div>
        <div class="card kpi p-4"><div class="text-xs text-slate-500">Nurse pay</div><div class="text-2xl font-semibold text-rose-700">{inr(tot.cost)}</div></div>
        <div class="card kpi p-4"><div class="text-xs text-slate-500">Margin</div><div class="text-2xl font-semibold">{inr(tot.m)}</div><div class="text-xs text-slate-500">{pct ?? '—'}% of earnings</div></div>
        <div class="card kpi p-4"><div class="text-xs text-slate-500">Duties needing attention</div><div class={`text-2xl font-semibold ${flagged.length ? 'text-amber-600' : ''}`}>{flagged.length}</div><div class="text-xs text-slate-500">of {rows.length} duties</div></div>
      </div>
      <div class="my-4 flex flex-wrap gap-2">
        {[['duty', 'By duty'], ['client', 'By client'], ['staff', 'By nurse'], ['branch', 'By branch'], ['service', 'By service']].map(([k, l]) => <a href={qs(k)} class={`chip ${by === k ? 'on' : ''}`}>{l}</a>)}
      </div>
      <div class="card overflow-x-auto">
        {groups ? (
          <table class="tbl tbl-cards w-full"><thead><tr><th>{by === 'staff' ? 'Nurse' : label(by)}</th><th class="text-right">Duties</th><th class="text-right">Days worked</th><th class="text-right">Earned</th><th class="text-right">Nurse pay</th><th class="text-right">Margin</th><th class="text-right">%</th><th>Flags</th></tr></thead><tbody>
            {groups.length ? groups.map((g) => (
              <tr><td data-label={label(by)} class="font-medium">{g.label}</td><td data-label="Duties" class="text-right">{g.duties}</td><td data-label="Days worked" class="text-right">{g.worked}</td>
                <td data-label="Earned" class="text-right">{inr(g.revenue)}</td><td data-label="Nurse pay" class="text-right">{inr(g.cost)}</td>
                <td data-label="Margin" class={`text-right font-semibold ${g.margin < 0 ? 'text-rose-600' : ''}`}>{inr(g.margin)}</td><td data-label="%" class="text-right">{g.pct ?? '—'}</td>
                <td data-label="Flags">{g.flagged ? <Pill tone="amber">{g.flagged} flagged</Pill> : '—'}</td></tr>
            )) : <Empty cols={8} text="No duties in this period." />}
          </tbody></table>
        ) : (
          <table class="tbl tbl-cards w-full"><thead><tr><th>Duty</th><th>Client · nurse</th><th class="text-right">Days</th><th class="text-right">Earned</th><th class="text-right">Nurse pay</th><th class="text-right">Margin</th><th>Flags</th></tr></thead><tbody>
            {sorted.length ? sorted.map((x) => (
              <tr class="cursor-pointer" onclick={`location.href='/m/duties/${x.duty.id}'`}>
                <td data-label="Duty"><a class="text-teal-700" href={`/m/duties/${x.duty.id}`}>{x.duty.duty_code}</a><div class="text-xs text-slate-500">{x.duty.billing_mode === 'fixed' ? `fixed ${inr(x.duty.plan_amount)}` : `${inr(x.duty.client_rate)} / ${inr(x.duty.staff_rate)} per day`}</div></td>
                <td data-label="Client · nurse">{x.duty.client_name}<div class="text-xs text-slate-500">{x.duty.staff_name} · {x.duty.branch_name ?? ''}</div></td>
                <td data-label="Days" class="text-right">{x.worked}</td><td data-label="Earned" class="text-right">{inr(x.revenue)}</td><td data-label="Nurse pay" class="text-right">{inr(x.cost)}</td>
                <td data-label="Margin" class={`text-right font-semibold ${x.margin < 0 ? 'text-rose-600' : ''}`}>{inr(x.margin)}<div class="text-xs font-normal text-slate-500">{x.pct ?? '—'}%</div></td>
                <td data-label="Flags"><div class="flex flex-wrap gap-1">{x.flags.length ? x.flags.map(([tone, txt]) => <Pill tone={tone}>{txt}</Pill>) : <span class="text-xs text-slate-400">—</span>}</div></td>
              </tr>
            )) : <Empty cols={7} text="No duties in this period." />}
          </tbody></table>
        )}
      </div>
    </>
  ));
});

/* ======================= Risk & fraud checks ======================= */
r.get('/risk', need('reports'), async (c) => {
  const app = c.get('app');
  const [from, to] = range(c, [addDays(today(), -30), today()]);
  const checks = await runChecks(app, from, to);
  const hits = checks.filter((x) => x.total);
  return page(app, 'Risk & fraud checks', (
    <>
      <div class="mb-5 flex flex-wrap items-end gap-3">
        <div><h1 class="text-xl font-semibold">Risk &amp; fraud checks</h1><p class="text-sm text-slate-500">{hits.length ? `${hits.length} of ${checks.length} checks found something to verify` : `All ${checks.length} checks are clear`} · a hit is a reason to look, not proof of wrongdoing</p></div>
        <RangeForm from={from} to={to} />
      </div>
      <div class="grid gap-4 xl:grid-cols-2">
        {[...checks].sort((a, b) => Number(!!b.total) - Number(!!a.total) || (a.level === 'red' ? -1 : 1)).map((k) => (
          <details class="card group" open={!!k.total && k.level === 'red' ? true : undefined}>
            <summary class="flex cursor-pointer list-none items-start gap-3 p-4">
              <span class={`mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg ${!k.total ? 'bg-emerald-50 text-emerald-600' : k.level === 'red' ? 'bg-rose-50 text-rose-600' : 'bg-amber-50 text-amber-600'}`}><i data-lucide={!k.total ? 'shield-check' : 'shield-alert'} class="h-4 w-4"></i></span>
              <div class="flex-1"><div class="font-semibold">{t(k.title)}</div><div class="text-xs text-slate-500">{t(k.why)}</div></div>
              <span class={`rounded-full px-2.5 py-0.5 text-sm font-semibold ${!k.total ? 'bg-emerald-50 text-emerald-700' : k.level === 'red' ? 'bg-rose-100 text-rose-700' : 'bg-amber-100 text-amber-700'}`}>{k.total || '✓'}</span>
            </summary>
            {k.rows.length ? <ul class="divide-y border-t border-slate-100">{k.rows.map((x) => <li><a href={x.url} class="block px-4 py-2 text-sm hover:bg-slate-50"><div class="font-medium">{x.text}</div>{x.sub ? <div class="truncate text-xs text-slate-500">{x.sub}</div> : null}</a></li>)}</ul> : null}
          </details>
        ))}
      </div>
    </>
  ));
});

/* ======================= Staff documents ======================= */
r.get('/staff-documents', need('care'), async (c) => {
  const app = c.get('app');
  const s = app.access.scope('s');
  const tab = ['expiring', 'missing'].includes(c.req.query('tab') ?? '') ? c.req.query('tab')! : 'expiring';
  const soon = await expiring(app, 30, s);
  const lack = await missing(app, s);
  const expired = soon.filter((d) => d.expires_on < today());
  return page(app, 'Staff documents', (
    <>
      <div class="mb-5"><h1 class="text-xl font-semibold">Staff documents</h1>
        <p class="text-sm text-slate-500">{expired.length} expired · {soon.length - expired.length} expiring in 30 days · {lack.length} working staff missing a required document. Alerts go out 30 and 7 days before expiry.</p></div>
      <div class="mb-4 flex gap-2"><a href="?tab=expiring" class={`chip ${tab === 'expiring' ? 'on' : ''}`}>Expired / expiring <b>{soon.length}</b></a><a href="?tab=missing" class={`chip ${tab === 'missing' ? 'on' : ''}`}>Missing documents <b>{lack.length}</b></a></div>
      <div class="card overflow-x-auto">
        {tab === 'expiring' ? (
          <table class="tbl tbl-cards w-full"><thead><tr><th>Staff</th><th>Document</th><th>Expires</th><th>Status</th><th>Duty</th></tr></thead><tbody>
            {soon.length ? soon.map((d) => {
              const [tone, txt] = expiryTone(d.expires_on);
              return <tr class="cursor-pointer" onclick={`location.href='/m/staff/${d.staff_member_id}'`}><td data-label="Staff"><a class="text-teal-700" href={`/m/staff/${d.staff_member_id}`}>{d.staff_name}</a><div class="text-xs text-slate-500">{d.staff_code} · {d.staff_phone}</div></td>
                <td data-label="Document">{t(docLabel(d.doc_type))}{d.reference ? <div class="text-xs text-slate-500">{d.reference}</div> : null}</td><td data-label="Expires">{dmy(d.expires_on)}</td>
                <td data-label="Status"><Pill tone={tone}>{t(txt)}</Pill></td><td data-label="Duty"><Badge v={d.staff_status} /></td></tr>;
            }) : <Empty cols={5} text="Nothing expired or expiring in the next 30 days." />}
          </tbody></table>
        ) : (
          <table class="tbl tbl-cards w-full"><thead><tr><th>Staff</th><th>Status</th><th>Missing</th></tr></thead><tbody>
            {lack.length ? lack.slice(0, 500).map((x) => <tr class="cursor-pointer" onclick={`location.href='/m/staff/${x.id}'`}><td data-label="Staff"><a class="text-teal-700" href={`/m/staff/${x.id}`}>{x.name}</a><div class="text-xs text-slate-500">{x.staff_code} · {x.phone}</div></td>
              <td data-label="Status"><Badge v={x.status} /></td><td data-label="Missing"><div class="flex flex-wrap gap-1">{x.lacks.map((k: string) => <Pill tone={x.status === 'on_duty' ? 'red' : 'amber'}>{t(docLabel(k))}</Pill>)}</div></td></tr>)
              : <Empty cols={3} text="Every working staff member has the required documents." />}
          </tbody></table>
        )}
      </div>
    </>
  ));
});

r.post('/staff/:id/documents', need('care'), async (c) => {
  const app = c.get('app');
  const s = await findScoped(app, REGISTRY.staff, c.req.param('id'));
  if (!s) throw notFound();
  const f = await form(c);
  const type = String(f.get('doc_type') ?? '');
  if (!(type in STAFF_DOC_TYPES)) throw new UserError('Choose the document type.');
  const issued = isDate(String(f.get('issued_on') ?? '')) ? String(f.get('issued_on')) : null;
  let expires = isDate(String(f.get('expires_on') ?? '')) ? String(f.get('expires_on')) : null;
  const months = STAFF_DOC_TYPES[type][2];
  if (!expires && months && issued) expires = addDays(addMonths(issued, months), -1);
  if (issued && issued > today()) throw new UserError('Issue date cannot be in the future.');
  if (issued && expires && expires < issued) throw new UserError('Expiry is before the issue date.');
  if (months && !expires) throw new UserError('Enter the issue date or the expiry date — this document expires.');
  const ref = str(f.get('reference'));
  if (ref && /^\d{4}\s?\d{4}\s?\d{4}$/.test(ref)) throw new UserError('Do not enter Aadhaar numbers. Upload the file instead.');
  const key = await app.upload(`staff-docs/${s.id}`, f.get('file'));
  await app.insert('staff_documents', { entity_id: s.entity_id, branch_id: s.branch_id, staff_member_id: s.id, doc_type: type, reference: ref, issued_on: issued, expires_on: expires, file_key: key, created_by: app.user!.id });
  return app.back({ ok: `${docLabel(type)} saved${expires ? ` — valid until ${dmy(expires)}` : ''}.` });
});

r.post('/staff-documents/:id/remove', need('care'), async (c) => {
  const app = c.get('app');
  const d = await app.db.find('staff_documents', Number(c.req.param('id')));
  if (!d || !(await findScoped(app, REGISTRY.staff, d.staff_member_id))) throw notFound();
  await app.patch('staff_documents', d.id, { status: 'rejected' }, d);
  return app.back({ ok: 'Document removed.' });
});

/* ======================= Backups ======================= */
r.get('/backups', role('owner'), async (c) => {
  const app = c.get('app');
  const list = await listBackups(app);
  return page(app, 'Backups', (
    <>
      <div class="mb-5 flex flex-wrap items-end gap-3">
        <div><h1 class="text-xl font-semibold">Backups</h1><p class="text-sm text-slate-500">The whole database is saved every night at 02:45. The newest 30 copies are kept, privately. Download one now and then and keep it on your computer or Google Drive.</p></div>
        <form method="post" action="/backups/run" class="ml-auto"><button class="btn btn-p"><i data-lucide="database-backup"></i>Back up now</button></form>
      </div>
      <div class="card overflow-x-auto">
        <table class="tbl tbl-cards w-full"><thead><tr><th>Taken</th><th>Type</th><th class="text-right">Rows</th><th class="text-right">Size</th><th></th></tr></thead><tbody>
          {list.length ? list.map((o) => (
            <tr><td data-label="Taken">{dmy(o.uploaded.toISOString().slice(0, 19).replace('T', ' '), true)}</td><td data-label="Type"><Badge v={o.customMetadata?.kind ?? 'backup'} tone={o.customMetadata?.kind === 'manual' ? 'blue' : 'green'} /></td>
              <td data-label="Rows" class="text-right">{Number(o.customMetadata?.rows ?? 0).toLocaleString('en-IN')}</td><td data-label="Size" class="text-right">{Math.max(1, Math.round(o.size / 1024)).toLocaleString('en-IN')} KB</td>
              <td class="text-right"><a class="btn btn-g !py-1 text-xs" href={`/backups/download?key=${encodeURIComponent(o.key)}`}><i data-lucide="download"></i>Download</a></td></tr>
          )) : <Empty cols={5} text="No backups yet — the first one runs tonight, or press Back up now." />}
        </tbody></table>
      </div>
      <div class="card mt-4 p-4 text-sm text-slate-600">
        <h2 class="mb-1 font-semibold text-slate-800">Restoring</h2>
        A backup is a gzipped SQL file. To restore into a fresh database: create it, apply the migrations (push to GitHub), unzip the file, then run
        <code class="mt-1 block rounded bg-slate-100 p-2 text-xs">npx wrangler d1 execute carehub --remote --file=psglobalhub-….sql</code>
        Photos and documents are stored separately in R2 and are not deleted by a restore.
      </div>
    </>
  ));
});

r.post('/backups/run', role('owner'), async (c) => {
  const app = c.get('app');
  const msg = await runBackup(app, 'manual');
  await app.audit('backup', 'database', 0, null, { msg }, null);
  const to = String((await form(c).catch(() => null))?.get('to') ?? '');
  return app.back({ ok: 'Backup saved.' }, /^\/entities\/\d+\/reset$/.test(to) ? to : '/backups');
});

r.get('/backups/download', role('owner'), async (c) => {
  const app = c.get('app');
  const key = c.req.query('key') ?? '';
  if (!key.startsWith(BACKUP_PREFIX) || key.includes('..') || key.includes('\\')) throw notFound();
  const obj = await app.env.FILES.get(key);
  if (!obj) throw notFound();
  await app.audit('backup_download', 'database', 0, null, { key }, null);
  return new Response(obj.body, { headers: { 'content-type': 'application/gzip', 'content-disposition': `attachment; filename="${key.slice(BACKUP_PREFIX.length)}"`, 'cache-control': 'no-store' } });
});

/* ======================= Tally / GST export ======================= */
r.get('/exports', need('finance'), async (c) => {
  const app = c.get('app');
  const now = today();
  const lastMonth = addMonths(monthStart(now), -1);
  const ents = app.access.entities;
  return page(app, 'Tally / GST export', (
    <>
      <div class="mb-5"><h1 class="text-xl font-semibold">Tally / GST export</h1><p class="text-sm text-slate-500">Approved entries only. Pick the entity and the period, then download for your accountant.</p></div>
      <form method="get" action="/exports/download" class="card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <div><label class="text-xs text-slate-500">Entity</label><select name="entity_id" class="inp">{ents.map((e) => <option value={e.id}>{e.name}</option>)}</select></div>
        <div><label class="text-xs text-slate-500">From</label><input type="date" name="from" value={lastMonth} class="inp" /></div>
        <div><label class="text-xs text-slate-500">To</label><input type="date" name="to" value={addDays(monthStart(now), -1)} class="inp" /></div>
        <div><label class="text-xs text-slate-500">File</label><select name="kind" class="inp"><option value="tally">Tally Prime vouchers (XML)</option><option value="daybook">Day book (Excel CSV)</option><option value="gst">GST sales register (Excel CSV)</option></select></div>
        <button class="btn btn-p sm:col-span-2 lg:col-span-4"><i data-lucide="download"></i>Download</button>
      </form>
      <div class="mt-4 grid gap-4 lg:grid-cols-2">
        <div class="card p-4 text-sm text-slate-600"><h2 class="mb-2 font-semibold text-slate-800">Importing into Tally</h2>
          <ol class="list-decimal space-y-1 pl-5"><li>In Tally, create a ledger for each cash/bank account with the same name as here, and one for each category (the file lists them at the top).</li>
            <li>Gateway of Tally → Import → Vouchers → choose the XML file.</li><li>Receipts debit the bank/cash ledger; payments credit it; contra entries move money between accounts.</li></ol></div>
        <div class="card p-4 text-sm text-slate-600"><h2 class="mb-2 font-semibold text-slate-800">GST settings</h2>
          <table class="w-full text-sm">{ents.map((e) => <tr class="border-t"><td class="py-1.5">{e.name}</td><td>{(e as any).gstin ?? <span class="text-amber-600">no GSTIN</span>}</td><td class="text-right">{Number((e as any).gst_rate ?? 0) ? `${(e as any).gst_rate}%` : 'Exempt / nil'}</td>
            {app.access.isOwner ? <td class="text-right"><a class="text-teal-700" href={`/m/entities/${e.id}/edit`}>Edit</a></td> : null}</tr>)}</table>
          <p class="mt-2 text-xs">Amounts here are what clients pay, so GST is worked out backwards from them. Confirm the rate and SAC code with your accountant.</p></div>
      </div>
    </>
  ));
});

r.get('/exports/download', need('finance'), async (c) => {
  const app = c.get('app');
  const e = app.access.entities.find((x) => x.id === Number(c.req.query('entity_id')));
  const from = c.req.query('from') ?? '';
  const to = c.req.query('to') ?? '';
  if (!e || !isDate(from) || !isDate(to) || from > to) throw new UserError('Choose an entity and a valid period.');
  const entity = await app.db.find('entities', e.id);
  const kind = c.req.query('kind');
  const name = `${entity.code}-${from}-to-${to}`;
  await app.audit('export', 'entities', e.id, null, { kind, from, to }, e.id);
  if (kind === 'tally') {
    const x = await tallyXml(app, entity, from, to);
    return new Response(x.body, { headers: { 'content-type': 'application/xml; charset=utf-8', 'content-disposition': `attachment; filename="${name}-tally.xml"` } });
  }
  const body = kind === 'gst' ? await gstCsv(app, entity, from, to) : await dayBookCsv(app, entity, from, to);
  return new Response(body, { headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${name}-${kind === 'gst' ? 'gst' : 'daybook'}.csv"` } });
});

/* ======================= Owner: the three businesses side by side (never added together) ======================= */
r.get('/group', role('owner'), async (c) => {
  const app = c.get('app');
  const td = today();
  const ms = monthStart();
  const nonPl = JSON.stringify(NON_PL_CATEGORIES);
  // each business in parallel, each figure in parallel (fast even with three sets of books)
  const balances = await accountBalances(app, (await app.db.all('SELECT id FROM accounts WHERE active = 1')).map((x: any) => x.id));
  const accByEntity = new Map<number, number>();
  for (const a of await app.db.all('SELECT id, entity_id FROM accounts WHERE active = 1')) accByEntity.set(a.entity_id, (accByEntity.get(a.entity_id) ?? 0) + (balances.get(a.id) ?? 0));
  const cols: any[] = await Promise.all(app.access.allEntities.map(async (e) => {
    const v = (sql: string, ...p: any[]) => app.db.value(sql, ...p).then((x) => Number(x ?? 0));
    const academy = e.kind === 'academy';
    const [inc, exp, o1, o2, o3, waiting, alerts] = await Promise.all([
      v(`SELECT COALESCE(SUM(amount),0) FROM transactions WHERE entity_id = ? AND status = 'approved' AND direction = 'in' AND date BETWEEN ? AND ? AND category NOT IN (SELECT value FROM json_each(?))`, e.id, ms, td, nonPl),
      v(`SELECT COALESCE(SUM(amount),0) FROM transactions WHERE entity_id = ? AND status = 'approved' AND direction = 'out' AND date BETWEEN ? AND ? AND category NOT IN (SELECT value FROM json_each(?))`, e.id, ms, td, nonPl),
      academy ? v(`SELECT COUNT(*) FROM admissions WHERE entity_id = ? AND status = 'active'`, e.id) : v(`SELECT COUNT(*) FROM assignments WHERE entity_id = ? AND status = 'active'`, e.id),
      academy ? v(`SELECT COUNT(*) FROM batches WHERE entity_id = ? AND status = 'running'`, e.id) : v(`SELECT COUNT(*) FROM staff_members WHERE entity_id = ? AND status = 'available'`, e.id),
      academy ? v(`SELECT COALESCE(SUM(i.amount - i.paid),0) FROM fee_installments i JOIN admissions a ON a.id = i.admission_id WHERE a.entity_id = ? AND i.status IN ('due','partly_paid') AND i.due_on < ?`, e.id, td)
        : v(`SELECT COALESCE(SUM(amount - paid_amount),0) FROM invoices WHERE entity_id = ? AND status IN ('issued','partly_paid')`, e.id),
      v(`SELECT (SELECT COUNT(*) FROM transactions WHERE entity_id = ? AND status = 'draft') + (SELECT COUNT(*) FROM salaries WHERE entity_id = ? AND status = 'draft') + (SELECT COUNT(*) FROM field_visits WHERE entity_id = ? AND status = 'submitted')`, e.id, e.id, e.id),
      v(`SELECT COUNT(*) FROM alerts WHERE entity_id = ? AND read_at IS NULL`, e.id),
    ]);
    const ops: [string, string | number][] = academy
      ? [['Students in training', o1], ['Batches running', o2], ['Fees overdue', inr(o3)]]
      : [['Active duties', o1], ['Staff available', o2], ['Client outstanding', inr(o3)]];
    return { e, inc, exp, bank: accByEntity.get(e.id) ?? 0, ops, waiting, alerts };
  }));
  return page(app, 'All three — side by side', (
    <>
      <div class="mb-5"><h1 class="text-xl font-semibold">All three — side by side</h1>
        <p class="text-sm text-slate-500">Each business keeps its own books. This page only shows them next to each other ({dmy(ms)} – {dmy(td)}); nothing is added together. Open a workspace to work in it.</p></div>
      <div class="grid gap-4 lg:grid-cols-3">
        {cols.map((x) => (
          <div class="card overflow-hidden">
            <div class="p-4 text-white" style={`background:linear-gradient(135deg,${x.e.color},${x.e.color}cc)`}>
              <div class="text-xs uppercase tracking-wider opacity-80">{x.e.code}</div>
              <div class="text-lg font-semibold">{x.e.name}</div>
            </div>
            <div class="grid grid-cols-3 gap-2 border-b border-slate-100 p-4 text-xs text-slate-500">
              <div>{t('Money in')}<b class="block text-sm text-emerald-700">{inr(x.inc)}</b></div>
              <div>{t('Money out')}<b class="block text-sm text-rose-700">{inr(x.exp)}</b></div>
              <div>{t('Net')}<b class={`block text-sm ${x.inc - x.exp < 0 ? 'text-rose-700' : 'text-slate-800'}`}>{inr(x.inc - x.exp)}</b></div>
            </div>
            <dl class="space-y-2 p-4 text-sm">
              <div class="flex justify-between"><dt class="text-slate-500">{t('Cash & bank')}</dt><dd class="font-semibold">{inr(x.bank)}</dd></div>
              {x.ops.map(([l, val]) => <div class="flex justify-between"><dt class="text-slate-500">{t(l)}</dt><dd class="font-semibold">{val}</dd></div>)}
              <div class="flex justify-between"><dt class="text-slate-500">{t('Waiting for approval')}</dt><dd class={`font-semibold ${x.waiting ? 'text-amber-600' : ''}`}>{x.waiting}</dd></div>
              <div class="flex justify-between"><dt class="text-slate-500">{t('Unread alerts')}</dt><dd class={`font-semibold ${x.alerts ? 'text-rose-600' : ''}`}>{x.alerts}</dd></div>
            </dl>
            <div class="flex gap-2 border-t border-slate-100 p-4">
              <a href={`/workspace/${x.e.id}?to=/`} class="btn btn-p flex-1" style={`background:${x.e.color};border-color:${x.e.color}`}><i data-lucide="log-in"></i>{t('Open workspace')}</a>
              {x.waiting ? <a href={`/workspace/${x.e.id}?to=/finance/approvals`} class="btn btn-g"><i data-lucide="badge-check"></i></a> : null}
            </div>
          </div>
        ))}
      </div>
    </>
  ));
});

/* ======================= Owner: which menu tabs each business shows ======================= */
r.get('/entities/:id/menu', role('owner'), async (c) => {
  const app = c.get('app');
  const e = await app.db.find('entities', Number(c.req.param('id')));
  if (!e) throw notFound();
  const kind = kindOf(e.kind);
  const sections = MENU.map((sec) => ({ ...sec, items: sec.items.filter((i) => !i.fixed) })).filter((sec) => sec.items.length);
  return page(app, 'Menu tabs', (
    <>
      <div class="mb-5 flex flex-wrap items-end gap-3">
        <div><h1 class="text-xl font-semibold">{t('Menu tabs for {name}', { name: e.name })}</h1>
          <p class="text-sm text-slate-500">{t('Tick the tabs this business uses. Everyone working in it sees only these (and only what their role allows). Dashboard, Alerts, Approvals and Organisation always show.')}</p></div>
      </div>
      <form method="post" action={`/entities/${e.id}/menu`}>
        <div class="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {sections.map((sec) => (
            <div class="card p-4" x-data>
              <div class="mb-2 flex items-center gap-2"><h2 class="font-semibold">{t(sec.title ?? 'General')}</h2>
                <button type="button" class="ml-auto text-xs text-teal-700" onclick="this.closest('.card').querySelectorAll('input[type=checkbox]').forEach(function(x){x.checked=true})">{t('All')}</button>
                <button type="button" class="text-xs text-slate-500" onclick="this.closest('.card').querySelectorAll('input[type=checkbox]').forEach(function(x){x.checked=false})">{t('None')}</button></div>
              <div class="space-y-1.5">
                {sec.items.map((i) => {
                  const def = !i.kinds || i.kinds.includes(kind);
                  return (
                    <label class="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50">
                      <input type="checkbox" name="on" value={i.key} checked={tabOn(i, e)} class="h-4 w-4 accent-teal-600" />
                      <i data-lucide={i.icon} class="h-4 w-4 text-slate-400"></i><span>{t(i.label)}</span>
                      {!def ? <span class="ml-auto text-[10px] uppercase tracking-wide text-slate-400">{t('off by default')}</span> : null}
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
        <div class="sticky bottom-0 mt-4 flex gap-2 border-t border-slate-200 bg-slate-50/95 py-3 max-md:bottom-[60px]">
          <button class="btn btn-p"><i data-lucide="check"></i>{t('Save')}</button>
          <button name="reset" value="1" class="btn btn-g" data-confirm={t('Go back to the standard tabs for this kind of business?')}>{t('Reset to standard')}</button>
          <a href={`/workspace/${e.id}?to=/`} class="btn btn-g ml-auto">{t('Open workspace')}</a>
        </div>
      </form>
    </>
  ));
});

r.post('/entities/:id/menu', role('owner'), async (c) => {
  const app = c.get('app');
  const e = await app.db.find('entities', Number(c.req.param('id')));
  if (!e) throw notFound();
  const f = await form(c);
  let menu: string | null = null;
  if (!f.get('reset')) {
    const on = new Set(f.getAll('on').map(String));
    const kind = kindOf(e.kind);
    const o: Record<string, boolean> = {};
    for (const i of MENU.flatMap((s) => s.items)) {
      if (i.fixed) continue;
      const def = !i.kinds || i.kinds.includes(kind);
      if (on.has(i.key) !== def) o[i.key] = on.has(i.key); // store only the changes from the standard
    }
    menu = Object.keys(o).length ? JSON.stringify(o) : null;
  }
  await app.patch('entities', e.id, { menu }, e);
  return app.back({ ok: t('Menu tabs saved for {name}.', { name: e.name }) });
});

/* ======================= Owner: start fresh for one business ======================= */
r.get('/entities/:id/reset', role('owner'), async (c) => {
  const app = c.get('app');
  const e = await app.db.find('entities', Number(c.req.param('id')));
  if (!e) throw notFound();
  const [n, backup] = await Promise.all([resetCounts(app, e.id), recentBackup(app)]);
  const rows: [string, number][] = [['Clients', n.clients], ['Staff / nurses', n.staff], ['Duties', n.duties], ['Attendance marks', n.attendance], ['Invoices', n.invoices],
    ['Daybook entries', n.money], ['Salaries', n.salaries], ['Advances & loans', n.advances], ['Enquiries', n.enquiries], ['Students', n.students],
    ['Office & staff logins', n.users], ['Calls, visitors, visits, reviews, documents, alerts', n.other]];
  return page(app, 'Start fresh', (
    <div class="mx-auto max-w-2xl">
      <h1 class="text-xl font-semibold">{t('Start fresh: {name}', { name: e.name })}</h1>
      <p class="mb-4 text-sm text-slate-500">{t('Deletes every record of this business so you can load clean data. A full backup is taken first and kept under Organisation → Backups.')}</p>
      <div class="card mb-4 overflow-hidden">
        <div class="border-b border-rose-100 bg-rose-50 px-4 py-2.5 text-sm font-semibold text-rose-800">{t('Will be deleted')}</div>
        <table class="tbl w-full" data-no-qf><tbody>{rows.map(([k, v]) => <tr><td>{t(k)}</td><td class="text-right font-semibold tabular-nums">{v}</td></tr>)}</tbody></table>
      </div>
      <div class="card mb-4 p-4 text-sm text-slate-600">
        <b class="text-slate-800">{t('Kept')}:</b> {t('the business, its branches, shifts and account names, settings, your owner login, and everything of the other businesses.')}
        <br /><span class="text-xs">{t('Uploaded documents of this business (ID scans, photos, bills) are deleted too.')}</span>
      </div>
      <div class={`card mb-4 flex flex-wrap items-center gap-3 p-4 ${backup ? 'border-emerald-200 bg-emerald-50' : ''}`}>
        <span class={`grid h-8 w-8 place-items-center rounded-full text-sm font-bold ${backup ? 'bg-emerald-600 text-white' : 'bg-slate-200'}`}>1</span>
        <div class="min-w-0 flex-1 text-sm">{backup
          ? <><b class="text-emerald-800">{t('Backup saved')}</b> · {backup.uploaded.toISOString().slice(11, 16)} UTC · {Math.round(backup.size / 1024)} KB<br /><span class="text-xs text-slate-500">{t('Delete within 30 minutes of the backup.')}</span></>
          : <><b>{t('Take a backup first')}</b><br /><span class="text-xs text-slate-500">{t('A copy of the whole database, kept under Organisation → Backups. You can download it.')}</span></>}</div>
        <form method="post" action="/backups/run"><input type="hidden" name="to" value={`/entities/${e.id}/reset`} /><button class={`btn ${backup ? 'btn-g' : 'btn-p'}`}><i data-lucide="database-backup"></i>{backup ? t('Back up again') : t('Back up now')}</button></form>
      </div>
      <form method="post" action={`/entities/${e.id}/reset`} class={`card space-y-3 p-4 ${backup ? '' : 'pointer-events-none opacity-50'}`} data-confirm={t('Delete all data of {name}? This cannot be undone (a backup is taken first).', { name: e.name })} data-danger>
        <div class="flex items-center gap-3"><span class="grid h-8 w-8 place-items-center rounded-full bg-rose-100 text-sm font-bold text-rose-700">2</span>
        <label class="block text-sm font-medium">{t('Type {code} to confirm', { code: e.code })}</label></div>
        <input name="confirm" required autocomplete="off" class="inp font-mono uppercase" placeholder={e.code} />
        <button class="btn bg-rose-600 text-white hover:bg-rose-700" disabled={!backup}><i data-lucide="trash-2"></i>{t('Delete all data of {name}', { name: e.name })}</button>
      </form>
    </div>
  ));
});

r.post('/entities/:id/reset', role('owner'), async (c) => {
  const app = c.get('app');
  const e = await app.db.find('entities', Number(c.req.param('id')));
  if (!e) throw notFound();
  const f = await form(c);
  if (String(f.get('confirm') ?? '').trim().toUpperCase() !== String(e.code).toUpperCase()) throw new UserError(t('Type {code} exactly to confirm.', { code: e.code }));
  let res;
  try { res = await resetEntity(app, e.id, e.code); }
  catch (err: any) { throw new UserError(t('Nothing was deleted: {why}', { why: String(err?.message ?? err).slice(0, 200) })); }
  const b = res.before;
  return app.back({ ok: t('{name} is now empty: removed {c} clients, {s} staff, {d} duties, {m} Daybook entries and {u} logins. Backup kept. Now upload your Excel file.', { name: e.name, c: b.clients, s: b.staff, d: b.duties, m: b.money, u: b.users }) }, `/workspace/${e.id}?to=/import`);
});

/* ======================= Owner: test logins for every role ======================= */
r.get('/test-users', role('owner'), async (c) => {
  const app = c.get('app');
  const [users, entries] = await Promise.all([listTestUsers(app), testEntries(app)]);
  const active = users.filter((u) => u.is_active);
  return page(app, 'Test users', (
    <>
      <div class="mb-4 flex flex-wrap items-end gap-3">
        <div><h1 class="text-xl font-semibold">{t('Test users')}</h1>
          <p class="text-sm text-slate-500">{t('One login for every role in each business, to check what each person sees and can do. Sign in with the mobile number or email below.')}</p></div>
        <div class="ml-auto flex gap-2">
          <form method="post" action="/test-users/create"><button class="btn btn-p"><i data-lucide="user-plus"></i>{active.length ? t('Add missing test users') : t('Create test users')}</button></form>
          {active.length ? <form method="post" action="/test-users/remove" data-confirm={t('Remove all test users and their test clients, duties and students?')} data-danger="1"><button class="btn btn-d"><i data-lucide="trash-2"></i>{t('Remove all test users')}</button></form> : null}
        </div>
      </div>
      {active.length ? (
        <div class="mb-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
          <b>{t('Password for every test user')}: <code class="rounded bg-white px-1.5 py-0.5">{TEST_PASSWORD}</code></b>. {t('This is a simple password and these accounts can see real data in their business. Remove them as soon as testing is finished.')}
        </div>
      ) : null}
      {entries.length ? (
        <div class="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
          <b>{t('Day-book entries made by test users: {n}', { n: entries.length })}</b> — {t('these are in the real books. Reject or void each one; money records are never deleted automatically.')}
          <div class="mt-2 flex flex-wrap gap-1.5">{entries.map((x) => <a href={`/workspace/${x.entity_id ?? ''}?to=/m/transactions/${x.id}`} class="rounded bg-white px-2 py-0.5 text-xs text-rose-700 ring-1 ring-rose-200">{x.entity_code} · {x.voucher_no} · {inr(x.amount)} · {label(x.status)}</a>)}</div>
        </div>
      ) : null}
      <div class="card overflow-x-auto">
        <table class="tbl tbl-cards w-full"><thead><tr><th>{t('Business')}</th><th>{t('Role')}</th><th>{t('Mobile (login)')}</th><th>{t('Email (login)')}</th><th>{t('Branch')}</th><th>{t('Last login')}</th></tr></thead><tbody>
          {active.length ? active.map((u) => (
            <tr><td data-label={t('Business')}><span class="inline-flex items-center gap-1.5"><span class="h-2 w-2 rounded-full" style={`background:${u.color}`}></span>{u.entity_name}</span></td>
              <td data-label={t('Role')} class="font-medium">{t(ROLES[u.role] ?? u.role)}</td>
              <td data-label={t('Mobile (login)')}><code>{u.phone}</code></td><td data-label={t('Email (login)')} class="text-xs"><code>{u.email}</code></td>
              <td data-label={t('Branch')}>{u.branch_name ?? '—'}</td><td data-label={t('Last login')}>{u.last_login_at ? dmy(u.last_login_at, true) : '—'}</td></tr>
          )) : <Empty cols={6} text="No test users. Press Create test users." />}
        </tbody></table>
      </div>
      <div class="card mt-4 p-4 text-sm text-slate-600">
        <h2 class="mb-1 font-semibold text-slate-800">{t('What is created')}</h2>
        <ul class="list-disc space-y-1 pl-5">
          <li>{t('Tata Home Nursing and DearCare Services: admin, manager, accounts, reception, care coordinator, field coordinator and a nurse.')}</li>
          <li>{t('DearCare Academy: admin, manager, accounts, reception, faculty and a student (added to a running batch with no fee).')}</li>
          <li>{t('Each test nurse gets a test client and a short test duty, so check-in and check-out work in the field app. Test duties are never billed by the morning job.')}</li>
          <li>{t('Everything is named “TEST ·”. Remove all test users deletes them and their test clients, duties, students and faculty records.')}</li>
        </ul>
      </div>
    </>
  ));
});

r.post('/test-users/create', role('owner'), async (c) => {
  const app = c.get('app');
  const n = await createTestUsers(app);
  await app.audit('test_users_created', 'users', 0, null, { n }, null);
  return app.back({ ok: n ? t('{n} test users created. Password: {pw}', { n, pw: TEST_PASSWORD }) : t('All test users already exist.') }, '/test-users');
});

r.post('/test-users/remove', role('owner'), async (c) => {
  const app = c.get('app');
  const { removed, kept } = await removeTestUsers(app);
  await app.audit('test_users_removed', 'users', 0, null, { removed, kept }, null);
  return app.back(kept ? { warn: t('{n} test users removed. {k} made entries in the books, so their logins were switched off instead.', { n: removed, k: kept }) } : { ok: t('{n} test users removed.', { n: removed }) }, '/test-users');
});

export default r;
