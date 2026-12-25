// Location-locked attendance: the page staff open from a link or QR code, and the office's QR / location / today's list.
import { raw } from 'hono/html';
import { router, auth, form, forbid, notFound, num, str } from './_shared';
import { mobile, page } from '../lib/render';
import { UserError, type App } from '../lib/app';
import { resolveCoords, mapLink } from '../lib/coords';
import { dmy, label, timeIst, today } from '../lib/util';
import { PrintLayout } from '../views/layout';
import { Badge } from '../views/ui';
import { brandOf } from '../views/docs';
import { myStaff } from '../services/staffapp';
import * as Punch from '../services/punch';
import { cell, hm, minutesBetween, monthReport, type Person, isOfficeRole } from '../services/attreport';
import { attendanceCard } from '../views/attcard';
import { csv } from '../services/exports';
import { t } from '../i18n';

const r = router();

const hours = (x: string, y: string | null) => (y ? hm(minutesBetween(x, y)) : '');

/** The duty behind a nurse's own attendance link (/punch?d=…): it stays the same for as long as the duty runs */
const dutyOf = (app: App, id: number) => app.db.first<any>(
  `SELECT a.id, a.entity_id, a.branch_id, a.status, a.shift, a.duty_code, c.name AS client_name, s.name AS staff_name, s.phone AS staff_phone, s.user_id, s.id AS staff_id
   FROM assignments a JOIN clients c ON c.id = a.client_id JOIN staff_members s ON s.id = a.staff_member_id WHERE a.id = ?`, id);

async function ownLink(app: App, d: string | undefined) {
  if (!d) return null;
  const duty = await dutyOf(app, Number(d));
  if (!duty || duty.user_id !== app.user!.id) throw forbid('This attendance link belongs to another staff member.');
  return duty;
}
const query = (b?: string, d?: string) => (d ? `?d=${Number(d)}` : b ? `?b=${Number(b)}` : '');

/** The business whose attendance is being marked: from the office QR (?b=), else the person's own */
async function business(app: App, branchParam: string | null | undefined) {
  const staff = await myStaff(app);
  const mine = new Set<number>([...app.access.allEntities.map((e) => e.id), app.user!.entity_id, staff?.entity_id].filter(Boolean) as number[]);
  let id = app.access.workspace?.id ?? staff?.entity_id ?? app.user!.entity_id ?? [...mine][0];
  if (branchParam) {
    const b = await app.db.first<any>('SELECT entity_id FROM branches WHERE id = ?', Number(branchParam));
    if (!b || !mine.has(b.entity_id)) throw forbid('This QR code is for a business you do not work for.');
    id = b.entity_id;
  }
  const entity = id ? await app.db.first<any>('SELECT * FROM entities WHERE id = ?', id) : null;
  if (!entity) throw new UserError('Your login is not linked to a business. Contact the office.');
  return { entity, staff };
}

const GPS_JS = (msg: Record<string, string>) => raw(`<script>(function(){var T=${JSON.stringify(msg).replace(/</g, '\\u003c')};
document.querySelectorAll('form.punch').forEach(function(f){f.addEventListener('submit',function(e){e.preventDefault();
var b=f.querySelector('button'),old=b.innerHTML;function back(m){b.disabled=false;b.innerHTML=old;alert(m)}
if(!navigator.geolocation){back(T.req);return}b.disabled=true;b.textContent=T.getting;
navigator.geolocation.getCurrentPosition(function(p){f.lat.value=p.coords.latitude;f.lng.value=p.coords.longitude;f.accuracy.value=Math.round(p.coords.accuracy||0);f.submit()},
function(){back(T.req)},{enableHighAccuracy:true,timeout:20000,maximumAge:0})})})})();</script>`);

r.get('/punch', async (c) => {
  const app = c.get('app');
  const url = new URL(c.req.url);
  if (!app.user) return c.redirect('/login?next=' + encodeURIComponent(url.pathname + url.search));
  if (['client', 'student'].includes(app.user.role)) throw forbid();
  const b = c.req.query('b'), d = c.req.query('d');
  const duty = await ownLink(app, d);
  const { entity, staff } = await business(app, b);
  const [open, mineCard] = await Promise.all([
    Punch.openPunch(app, app.user.id),
    attendanceCard(app, { userId: app.user.id, staffId: staff?.id, office: isOfficeRole(app.user.role) }),
  ]);
  const nurse = !!duty || Punch.isNurse(app.user, staff);
  const ended = duty && duty.status !== 'active' && !open;
  const colour = brandOf(entity).navy;
  const Button = ({ mode, text, sub, main = true }: { mode: string; text: string; sub: string; main?: boolean }) => (
    <form method="post" action={`/punch${query(b, d)}`} class="punch">
      <input type="hidden" name="mode" value={mode} /><input type="hidden" name="lat" /><input type="hidden" name="lng" /><input type="hidden" name="accuracy" />
      <button class={main ? 'btn w-full flex-col !py-5 text-lg font-bold text-white' : 'btn btn-g w-full flex-col !py-3'} style={main ? `background:${colour}` : undefined}>{text}<span class="block text-xs font-normal">{sub}</span></button>
    </form>
  );
  return mobile(app, t('Mark attendance'), (
    <>
      <div class="card p-4" style={`border-top:5px solid ${brandOf(entity).accent}`}>
        <div class="text-xs uppercase tracking-wide text-slate-500">{entity.name} · {dmy(today())}</div>
        {duty ? <div class="text-sm font-semibold">{duty.duty_code} · {duty.client_name}</div> : null}
        <div class="text-lg font-semibold">{app.user.name}</div>
        <p class="mt-1 text-sm text-slate-600">{open ? t('Checked in at {name}, {time}', { name: open.place, time: timeIst(open.in_at) })
          : nurse ? t('Mark from inside the customer home (within {m} m).', { m: Punch.LOCK_M })
          : t('Mark from your office, or on field duty from the customer home (within {m} m).', { m: Punch.LOCK_M })}</p>
      </div>
      {ended ? <div class="card p-4 text-sm text-rose-700">{t('This duty has ended. Ask the office for your new link.')}</div>
        : open ? <Button mode="office" text={t('Check out')} sub="ചെക്ക് ഔട്ട്" />
        : nurse ? <Button mode="field" text={t('Check in')} sub="ചെക്ക് ഇൻ" />
        : <>
          <Button mode="office" text={t('Check in at office')} sub="ഓഫീസിൽ ചെക്ക് ഇൻ" />
          {b ? null : <Button mode="field" text={t('Field duty: check in at customer home')} sub="ഫീൽഡ് ഡ്യൂട്ടി" main={false} />}
        </>}
      {mineCard}
    </>
  ), GPS_JS({ getting: t('Getting GPS…'), req: t('Location is required. Turn on GPS and allow location.') }));
});

r.post('/punch', auth, async (c) => {
  const app = c.get('app');
  if (['client', 'student'].includes(app.user!.role)) throw forbid();
  const b = c.req.query('b'), d = c.req.query('d');
  const duty = await ownLink(app, d);
  const { entity, staff } = await business(app, b);
  const f = await form(c);
  const lat = num(f.get('lat')), lng = num(f.get('lng'));
  if (lat === null || lng === null || !(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) throw new UserError('Location is required. Turn on GPS and try again.');
  const res = await Punch.mark(app, app.user!, { lat, lng, accuracy: num(f.get('accuracy')) }, entity.id, !b && f.get('mode') === 'field' ? 'field' : 'office', staff,
    { branchId: b ? Number(b) : null, assignmentId: duty?.id ?? null });
  return app.back({ ok: res.done === 'in' ? t('Checked in at {name}.', { name: res.place }) : t('Checked out from {name}.', { name: res.place }) }, `/punch${query(b, d)}`);
});

/* ============================ office: QR codes, office location, today's list ============================ */
const officeOnly = (app: App) => {
  if (!app.user) return false;
  if (!(app.can('payroll') || app.can('staff.approve'))) throw forbid();
  return true;
};
const maySetLocation = (app: App) => ['owner', 'entity_admin', 'branch_manager'].includes(app.user!.role);

r.get('/attendance-points', auth, async (c) => {
  const app = c.get('app');
  officeOnly(app);
  const want = c.req.query('date') ?? '';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(want) && want <= today() ? want : today();
  const s = app.access.scope('p');
  const d = app.access.scope('a');
  const ids = app.access.branches.map((x) => x.id);
  const [offices, rows, missing, noLocation, links] = await Promise.all([
    app.db.all<any>(`SELECT b.*, e.name AS entity_name FROM branches b JOIN entities e ON e.id = b.entity_id WHERE b.active = 1 AND b.id IN (SELECT value FROM json_each(?)) ORDER BY b.entity_id, b.name`, JSON.stringify(ids)),
    app.db.all<any>(`SELECT p.*, u.name AS person, u.role FROM punches p JOIN users u ON u.id = p.user_id WHERE p.date = ? AND ${s.sql} ORDER BY p.in_at`, date, ...s.params),
    app.db.all<any>(`SELECT a.id, a.shift, s.name AS staff_name, c.name AS client_name FROM assignments a JOIN staff_members s ON s.id = a.staff_member_id JOIN clients c ON c.id = a.client_id
      WHERE a.status = 'active' AND a.shift != '24h' AND a.start_date <= ? AND ${d.sql}
      AND NOT EXISTS (SELECT 1 FROM punches p WHERE p.assignment_id = a.id AND p.date = ?) ORDER BY s.name`, date, ...d.params, date),
    app.db.all<any>(`SELECT DISTINCT c.id, c.name FROM assignments a JOIN clients c ON c.id = a.client_id WHERE a.status = 'active' AND a.shift != '24h' AND (c.lat IS NULL OR c.lng IS NULL) AND ${d.sql} ORDER BY c.name`, ...d.params),
    app.db.all<any>(`SELECT a.id, a.duty_code, s.name AS staff_name, c.name AS client_name FROM assignments a JOIN staff_members s ON s.id = a.staff_member_id JOIN clients c ON c.id = a.client_id
      WHERE a.status = 'active' AND a.shift != '24h' AND ${d.sql} ORDER BY s.name`, ...d.params),
  ]);
  const origin = new URL(c.req.url).origin;
  return page(app, t('QR & location attendance'), (
    <>
      <div class="mb-4"><h1 class="text-xl font-semibold">{t('QR & location attendance')}</h1>
        <p class="text-sm text-slate-500">{t('Staff open the link or scan the QR, sign in once, and tap Check in. It works only within {m} m of the office, or of the customer home for nurses and field duty.', { m: Punch.LOCK_M })}</p></div>
      <a class="btn btn-g mb-4" href="/attendance-report">{t('Monthly attendance report')}</a>
      <div class="grid gap-4 lg:grid-cols-2">
        {offices.map((o) => (
          <div class="card p-4">
            <div class="font-semibold">{o.entity_name} · {o.name} {t('office')}</div>
            <div class="mt-1 text-sm">{o.lat != null && o.lng != null
              ? <>{t('Office location saved')} · <a class="text-teal-700 underline" target="_blank" rel="noopener" href={mapLink(o.lat, o.lng)}>{t('See on map')}</a></>
              : <span class="font-medium text-rose-600">{t('Office location not saved: staff cannot check in here yet.')}</span>}</div>
            <div class="mt-2 break-all rounded-lg bg-slate-50 p-2 text-xs">{origin}/punch?b={o.id}</div>
            <div class="mt-3 flex flex-wrap gap-2"><a class="btn btn-p" href={`/attendance-points/${o.id}/qr`} target="_blank">{t('Print QR code')}</a></div>
            {maySetLocation(app) ? (
              <details class="mt-3 text-sm" open={o.lat == null}><summary class="cursor-pointer font-medium text-slate-700">{t('Set office location')}</summary>
                <form method="post" action={`/attendance-points/${o.id}/location`} class="mt-2 flex flex-wrap gap-2">
                  <input name="coords" required class="inp min-w-0 flex-1" placeholder="11.2588, 75.7804 / Google Maps link" />
                  <button type="button" class="btn btn-g" onclick="var i=this.previousElementSibling,b=this;b.disabled=true;navigator.geolocation.getCurrentPosition(function(p){i.value=p.coords.latitude.toFixed(6)+', '+p.coords.longitude.toFixed(6);b.disabled=false},function(){alert('Could not get the location.');b.disabled=false},{enableHighAccuracy:true,timeout:15000,maximumAge:0})">{t('My location')}</button>
                  <button class="btn btn-p">{t('Save')}</button>
                </form>
                <p class="mt-1 text-xs text-slate-500">{t('Stand inside the office and tap My location, then Save.')}</p>
              </details>
            ) : null}
          </div>
        ))}
      </div>

      {links.length ? (
        <div class="card mt-4 p-4 text-sm"><b>{t('Nurse attendance links (one per duty)')}</b>
          <div class="mt-1 divide-y divide-slate-100">{links.map((x) => <div class="flex flex-wrap items-center justify-between gap-2 py-1.5"><span>{x.staff_name} <span class="text-slate-500">· {x.client_name} · {x.duty_code}</span></span><a class="btn btn-g !py-1 text-xs" href={`/attendance-points/duty/${x.id}`}>{t('Link / QR')}</a></div>)}</div></div>
      ) : null}

      {noLocation.length ? (
        <div class="card mt-4 border-amber-300 p-4 text-sm"><b class="text-amber-800">{t('Customer location missing — their shift nurses cannot check in:')}</b>
          <div class="mt-1 flex flex-wrap gap-x-4 gap-y-1">{noLocation.map((x) => <a class="text-teal-700 underline" href={`/m/clients/${x.id}/edit`}>{x.name}</a>)}</div></div>
      ) : null}

      <div class="card mt-4 overflow-x-auto">
        <div class="flex flex-wrap items-center gap-3 p-4"><b>{t('Marked on {d}', { d: dmy(date) })}</b>
          <form class="ml-auto"><input type="date" name="date" value={date} max={today()} class="inp" onchange="this.form.submit()" /></form></div>
        <table class="tbl w-full"><thead><tr><th>{t('Staff')}</th><th>{t('Place')}</th><th>{t('In time')}</th><th>{t('Out time')}</th><th>{t('Hours')}</th><th>{t('Distance')}</th></tr></thead><tbody>
          {rows.length ? rows.map((p) => <tr><td>{p.person}<div class="text-xs text-slate-500">{label(p.role)}</div></td><td>{p.place} <Badge v={p.kind === 'office' ? 'office' : 'customer'} tone="slate" /></td>
            <td>{timeIst(p.in_at)}</td><td>{p.out_at ? timeIst(p.out_at) : '—'}</td><td>{hours(p.in_at, p.out_at) || '—'}</td><td>{p.in_distance != null ? `${p.in_distance} m` : '—'}</td></tr>)
            : <tr><td colspan={6} class="text-slate-500">{t('Nothing marked yet.')}</td></tr>}
        </tbody></table>
      </div>

      {missing.length ? (
        <div class="card mt-4 p-4 text-sm"><b>{t('Shift duties not checked in on {d}', { d: dmy(date) })} ({missing.length})</b>
          <div class="mt-1 divide-y divide-slate-100">{missing.map((x) => <a class="block py-1.5" href={`/m/duties/${x.id}`}>{x.staff_name} <span class="text-slate-500">· {x.client_name} · {label(x.shift)}</span></a>)}</div></div>
      ) : null}
    </>
  ));
});

r.get('/attendance-points/duty/:id{[0-9]+}', auth, async (c) => {
  const app = c.get('app');
  if (!(app.can('care') || app.can('payroll') || app.can('staff.approve'))) throw forbid();
  const s = app.access.scope('a');
  const duty = await dutyOf(app, Number(c.req.param('id')));
  if (!duty || !(await app.db.first(`SELECT 1 AS x FROM assignments a WHERE a.id = ? AND ${s.sql}`, duty.id, ...s.params))) throw notFound();
  if (duty.shift === '24h') throw new UserError('24-hour duties do not need an attendance link: they are marked present every day.');
  const link = `${new URL(c.req.url).origin}/punch?d=${duty.id}`;
  const msg = `${duty.staff_name}, mark your attendance for ${duty.client_name} (${duty.duty_code}) with this link every day, from inside the home:\n${link}\nഈ ലിങ്ക് ഉപയോഗിച്ച് ദിവസവും ഹാജർ രേഖപ്പെടുത്തുക.`;
  const phone = String(duty.staff_phone ?? '').replace(/\D/g, '').slice(-10);
  if (c.req.query('print')) {
    const e = await app.db.first<any>('SELECT * FROM entities WHERE id = ?', duty.entity_id);
    const B = brandOf(e);
    return c.html(
      <PrintLayout title={t('Attendance link')} color={B.navy}>
        <div style={`text-align:center;border:6px solid ${B.accent};border-radius:18px;padding:32px 20px`}>
          <div style={`font-size:28px;font-weight:800;color:${B.navy}`}>{e.name}</div>
          <div style="font-size:18px;font-weight:700;margin-top:6px">{duty.staff_name}</div>
          <div>{duty.duty_code} · {duty.client_name}</div>
          <div id="qr" style="display:flex;justify-content:center;margin:22px 0"></div>
          <div style="font-size:12px;word-break:break-all">{link}</div>
        </div>
        <script src="/vendor/qrcode.min.js"></script>
        {raw(`<script>new QRCode(document.getElementById('qr'),{text:${JSON.stringify(link)},width:280,height:280});</script>`)}
      </PrintLayout>,
    );
  }
  return page(app, t('Attendance link'), (
    <div class="card mx-auto max-w-md p-5 text-center">
      <h1 class="text-lg font-semibold">{duty.staff_name}</h1>
      <p class="text-sm text-slate-500">{duty.duty_code} · {duty.client_name} · {label(duty.shift)}</p>
      <div id="qr" class="my-4 flex justify-center"></div>
      <div class="break-all rounded-lg bg-slate-50 p-2 text-xs">{link}</div>
      {duty.user_id ? null : <p class="mt-3 rounded-lg bg-amber-50 p-2 text-sm text-amber-800">{t('This staff member has no app login yet. Create it from the staff profile first.')} <a class="underline" href={`/m/staff/${duty.staff_id}`}>{t('Open')}</a></p>}
      <div class="mt-3 grid gap-2">
        <a class="btn w-full !bg-[#25D366] text-white" target="_blank" rel="noopener" href={`https://wa.me/${phone.length === 10 ? '91' + phone : ''}?text=${encodeURIComponent(msg)}`}>{t('Send on WhatsApp')}</a>
        <a class="btn btn-g" target="_blank" href={`/attendance-points/duty/${duty.id}?print=1`}>{t('Print / save PDF')}</a>
      </div>
      <p class="mt-3 text-xs text-slate-500">{t('The same link works every day until this duty ends. The nurse signs in once; it marks only within {m} m of the customer home.', { m: Punch.LOCK_M })}</p>
      <script src="/vendor/qrcode.min.js"></script>
      {raw(`<script>new QRCode(document.getElementById('qr'),{text:${JSON.stringify(link)},width:220,height:220});</script>`)}
    </div>
  ));
});

r.get('/attendance-points/:id{[0-9]+}/qr', auth, async (c) => {
  const app = c.get('app');
  officeOnly(app);
  const b = app.access.branchById(Number(c.req.param('id')));
  if (!b) throw notFound();
  const e = await app.db.first<any>('SELECT * FROM entities WHERE id = ?', b.entity_id);
  const B = brandOf(e);
  const link = `${new URL(c.req.url).origin}/punch?b=${b.id}`;
  return c.html(
    <PrintLayout title={t('Attendance QR')} color={B.navy}>
      <div style={`text-align:center;border:6px solid ${B.accent};border-radius:18px;padding:32px 20px`}>
        <div style={`font-size:30px;font-weight:800;color:${B.navy}`}>{e.name}</div>
        <div style="font-size:18px">{b.name} {t('office')}</div>
        <div style={`margin:18px 0 6px;font-size:22px;font-weight:700;color:${B.navy}`}>Scan to mark attendance<br />ഹാജർ രേഖപ്പെടുത്താൻ സ്കാൻ ചെയ്യുക</div>
        <div id="qr" style="display:flex;justify-content:center;margin:18px 0"></div>
        <div style="font-size:12px;word-break:break-all">{link}</div>
      </div>
      <script src="/vendor/qrcode.min.js"></script>
      {raw(`<script>new QRCode(document.getElementById('qr'),{text:${JSON.stringify(link)},width:300,height:300});</script>`)}
    </PrintLayout>,
  );
});

r.post('/attendance-points/:id{[0-9]+}/location', auth, async (c) => {
  const app = c.get('app');
  officeOnly(app);
  if (!maySetLocation(app)) throw forbid('Only a manager or admin can set the office location.');
  const b = app.access.branchById(Number(c.req.param('id')));
  if (!b) throw notFound();
  const at = await resolveCoords(str((await form(c)).get('coords')) ?? '');
  if (!at) throw new UserError('That is not a location. Tap My location, or paste "11.2588, 75.7804" or a Google Maps link.');
  await app.patch('branches', b.id, { lat: at.lat, lng: at.lng });
  return app.back({ ok: 'Office location saved.' }, '/attendance-points');
});

/* ============================ monthly report: everyone except 24-hour live-in nurses ============================ */
r.get('/attendance-report', auth, async (c) => {
  const app = c.get('app');
  officeOnly(app);
  const want = c.req.query('month') ?? '';
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(want) && want <= today().slice(0, 7) ? want : today().slice(0, 7);
  const who = c.req.query('who') === 'office' || c.req.query('who') === 'nurse' ? (c.req.query('who') as 'office' | 'nurse') : '';
  const rep = await monthReport(app, month);
  const people = rep.people.filter((x) => !who || x.group === who);
  const one = people.find((x) => x.key === c.req.query('person'));
  const entity = app.access.workspace?.name ?? '';
  const group = (x: Person) => (x.group === 'office' ? 'Office / field staff' : 'Shift nurse');

  const download = c.req.query('download');
  if (download === 'summary' || download === 'daily') {
    const rows = download === 'summary'
      ? [['Name', 'Type', 'Role / staff code', 'Days present', 'Total hours', 'Days without check-out'],
        ...people.map((x) => [x.name, group(x), x.detail, x.present, (x.minutes / 60).toFixed(2), x.missedOut])]
      : [['Date', 'Name', 'Type', 'Place', 'In', 'Out', 'Hours', 'Distance (m)', 'Office mark'],
        ...(one ? [one] : people).flatMap((x) => [...x.days.values()].sort((m, n) => m.date.localeCompare(n.date)).flatMap((d) => d.ins.length
          ? d.ins.map((i) => [dmy(d.date), x.name, group(x), i.place, timeIst(i.in_at), i.out_at ? timeIst(i.out_at) : '', i.out_at ? (minutesBetween(i.in_at, i.out_at) / 60).toFixed(2) : '', i.in_distance ?? '', d.mark ? label(d.mark) : ''])
          : [[dmy(d.date), x.name, group(x), '', '', '', '', '', d.mark ? label(d.mark) : '']]))];
    return new Response(csv(rows), { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="attendance-${download}-${month}.csv"` } });
  }

  const q = (extra: Record<string, string> = {}) => '/attendance-report?' + new URLSearchParams({ month, ...(who ? { who } : {}), ...extra }).toString();
  return page(app, t('Attendance report'), (
    <>
      <div class="mb-4 flex flex-wrap items-end gap-3">
        <div><h1 class="text-xl font-semibold">{t('Attendance report')}</h1>
          <p class="text-sm text-slate-500">{entity} · {t('Office staff, shift nurses and field duty. 24-hour duty nurses are not included.')}</p></div>
        <form class="ml-auto flex flex-wrap gap-2">
          <input type="month" name="month" value={month} max={today().slice(0, 7)} class="inp !w-auto" onchange="this.form.submit()" />
          <select name="who" class="inp !w-auto" onchange="this.form.submit()"><option value="">{t('Everyone')}</option><option value="office" selected={who === 'office'}>{t('Office / field staff')}</option><option value="nurse" selected={who === 'nurse'}>{t('Shift nurses')}</option></select>
        </form>
      </div>
      <div class="mb-3 flex flex-wrap gap-2">
        <a class="btn btn-p" href={q({ download: 'summary' })}>{t('Download summary (Excel)')}</a>
        <a class="btn btn-g" href={q({ download: 'daily' })}>{t('Download daily in / out (Excel)')}</a>
        <a class="btn btn-g" href="/attendance-points">{t('QR & location attendance')}</a>
      </div>

      {one ? (
        <div class="card mb-4 overflow-x-auto" id="person">
          <div class="flex flex-wrap items-center gap-3 p-4"><b>{one.name}</b><span class="text-sm text-slate-500">{one.detail}</span>
            <a class="btn btn-g ml-auto !py-1 text-xs" href={q({ person: one.key, download: 'daily' })}>{t('Download')}</a><a class="text-sm text-teal-700" href={q()}>{t('Close')}</a></div>
          <table class="tbl w-full"><thead><tr><th>{t('Date')}</th><th>{t('Place')}</th><th>{t('In time')}</th><th>{t('Out time')}</th><th>{t('Hours')}</th><th>{t('Distance')}</th></tr></thead><tbody>
            {[...one.days.values()].sort((x, y) => x.date.localeCompare(y.date)).flatMap((d) => d.ins.length
              ? d.ins.map((i) => <tr><td>{dmy(d.date)}</td><td>{i.place}</td><td>{timeIst(i.in_at)}</td><td>{i.out_at ? timeIst(i.out_at) : '—'}</td><td>{hours(i.in_at, i.out_at) || '—'}</td><td>{i.in_distance != null ? `${i.in_distance} m` : '—'}</td></tr>)
              : [<tr><td>{dmy(d.date)}</td><td colspan={5}><Badge v={d.mark ?? ''} /> <span class="text-xs text-slate-500">{t('marked by the office')}</span></td></tr>])}
            {one.days.size ? null : <tr><td colspan={6} class="text-slate-500">{t('Nothing marked yet.')}</td></tr>}
          </tbody></table>
        </div>
      ) : null}

      <div class="card overflow-x-auto">
        <table class="tbl w-full text-center" data-no-cards>
          <thead><tr><th class="sticky left-0 bg-white text-left">{t('Staff')}</th><th>{t('Days')}</th><th>{t('Hours')}</th>
            {rep.days.map((d) => <th class="!px-1" style={new Date(d + 'T00:00:00Z').getUTCDay() === 0 ? 'color:#e11d48' : undefined}>{Number(d.slice(8))}</th>)}</tr></thead>
          <tbody>
            {people.map((x) => (
              <tr>
                <td class="sticky left-0 whitespace-nowrap bg-white text-left"><a class="font-medium text-teal-700" href={q({ person: x.key }) + '#person'}>{x.name}</a><div class="text-xs text-slate-500">{x.detail}</div></td>
                <td class="font-semibold">{x.present}</td><td class="whitespace-nowrap">{x.minutes ? hm(x.minutes) : '—'}</td>
                {rep.days.map((d) => { const v = cell(x.days.get(d)); return <td class="!px-1 text-xs" style={v.tone || undefined}>{v.text}</td>; })}
              </tr>
            ))}
            {people.length ? null : <tr><td colspan={rep.days.length + 3} class="text-slate-500">{t('Nothing marked yet.')}</td></tr>}
          </tbody>
        </table>
      </div>
      <p class="mt-2 text-xs text-slate-500">{t('A number is the hours worked. in = still at work. ! = no check-out. P, ½, A, L = marked by the office.')}</p>
    </>
  ));
});

export default r;
