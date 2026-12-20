// Self-fill links. Office: /details-link/:type/:id (share by WhatsApp / copy, new link), bulk "send links" for everyone
// with missing details (queued in Messages), /details-sent (changes to check → apply / dismiss).
// Public: /u/<token> — the client / staff member fills in their own details (no login).
import { router, auth, need, form, notFound, forbid } from './_shared';
import { page } from '../lib/render';
import { UserError } from '../lib/app';
import { REGISTRY } from '../crud/registry';
import { scopeOf } from '../crud/engine';
import { LIVE, missingCountSql, missingOf } from '../lib/completeness';
import { dmy, label } from '../lib/util';
import { BarePage } from '../views/layout';
import { ShareBox } from '../views/sharebox';
import { brandOf } from '../views/docs';
import { Badge, Card, Empty } from '../views/ui';
import { waNumber } from '../services/bills';
import { queueMessage } from '../services/people';
import * as SF from '../services/selffill';
import * as W from '../services/welcome';
import { SERVICE_TYPES } from '../lib/config';
import { parseNeeds, readNeeds } from '../lib/careneeds';
import { NeedsForm } from '../views/careneeds';
import { t } from '../i18n';

const r = router();
const noIndex = (c: any) => { c.header('Cache-Control', 'no-store'); c.header('X-Robots-Tag', 'noindex'); c.header('Referrer-Policy', 'same-origin'); };
const origin = (c: any) => new URL(c.req.url).origin;

async function scoped(app: any, kind: SF.Kind, id: any) {
  const res = REGISTRY[kind];
  if (!app.can(res.module)) throw forbid();
  const s = scopeOf(app, res);
  const row = await app.db.first(`SELECT t.* FROM ${SF.TABLE[kind]} t WHERE ${s.sql} AND t.id = ?`, ...s.params, Number(id));
  if (!row) throw notFound();
  return row;
}
/** Staff: the login is made automatically; the message carries a one-time sign-in link, the app and the details form. */
async function staffKit(app: any, row: any, base: string, fresh = false) {
  const { user, created } = await W.ensureLogin(app, row);
  const needsLink = created || !!user.must_change_pw || fresh;
  const link = needsLink ? await W.signInLink(app, user.id, fresh) : null;
  return { user, created, link, signIn: link ? `${base}/welcome/${link.token}` : `${base}/login`, getApp: `${base}/get-app${row.entity_id ? `?b=${encodeURIComponent((await app.db.value('SELECT code FROM entities WHERE id = ?', row.entity_id)) ?? '')}` : ''}` };
}
const staffText = (row: any, ent: any, k: Awaited<ReturnType<typeof staffKit>>) =>
  `Dear ${row.name}, welcome to ${ent.name}.\n1. Sign in to the staff app${k.link ? ' (one-time link, valid 7 days)' : ''}: ${k.signIn}\n   Your login mobile: ${k.user.phone}${k.link ? '' : ' (use your password)'}\n2. Install the app: ${k.getApp}\n3. Fill in your details (address, qualification, salary account, ID and photo):`;
const msgText = (kind: SF.Kind, row: any, ent: any) => kind === 'clients'
  ? `Dear ${row.name}, please fill in the patient's and your contact details for ${ent.name} using this private link. It takes 2 minutes and helps us serve you better.`
  : `Dear ${row.name}, please fill in your details (address, qualification, salary account, ID and photo) for ${ent.name} using this private link. Do not share it with anyone.`;

/* ---------------- office: one person's link ---------------- */
r.get('/details-link/:type{clients|staff}/:id{[0-9]+}', auth, async (c) => {
  const app = c.get('app');
  const kind = c.req.param('type') as SF.Kind;
  const row = await scoped(app, kind, c.req.param('id'));
  const ent = await app.db.find('entities', row.entity_id);
  const url = `${origin(c)}/u/${await SF.linkFor(app, kind, row)}`;
  let kit: Awaited<ReturnType<typeof staffKit>> | null = null, kitErr: string | null = null;
  if (kind === 'staff') { try { kit = await staffKit(app, await app.db.find('staff_members', row.id), origin(c), c.req.query('fresh') === '1'); } catch (e: any) { if (!(e instanceof UserError)) throw e; kitErr = e.message; } }
  const miss = missingOf(kind, row);
  const subs = await app.db.all<any>(`SELECT * FROM detail_updates WHERE subject_type = ? AND subject_id = ? ORDER BY id DESC LIMIT 10`, kind, row.id);
  return page(app, 'Self-fill link', (
    <div class="mx-auto max-w-2xl space-y-4">
      <div class="card p-4">
        <a href={`/m/${kind}/${row.id}`} class="text-sm text-teal-700">← {row.name}</a>
        <h1 class="mt-1 text-lg font-semibold">{t('Link to fill in their own details')}</h1>
        <p class="mt-1 text-sm text-slate-600">{t('Send this private link. Empty details are saved as soon as they submit; changes to details already on file wait for you in Details sent in.')}</p>
        <p class="mt-2 text-sm">{miss.length ? <>{t('Missing now')}: <span class="text-amber-700">{miss.map((m) => t(m.label)).join(', ')}</span></> : <span class="text-emerald-700">{t('Profile complete.')}</span>}</p>
      </div>
      {kind === 'staff' ? (
        <div class={`card p-4 text-sm ${kitErr ? 'border-rose-200 bg-rose-50' : 'border-teal-200 bg-teal-50/50'}`}>
          {kitErr ? <><b>{t('App login not made')}:</b> {kitErr}</> : kit ? <>
            <div class="font-semibold">{kit.created ? t('App login created') : t('App login')}: {kit.user.phone}</div>
            <p class="mt-1 text-slate-600">{kit.link ? t('The message carries a one-time sign-in link (valid 7 days). They set their own password when they open it — no password is sent on WhatsApp.') : t('They already use the app with their own password. Make a sign-in link only if they forgot it.')}</p>
            <a href={`/details-link/staff/${row.id}?fresh=1`} class="mt-2 inline-block text-teal-700 underline" data-confirm={t('Make a new one-time sign-in link? The old link stops working and they set a new password.')}>{kit.link ? t('Make a new sign-in link') : t('Make a sign-in link (forgot password)')}</a>
          </> : null}
        </div>) : null}
      <ShareBox url={url} text={kind === 'staff' && kit ? staffText(row, ent, kit) : msgText(kind, row, ent)} wa={waNumber(row.phone)} title={t('Fill in your details')} email={row.email ?? null} />
      <form method="post" action={`/details-link/${kind}/${row.id}/new`} data-confirm={t('Make a new link? The old link stops working.')}><button class="btn btn-g text-sm">{t('Make a new link (old one stops working)')}</button></form>
      <Card title="Sent in by this person" icon="inbox">
        <table class="tbl w-full text-sm"><tbody>{subs.length ? subs.map((u) => <tr><td>{dmy(u.created_at, true)}</td><td>{Object.keys(JSON.parse(u.filled_json || '{}')).filter((k) => !k.endsWith('_lng')).length} {t('saved')}{u.changes_json ? ` · ${Object.keys(JSON.parse(u.changes_json)).length} ${t('to check')}` : ''}</td><td><Badge v={u.status} /></td></tr>) : <Empty cols={3} text="Nothing sent in yet." />}</tbody></table>
      </Card>
    </div>
  ));
});
r.post('/details-link/:type{clients|staff}/:id{[0-9]+}/new', auth, async (c) => {
  const app = c.get('app');
  const kind = c.req.param('type') as SF.Kind;
  const row = await scoped(app, kind, c.req.param('id'));
  await SF.newLink(app, kind, row);
  return app.back({ ok: 'New link made. The old link no longer works.' }, `/details-link/${kind}/${row.id}`);
});

/* ---------------- office: send links to everyone with missing details ---------------- */
r.post('/details-link/:type{clients|staff}/bulk', auth, async (c) => {
  const app = c.get('app');
  const kind = c.req.param('type') as SF.Kind;
  const res = REGISTRY[kind];
  if (!app.can(res.module)) throw forbid();
  const s = scopeOf(app, res);
  const rows = await app.db.all<any>(`SELECT t.* FROM ${SF.TABLE[kind]} t WHERE ${s.sql} AND ${LIVE[kind]} AND (${missingCountSql(kind)}) > 0 AND t.phone IS NOT NULL AND t.phone != '' ORDER BY t.name LIMIT 300`, ...s.params);
  const ents = new Map<number, any>();
  let n = 0, logins = 0;
  const skipped: string[] = [];
  for (const row of rows) {
    if (!ents.has(row.entity_id)) ents.set(row.entity_id, await app.db.find('entities', row.entity_id));
    const tk = await SF.linkFor(app, kind, row);
    let body = msgText(kind, row, ents.get(row.entity_id)), key = `fill-${kind}-${row.id}-${tk}`;
    if (kind === 'staff') {
      try {
        const kit = await staffKit(app, row, origin(c));
        if (kit.created) logins++;
        body = staffText(row, ents.get(row.entity_id), kit);
        if (kit.link) key += `-${kit.link.token.slice(0, 8)}`;
      } catch (e: any) { if (!(e instanceof UserError)) throw e; skipped.push(row.name); }
    }
    if (await queueMessage(app, { entity_id: row.entity_id, branch_id: row.branch_id, kind: 'details_link', to_name: row.name, to_phone: row.phone, to_email: row.email ?? null,
      body, link: `/u/${tk}`, ref_type: kind, ref_id: row.id, dedupe_key: key })) n++;
  }
  return app.back({ ok: `${n} message(s) are ready in Messages to send.${kind === 'staff' ? ` ${logins} app login(s) created.` : ''}${skipped.length ? ` No app login for: ${skipped.slice(0, 5).join(', ')}${skipped.length > 5 ? '…' : ''} (mobile already used by another login).` : ''}` }, '/messages');
});

/* ---------------- office: care requirement answers ---------------- */
r.post('/clients/:id{[0-9]+}/care-needs', auth, async (c) => {
  const app = c.get('app');
  const row = await scoped(app, 'clients', c.req.param('id'));
  const f = await form(c);
  const svc = String(f.get('cn_service') ?? '');
  const service = svc in SERVICE_TYPES ? svc : row.service_type;
  const answers = readNeeds(service, f);
  await app.patch('clients', row.id, { service_type: service ?? null, care_json: JSON.stringify(answers) }, row);
  return app.back({ ok: 'Care requirements saved.' }, `/m/clients/${row.id}`);
});

/* ---------------- office: changes to check ---------------- */
r.get('/details-sent', need('care'), async (c) => {
  const app = c.get('app');
  const tab = c.req.query('tab') === 'all' ? 'all' : 'pending';
  const s = app.access.scope('u');
  const rows = await app.db.all<any>(`SELECT u.*, COALESCE(cl.name, st.name) AS name, COALESCE(cl.client_code, st.staff_code) AS code FROM detail_updates u
    LEFT JOIN clients cl ON u.subject_type = 'clients' AND cl.id = u.subject_id LEFT JOIN staff_members st ON u.subject_type = 'staff' AND st.id = u.subject_id
    WHERE ${s.sql} ${tab === 'pending' ? `AND u.status = 'pending'` : ''} ORDER BY u.id DESC LIMIT 100`, ...s.params);
  const show = (kind: SF.Kind, k: string, v: any) => (k === 'aadhaar_key' || k === 'photo_key' || k === 'id_proof_key' ? t('new file') : k === 'bank_details' ? `••••${String(v ?? '').slice(-4)}` : String(v ?? '—'));
  return page(app, 'Details sent in', (
    <div class="space-y-4">
      <div class="flex flex-wrap items-center gap-2">
        {[['pending', 'Changes to check'], ['all', 'Everything sent in']].map(([k, l]) => <a href={`?tab=${k}`} class={`btn ${tab === k ? 'btn-p' : 'btn-g'}`}>{t(l)}</a>)}
        <span class="ml-auto text-xs text-slate-500">{t('Empty details are saved straight away. Changes to details already on file wait here.')}</span>
      </div>
      {!rows.length ? <div class="card p-8 text-center text-slate-500">{t('Nothing waiting.')}</div> : null}
      {rows.map((u) => {
        const kind = u.subject_type as SF.Kind;
        const ch = JSON.parse(u.changes_json || '{}'), filled = JSON.parse(u.filled_json || '{}');
        return (
          <form method="post" action={`/details-sent/${u.id}/apply`} class="card p-4">
            <div class="mb-2 flex flex-wrap items-center gap-2"><a href={`/m/${kind}/${u.subject_id}`} class="font-semibold text-teal-700">{u.name}</a><span class="text-xs text-slate-500">{u.code} · {kind === 'clients' ? t('Client') : t('Staff')} · {dmy(u.created_at, true)}</span><span class="ml-auto"><Badge v={u.status} /></span></div>
            {Object.keys(filled).length ? <p class="mb-2 text-xs text-emerald-700">{t('Saved straight away')}: {Object.keys(filled).filter((k) => !k.endsWith('_lng')).map((k) => t(SF.labelOf(kind, k))).join(', ')}</p> : null}
            {Object.keys(ch).length ? <table class="tbl w-full text-sm"><thead><tr><th></th><th>{t('Detail')}</th><th>{t('On file now')}</th><th>{t('They sent')}</th></tr></thead><tbody>
              {Object.entries(ch).map(([k, v]: [string, any]) => <tr><td>{u.status === 'pending' ? <input type="checkbox" name="key" value={k} checked class="h-4 w-4" /> : null}</td><td>{t(SF.labelOf(kind, k))}</td><td class="text-slate-500">{show(kind, k, v.from)}</td><td class="font-medium">{show(kind, k, v.to)}</td></tr>)}
            </tbody></table> : null}
            {u.status === 'pending' ? <div class="mt-3 flex gap-2"><button class="btn btn-p">{t('Apply ticked changes')}</button><button formaction={`/details-sent/${u.id}/dismiss`} class="btn btn-g">{t('Dismiss')}</button></div> : null}
          </form>);
      })}
    </div>
  ));
});
async function update(app: any, id: string) {
  const s = app.access.scope('u');
  const u = await app.db.first(`SELECT u.* FROM detail_updates u WHERE ${s.sql} AND u.id = ?`, ...s.params, Number(id));
  if (!u) throw notFound();
  if (u.status !== 'pending') throw new UserError('This was already handled.');
  return u;
}
r.post('/details-sent/:id{[0-9]+}/apply', need('care'), async (c) => {
  const app = c.get('app');
  const u = await update(app, c.req.param('id'));
  const f = await form(c);
  const n = await SF.applyChanges(app, u, f.getAll('key').map(String));
  return app.back({ ok: `${n} change(s) saved.` }, '/details-sent');
});
r.post('/details-sent/:id{[0-9]+}/dismiss', need('care'), async (c) => {
  const app = c.get('app');
  const u = await update(app, c.req.param('id'));
  await app.patch('detail_updates', u.id, { status: 'dismissed', reviewed_by: app.user!.id, reviewed_at: app.now() }, u);
  return app.back({ ok: 'Dismissed. Nothing was changed.' }, '/details-sent');
});

/* ---------------- public: /u/<token> ---------------- */
async function publicPage(c: any, found: { kind: SF.Kind; row: any }, opts: { errors?: string[]; done?: { saved: number; pending: number }; values?: Record<string, string> } = {}) {
  const app = c.get('app');
  const { kind, row } = found;
  const ent = await app.db.find('entities', row.entity_id);
  const B = brandOf(ent);
  const val = (f: any) => opts.values?.[f.key] ?? SF.shownValue(f, row);
  const input = (f: any) => {
    const v = val(f);
    if (f.kind === 'textarea') return <textarea name={f.key} rows={2} class="inp">{v}</textarea>;
    if (f.kind === 'select') return <select name={f.key} class="inp"><option value="">—</option>{Object.entries(f.options).map(([k, l]) => <option value={k} selected={v === k}>{String(l)}</option>)}</select>;
    if (f.kind === 'file') return <input type="file" name={f.key} accept={f.image ? 'image/*' : 'image/*,application/pdf'} capture={f.image ? 'user' : undefined} class="inp" />;
    if (f.kind === 'coords') return <div class="flex gap-2"><input name={f.key} value={v} class="inp" placeholder="11.2588, 75.7804" autocomplete="off" />
      <button type="button" class="btn btn-g shrink-0" onclick="var i=this.previousElementSibling,b=this;if(!navigator.geolocation)return;b.disabled=true;b.textContent='…';navigator.geolocation.getCurrentPosition(function(p){i.value=p.coords.latitude.toFixed(6)+', '+p.coords.longitude.toFixed(6);b.disabled=false;b.textContent='✓';},function(){alert('Please allow location access and try again.');b.disabled=false;b.textContent='📍';},{enableHighAccuracy:true,timeout:15000});">📍 {t('Use my location')}</button></div>;
    if (f.kind === 'tel') return <input name={f.key} value={v} type="tel" inputmode="numeric" maxlength={14} class="inp" placeholder="10-digit mobile" />;
    if (f.kind === 'number') return <input name={f.key} value={v} type="number" min="0" max="110" class="inp" />;
    if (f.kind === 'date') return <input name={f.key} value={v} type="date" class="inp" />;
    if (f.kind === 'email') return <input name={f.key} value={v} type="email" class="inp" />;
    if (f.kind === 'last4') return <input name={f.key} value="" inputmode="numeric" maxlength={4} class="inp" placeholder={row[f.key] ? `on file: ••••${row[f.key]}` : 'Last 4 digits only'} />;
    return <input name={f.key} value={v} class="inp" placeholder={SF.onFile(f, row) && !v ? 'on file ✓' : undefined} />;
  };
  noIndex(c);
  return c.html(
    <BarePage title={`${ent.name} · ${row.name}`} appName={ent.name} lang={app.lang}>
      <div class="mx-auto max-w-xl p-4">
        <div class="mb-4 flex items-center gap-3 rounded-2xl p-4 text-white" style={`background:${B.navy}`}>
          <img src={B.logo} alt="" class="h-10 w-auto" />
          <div><div class="text-xs opacity-80">{ent.name}</div><div class="font-semibold">{row.name}</div></div>
        </div>
        <div class="mb-3 flex justify-end gap-1">{[['en', 'English'], ['ml', 'മലയാളം'], ['ta', 'தமிழ்']].map(([k, l]) => <form method="post" action="/lang"><input type="hidden" name="lang" value={k} /><button class={`rounded-full px-3 py-1 text-xs ${app.lang === k ? 'bg-slate-800 text-white' : 'bg-white ring-1 ring-slate-200'}`}>{l}</button></form>)}</div>
        {opts.done ? (
          <div class="card p-6 text-center">
            <div class="text-4xl">✅</div>
            <h1 class="mt-2 text-lg font-semibold">{t('Thank you — details received')}</h1>
            <p class="mt-1 text-sm text-slate-600">{opts.done.saved ? t('{n} detail(s) saved.', { n: opts.done.saved }) : ''} {opts.done.pending ? t('{n} change(s) will be checked by the office.', { n: opts.done.pending }) : ''}</p>
            <a href={c.req.path} class="btn btn-g mt-4">{t('Fill in more')}</a>
          </div>
        ) : (
          <form method="post" enctype="multipart/form-data" class="space-y-4">
            <p class="text-sm text-slate-600">{t('Fill in what is missing and tap Send details. Leave a box empty if you do not know it. Only the last 4 digits of your ID are kept.')}</p>
            {opts.errors?.length ? <div class="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{opts.errors.map((e) => <div>{t(e)}</div>)}</div> : null}
            {SF.FIELDS[kind].map((g) => (
              <div class="card space-y-3 p-4">
                <h2 class="font-semibold" style={`color:${B.navy}`}>{t(g.title)}</h2>
                {g.fields.map((f) => (
                  <label class="block"><span class="mb-1 flex items-center gap-2 text-sm font-medium text-slate-700">{t(f.label)}{SF.onFile(f, row) ? <span class="rounded-full bg-emerald-50 px-2 text-[11px] text-emerald-700">{t('on file')}</span> : <span class="rounded-full bg-amber-50 px-2 text-[11px] text-amber-700">{t('missing')}</span>}</span>
                    {input(f)}{f.help ? <span class="mt-1 block text-xs text-slate-500">{t(f.help)}</span> : null}</label>
                ))}
              </div>
            ))}
            {kind === 'clients' ? <div class="card p-4"><h2 class="mb-3 font-semibold" style={`color:${B.navy}`}>{t('Care you need')}</h2><NeedsForm service={opts.values?.cn_service ?? row.service_type} answers={parseNeeds(row.care_json)} /></div> : null}
            <button class="btn btn-p w-full !py-3 text-base" style={`background:${B.accent}`}>{t('Send details')}</button>
            <p class="text-center text-xs text-slate-400">{t('This link is only for {name}. Please do not share it.', { name: row.name })}</p>
          </form>
        )}
      </div>
    </BarePage>,
    opts.errors?.length ? 422 : 200,
  );
}

r.get('/u/:token', async (c) => {
  const found = await SF.byToken(c.get('app'), c.req.param('token'));
  if (!found) throw notFound();
  return publicPage(c, found);
});
r.post('/u/:token', async (c) => {
  const app = c.get('app');
  const found = await SF.byToken(app, c.req.param('token'));
  if (!found) throw notFound();
  const recent = await app.db.value<number>(`SELECT COUNT(*) FROM detail_updates WHERE subject_type = ? AND subject_id = ? AND created_at > datetime('now','-1 day')`, found.kind, found.row.id);
  if (Number(recent) >= 10) return publicPage(c, found, { errors: ['Too many submissions today. Please call the office.'] });
  const f = await form(c);
  try {
    const done = await SF.submit(app, found.kind, found.row, f, c.req.header('cf-connecting-ip') ?? null);
    return publicPage(c, found, { done });
  } catch (e: any) {
    if (!(e instanceof UserError)) throw e;
    const values: Record<string, string> = {};
    for (const fl of SF.allFields(found.kind)) if (fl.kind !== 'file' && fl.kind !== 'last4') values[fl.key] = String(f.get(fl.key) ?? '');
    return publicPage(c, found, { errors: Array.isArray(e.messages) ? e.messages : [e.message], values });
  }
});

void label;
export default r;
