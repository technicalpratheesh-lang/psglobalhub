// Phone staff app home for nurses, internal staff and coordinators (installable to the home screen).
import { NeedsSummary } from '../views/careneeds';
import { parseNeeds } from '../lib/careneeds';
import { raw } from 'hono/html';
import { router, auth, form, num, str } from './_shared';
import { mobile } from '../lib/render';
import { UserError } from '../lib/app';
import { FIELD_ALLOWANCE, VISIT_TYPES } from '../lib/config';
import { dmy, label, nowUtc, timeIst, today } from '../lib/util';
import { homePath } from '../lib/auth';
import { myStaff, openDutiesFor, monthDays, summarise } from '../services/staffapp';
import { Badge } from '../views/ui';
import * as Field from '../services/field';
import { t } from '../i18n';

const r = router();

r.get('/field', auth, async (c) => {
  const app = c.get('app');
  const u = app.user!;
  if (!['nurse', 'staff', 'field_coordinator', 'care_coordinator', 'branch_manager', 'entity_admin', 'owner'].includes(u.role)) return c.redirect(homePath(u.role));
  const st = await myStaff(app);
  const pending = st?.approval === 'pending';
  const duty = pending ? null : await Field.activeDuty(app, u);
  const todayAtt = duty ? await app.db.first('SELECT * FROM attendances WHERE assignment_id = ? AND date = ?', duty.id, today()) : null;
  const openAtt = duty ? await Field.openCheckIn(app, duty.id) : null; // may be yesterday's, on a night shift
  const recent = duty ? await app.db.all('SELECT * FROM attendances WHERE assignment_id = ? ORDER BY date DESC LIMIT 7', duty.id) : [];
  const isCoord = ['field_coordinator', 'care_coordinator'].includes(u.role);
  const open = isCoord ? await app.db.first(`SELECT v.*, c.name AS client_name FROM field_visits v LEFT JOIN clients c ON c.id = v.client_id WHERE v.user_id = ? AND v.status = 'open'`, u.id) : null;
  const visits = isCoord ? await app.db.all(`SELECT v.*, c.name AS client_name FROM field_visits v LEFT JOIN clients c ON c.id = v.client_id WHERE v.user_id = ? AND v.started_at >= ? ORDER BY v.started_at DESC`, u.id, nowUtc(new Date(Date.now() - 86400_000))) : [];
  const clients = isCoord ? await app.db.all(`SELECT id, name, location, patient_name FROM clients WHERE branch_id = ? AND status = 'active' ORDER BY name`, u.branch_id) : [];
  const jobs = st && st.staff_type === 'nurse' && st.approval === 'approved' ? (await openDutiesFor(app, st)).length : 0;
  const internal = st?.staff_type === 'internal' && st.approval === 'approved';
  const todayLog = internal ? await app.db.first('SELECT * FROM work_logs WHERE staff_member_id = ? AND date = ?', st!.id, today()) : null;
  const month = internal ? summarise(await monthDays(app, st, today())) : null;
  const reportedToday = duty ? await app.db.value(`SELECT id FROM patient_visits WHERE user_id = ? AND client_id = ? AND visit_at >= ? LIMIT 1`, u.id, duty.client_id, today()) : 1;
  const updates = await app.db.all(`SELECT * FROM alerts WHERE user_id = ? AND created_at >= ? ORDER BY id DESC LIMIT 5`, u.id, nowUtc(new Date(Date.now() - 14 * 86400_000)));
  const checks = await app.db.all<any>(`SELECT h.*, c.name AS client_name, c.location, c.phone AS client_phone, c.address, c.lat, c.lng FROM home_checks h JOIN clients c ON c.id = h.client_id
    WHERE h.assigned_user_id = ? AND h.status IN ('assigned','sent_back') ORDER BY COALESCE(h.due_on, '9999'), h.id LIMIT 20`, u.id);
  const gps = (extra = '') => <><input type="hidden" name="lat" /><input type="hidden" name="lng" />{extra ? <input type="hidden" name="accuracy" /> : null}</>;
  const Tile = ({ href, icon, text, sub }: { href: string; icon: string; text: string; sub?: string }) => (
    <a href={href} class="card flex items-center gap-3 p-3 active:scale-[.98]"><span class="grid h-10 w-10 place-items-center rounded-xl bg-teal-50 text-teal-700"><i data-lucide={icon} class="h-5 w-5"></i></span><span class="min-w-0"><span class="block text-sm font-semibold">{t(text)}</span>{sub ? <span class="block text-xs text-slate-500">{sub}</span> : null}</span></a>
  );

  return mobile(app, t('Staff app'), (
    <div x-data="field()" x-init="init()" class="space-y-4">
      {pending ? (
        <div class="card border-amber-300 bg-amber-50 p-4">
          <div class="text-lg font-semibold text-amber-900">{t('Waiting for approval')}</div>
          <p class="mt-1 text-sm text-amber-900">{t('Your registration is with the office. Once a manager approves it you can see and apply for open duties here.')}<span class="block text-xs">ഓഫീസ് അംഗീകരിച്ചാൽ ഇവിടെ ഡ്യൂട്ടികൾ കാണാം.</span></p>
          <a href="/me" class="btn btn-p mt-3 w-full">{t('Check my details and documents')}</a>
        </div>
      ) : null}
      {pending && st?.interview_at ? <div class="card border-teal-300 p-4 text-sm"><b>{t('Interview')}:</b> {dmy(String(st.interview_at).slice(0, 10))} {String(st.interview_at).slice(11, 16)} · {t(label(st.interview_mode ?? ''))}{st.interview_link ? <a class="btn btn-p mt-2 w-full" href={st.interview_link} target="_blank" rel="noopener">{t('Join video call')}</a> : null}</div> : null}
      {st?.approval === 'approved' && st.staff_type === 'nurse' && !st.agreement_accepted_at ? <a href="/me/agreement" class="card block border-teal-400 bg-teal-50 p-4"><div class="font-semibold text-teal-900">{t('You are approved! Accept the staff agreement to confirm joining')}</div><div class="text-xs text-teal-800">ജോലി കരാർ അംഗീകരിക്കുക →</div></a> : null}
      {st?.approval === 'rejected' ? <div class="card p-4 text-sm text-rose-700">{t('Your registration was not accepted. Contact the office.')}</div> : null}

      {checks.length ? (
        <div class="card border-teal-300 p-4">
          <div class="mb-2 font-semibold">{t('Home checks to do')} <span class="rounded-full bg-teal-600 px-2 text-xs text-white">{checks.length}</span></div>
          {checks.map((h: any) => (
            <div class="border-t border-slate-100 py-2 text-sm first:border-0">
              <div class="flex items-center gap-2"><b>{h.client_name}</b>{h.status === 'sent_back' ? <span class="rounded bg-amber-100 px-1.5 text-[11px] text-amber-800">{t('sent back')}</span> : null}{h.due_on ? <span class={`ml-auto text-xs ${h.due_on < today() ? 'text-rose-600' : 'text-slate-500'}`}>{t('by')} {dmy(h.due_on)}</span> : null}</div>
              <div class="text-xs text-slate-500">{[h.location, h.address].filter(Boolean).join(' · ')}</div>
              {h.instructions || h.verify_note ? <div class="text-xs text-amber-800">{h.verify_note ?? h.instructions}</div> : null}
              <div class="mt-1 flex gap-2">
                <a class="btn btn-p !py-1 text-xs" href={`/care/assess/new?client_id=${h.client_id}`}>{t('Fill the assessment')}</a>
                {h.client_phone ? <a class="btn btn-g !py-1 text-xs" href={`tel:${h.client_phone}`}>{t('Call')}</a> : null}
                {h.lat != null ? <a class="btn btn-g !py-1 text-xs" href={`https://www.google.com/maps/dir/?api=1&destination=${h.lat},${h.lng}`} target="_blank" rel="noopener">{t('Directions')}</a> : null}
              </div>
            </div>
          ))}
        </div>) : null}

      {updates.length ? (
        <div class="card p-4"><div class="mb-1 text-xs uppercase tracking-wide text-slate-500">{t('Updates')}</div>
          {updates.map((a) => <a href={a.url ?? '#'} class="block border-t border-slate-100 py-2 text-sm first:border-0">{a.title}<span class="block text-xs text-slate-400">{dmy(a.created_at, true)}</span></a>)}
        </div>) : null}

      {duty ? (
        <div class="card p-4">
          <div class="text-xs uppercase tracking-wide text-slate-500">{t('Your duty')}</div>
          <div class="text-lg font-semibold">{duty.client_name}</div>
          <div class="text-sm text-slate-600">{duty.patient_name ? `${t('Patient')}: ${duty.patient_name} · ` : ''}{duty.client_location}</div>
          <div class="mt-1 text-xs text-slate-500">{duty.duty_code} · {label(duty.shift)} · {t('since {d}', { d: dmy(duty.start_date) })}</div>
          {duty.client_lat ? <a class="mt-1 inline-block text-sm text-teal-700 underline" href={`https://www.google.com/maps/dir/?api=1&destination=${duty.client_lat},${duty.client_lng}`}>{t('Directions')}</a> : null}
          {duty.care_json && duty.care_json !== '{}' ? <details class="mt-2 text-sm"><summary class="cursor-pointer text-slate-600">{t('Job details for this duty')}</summary><div class="mt-2"><NeedsSummary service={duty.service_type} answers={parseNeeds(duty.care_json)} /></div></details> : null}
          {duty.scope ? <details class="mt-2 text-sm"><summary class="cursor-pointer text-slate-600">{t('Duty scope')}</summary><p class="mt-1 whitespace-pre-line">{duty.scope}</p></details> : null}
          <div class="mt-4 grid grid-cols-2 gap-3">
            <form method="post" action="/field/check-in" class="gps-form">{gps('acc')}
              <button class="btn btn-p w-full" disabled={!!todayAtt?.check_in_at || duty.start_date > today()}>{todayAtt?.check_in_at ? `${t('Checked in')} ${timeIst(todayAtt.check_in_at)}` : t('Check in')}</button></form>
            <form method="post" action="/field/check-out" class="gps-form">{gps('acc')}
              <button class="btn btn-g w-full" disabled={!openAtt}>{!openAtt && todayAtt?.check_out_at ? `${t('Checked out')} ${timeIst(todayAtt.check_out_at)}` : t('Check out')}</button></form>
          </div>
          {!reportedToday ? <a href={`/care/start?client_id=${duty.client_id}&tab=1`} class="mt-3 flex items-center gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900"><i data-lucide="clipboard-plus" class="h-5 w-5 shrink-0"></i><span>{t('No visit report for today yet. Tap to record BP, sugar and care given.')}<span class="block text-xs">ഇന്നത്തെ വിസിറ്റ് റിപ്പോർട്ട് ഇതുവരെ നൽകിയിട്ടില്ല.</span></span></a> : null}
          <div class="mt-3 grid grid-cols-2 gap-3">
            <a href={`/care/start?client_id=${duty.client_id}`} class="btn btn-g w-full text-sm">{t('Patient care card')}<span class="block text-[11px] font-normal">പേഷ്യന്റ് കെയർ കാർഡ്</span></a>
            <a href={`/care/assess/new?client_id=${duty.client_id}`} class="btn btn-g w-full text-sm">{t('Care assessment')}<span class="block text-[11px] font-normal">വിലയിരുത്തൽ</span></a>
            <a href={`/bills/new?client_id=${duty.client_id}`} class="btn btn-g col-span-2 w-full text-sm">{t('Make a bill')}<span class="block text-[11px] font-normal">ബിൽ ഉണ്ടാക്കി വാട്ട്‌സ്ആപ്പിൽ അയക്കുക</span></a>
          </div>
          {recent.length ? (
            <table class="tbl mt-4 w-full"><tr><th>{t('Date')}</th><th>{t('Status')}</th><th>{t('In time')}</th><th>{t('Out time')}</th></tr>
              {recent.map((a) => <tr><td>{dmy(a.date)}</td><td>{label(a.status)}</td><td>{a.check_in_at ? timeIst(a.check_in_at) : '—'}</td><td>{a.check_out_at ? timeIst(a.check_out_at) : '—'}</td></tr>)}
            </table>
          ) : null}
        </div>
      ) : st?.staff_type === 'nurse' && st.approval === 'approved' ? (
        <div class="card p-4 text-sm text-slate-600">{t('No active duty is assigned to you right now.')}
          <a href="/jobs" class="btn btn-p mt-3 w-full">{t('See open duties')}{jobs ? ` (${jobs})` : ''}</a></div>
      ) : null}

      {internal ? (
        <div class="card p-4">
          <div class="text-xs uppercase tracking-wide text-slate-500">{t('Today')} · {dmy(today())}</div>
          {todayLog ? <div class="mt-1 text-sm">{t('Work entry')}: <b>{todayLog.in_time}–{todayLog.out_time}</b> · <Badge v={todayLog.status === 'approved' ? 'present' : todayLog.status} /></div>
            : <div class="mt-1 text-sm text-amber-700">{t('No work entry for today yet. A day without an entry counts as absent.')}</div>}
          <a href="/worklog" class="btn btn-p mt-3 w-full">{todayLog ? t('Change today\'s entry') : t('Enter today\'s work')}<span class="block text-[11px] font-normal">ഇന്നത്തെ ജോലി രേഖപ്പെടുത്തുക</span></a>
          {month ? <div class="mt-3 grid grid-cols-3 gap-2 text-center text-xs"><div class="rounded-lg bg-emerald-50 p-2">{t('Present')}<b class="block text-lg">{month.present}</b></div><div class="rounded-lg bg-amber-50 p-2">{t('Pending')}<b class="block text-lg">{month.pending}</b></div><div class="rounded-lg bg-rose-50 p-2">{t('Absent')}<b class="block text-lg">{month.absent}</b></div></div> : null}
        </div>
      ) : null}

      {!pending ? (
        <div class="grid grid-cols-2 gap-3">
          {st?.staff_type === 'nurse' && st.approval === 'approved' ? <Tile href="/jobs" icon="briefcase-medical" text="Open duties" sub={jobs ? t('{n} open', { n: jobs }) : undefined} /> : null}
          {internal ? <Tile href="/worklog" icon="clipboard-pen" text="Daily work" /> : null}
          <Tile href="/bills" icon="receipt" text="Bills" sub={t('Make & send on WhatsApp')} />
          <Tile href="/my-reports" icon="file-heart" text="My reports" />
          <Tile href="/punch" icon="map-pin" text="Mark attendance" sub={t('At the office or customer home')} />
          {st ? <Tile href="/me/work" icon="calendar-days" text="My duties" sub={t('Attendance & leave')} /> : null}
          {st ? <Tile href="/me/pay" icon="wallet" text="My pay" sub={t('Slips & payments')} /> : null}
          {st ? <Tile href="/me/reviews" icon="star" text="My reviews" /> : null}
          <Tile href="/me" icon="user-round" text="My profile" />
        </div>
      ) : null}

      {isCoord ? (
        <div class="card p-4">
          <div class="mb-2 font-semibold">{t('Patient care card')}</div>
          <form method="get" action="/care/start" class="flex gap-2"><select name="client_id" required class="inp">{clients.map((cl) => <option value={cl.id}>{cl.name}{cl.patient_name ? ` · ${cl.patient_name}` : ''}</option>)}</select><button class="btn btn-p">{t('Open')}</button></form>
        </div>) : null}

      {isCoord ? (
        <div class="card p-4">
          <div class="mb-2 font-semibold">{t('Field visits today')}</div>
          {open ? (
            <>
              <div class="rounded-xl bg-sky-50 p-3 text-sm">{t('In progress')}: <b>{label(open.work_type)}</b> · {open.client_name ?? open.institution} · {t('since {d}', { d: timeIst(open.started_at) })}</div>
              <form method="post" enctype="multipart/form-data" action={`/field/visit/${open.id}/end`} class="gps-form mt-3 space-y-3">{gps()}
                <textarea name="outcome" required rows={3} class="inp" placeholder={t('What happened? Outcome, next action…')}></textarea>
                <label class="block text-sm">{t('Photo / evidence')}<input type="file" name="evidence" accept="image/*,application/pdf" capture="environment" class="inp mt-1" /></label>
                <label class="block text-sm">{t('Follow-up date')}<input type="date" name="follow_up_on" class="inp mt-1" /></label>
                <button class="btn btn-p w-full">{t('Finish & submit visit')}</button>
              </form>
            </>
          ) : (
            <form method="post" action="/field/visit" class="gps-form space-y-3">{gps()}
              <select name="work_type" required class="inp">{Object.entries(VISIT_TYPES).map(([k, v]) => <option value={k}>{t(v)}</option>)}</select>
              <select name="client_id" class="inp"><option value="">{t('Client (optional)')}</option>{clients.map((cl) => <option value={cl.id}>{cl.name} · {cl.location ?? ''}</option>)}</select>
              <input name="institution" class="inp" placeholder={t('Or institution / place')} />
              <button class="btn btn-p w-full">{t('Start visit here')}</button>
            </form>
          )}
          {visits.length ? (
            <>
              <table class="tbl mt-3 w-full">{visits.map((v) => <tr><td>{timeIst(v.started_at)}</td><td>{label(v.work_type)}<div class="text-xs text-slate-500">{v.client_name ?? v.institution}</div></td><td><Badge v={v.status} /></td></tr>)}</table>
              <p class="mt-2 text-xs text-slate-500">{t('Submit your daily report by 4 PM. Allowance: ₹{a}/day + ₹{b} per approved client visit.', { a: FIELD_ALLOWANCE.perDay, b: FIELD_ALLOWANCE.perVisit })}</p>
            </>
          ) : null}
        </div>
      ) : null}

      {!pending ? (
        <details class="card p-4">
          <summary class="flex cursor-pointer items-center gap-3">
            <span class="relative flex h-3 w-3"><span x-show="sharing" class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span><span {...{ ':class': "sharing ? 'bg-emerald-500' : 'bg-slate-300'" }} class="relative inline-flex h-3 w-3 rounded-full"></span></span>
            <span class="font-semibold">{t('Live location (optional)')}</span><span class="ml-auto text-xs text-slate-500" x-text={`sharing ? ${JSON.stringify(t('Sharing live location'))} : ${JSON.stringify(t('Location sharing is off'))}`}></span>
          </summary>
          <div class="mt-3 flex items-center gap-3">
            <div class="text-xs text-slate-500" x-text="status"></div>
            <button type="button" {...{ '@click': 'sharing ? stop() : start()', ':class': "sharing ? 'btn-g' : 'btn-p'" }} class="btn ml-auto !py-2 text-sm" x-text={`sharing ? ${JSON.stringify(t('Stop'))} : ${JSON.stringify(t('Start'))}`}></button>
          </div>
          <p class="mt-2 text-xs text-slate-500">{t('Your location is always recorded when you check in, submit a report or a work entry. Live sharing is extra and only while you choose.')}</p>
        </details>
      ) : null}

      <form method="post" action="/field/sos" class="gps-form card p-4" data-optional-gps="1" data-confirm={t('Send an emergency alert to the office now?')}>{gps()}
        <input name="note" class="inp" placeholder={t('What is the emergency? (optional)')} />
        <button class="btn btn-d mt-3 w-full text-lg">{t('SOS — alert office')}</button>
        <p class="mt-2 text-center text-xs text-slate-500">{t('For police, fire or ambulance call')} <a href="tel:112" class="font-semibold underline">112</a></p>
      </form>
    </div>
  ), raw(`<script>
var T=${JSON.stringify({ tap: t('Tap Start to share your location with the office.'), nogps: t('This phone/browser has no GPS support.'), wait: t('Waiting for GPS…'), gpserr: t('GPS error'), allow: t('Allow location for this site.'), stopped: t('Stopped.'), sent: t('Last sent'), retry: t('Could not send — will retry.'), offline: t('Offline — will retry.'), getting: t('Getting GPS…'), req: t('Location is required. Turn on GPS and allow location.') })};
function field(){return{sharing:false,status:T.tap,watch:null,last:0,wake:null,battery:null,
async init(){try{const b=await navigator.getBattery?.();if(b){this.battery=Math.round(b.level*100);b.onlevelchange=()=>this.battery=Math.round(b.level*100)}}catch(e){}
try{if(localStorage.getItem('share')==='1')this.start()}catch(e){}
document.querySelectorAll('.gps-form').forEach(f=>f.addEventListener('submit',e=>{e.preventDefault();this.withGps(f)}))},
start(){if(!navigator.geolocation){this.status=T.nogps;return}this.sharing=true;try{localStorage.setItem('share','1')}catch(e){}this.status=T.wait;
this.watch=navigator.geolocation.watchPosition(p=>this.send(p),e=>this.status=T.gpserr+': '+e.message+'. '+T.allow,{enableHighAccuracy:true,maximumAge:15000,timeout:30000});
navigator.wakeLock?.request('screen').then(w=>this.wake=w).catch(()=>{})},
stop(){this.sharing=false;try{localStorage.setItem('share','0')}catch(e){}if(this.watch!==null)navigator.geolocation.clearWatch(this.watch);this.wake?.release();this.status=T.stopped},
async send(p){const now=Date.now();if(now-this.last<${app.pingSeconds}*1000)return;this.last=now;
const body=new URLSearchParams({lat:p.coords.latitude,lng:p.coords.longitude,accuracy:Math.round(p.coords.accuracy||0),speed:p.coords.speed||0});if(this.battery!==null)body.append('battery',this.battery);
try{const r=await fetch('/field/ping',{method:'POST',headers:{Accept:'application/json'},body});this.status=r.ok?T.sent+' '+new Date().toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})+' (±'+Math.round(p.coords.accuracy)+' m)':T.retry}catch(e){this.status=T.offline}},
withGps(form){const btn=form.querySelector('button');if(btn){btn.disabled=true;btn.dataset.t=btn.textContent;btn.textContent=T.getting}
if(!navigator.geolocation){if(form.dataset.optionalGps){form.submit();return}alert(T.req);if(btn){btn.disabled=false;btn.textContent=btn.dataset.t}return}
navigator.geolocation.getCurrentPosition(p=>{form.lat.value=p.coords.latitude;form.lng.value=p.coords.longitude;if(form.accuracy)form.accuracy.value=Math.round(p.coords.accuracy||0);form.submit()},
e=>{if(form.dataset.optionalGps){form.submit();return}alert(T.req+' ('+e.message+')');if(btn){btn.disabled=false;btn.textContent=btn.dataset.t}},
{enableHighAccuracy:true,timeout:20000,maximumAge:10000})}}}
</script>`));
});

const coords = (f: FormData) => {
  const lat = num(f.get('lat'));
  const lng = num(f.get('lng'));
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new UserError('Location is required. Turn on GPS and try again.');
  return { lat, lng, accuracy: num(f.get('accuracy')), speed: num(f.get('speed')), battery: num(f.get('battery')) };
};

r.post('/field/ping', auth, async (c) => {
  const app = c.get('app');
  const f = await form(c);
  await Field.ping(app, app.user!, coords(f));
  return c.json({ ok: true, next: app.pingSeconds });
});

r.post('/field/check-in', auth, async (c) => {
  const app = c.get('app');
  const k = coords(await form(c));
  const att = await Field.checkIn(app, app.user!, k.lat, k.lng, k.accuracy);
  return app.back(att?.geo_flag ? { warn: `Checked in, but you are ${att.check_in_distance} m from the client's home. The office has been notified.` } : { ok: 'Checked in. Have a good duty!' }, '/field');
});

r.post('/field/check-out', auth, async (c) => {
  const app = c.get('app');
  const k = coords(await form(c));
  await Field.checkOut(app, app.user!, k.lat, k.lng, k.accuracy);
  return app.back({ ok: 'Checked out.' }, '/field');
});

r.post('/field/visit', auth, async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const wt = String(f.get('work_type') ?? '');
  if (!(wt in VISIT_TYPES)) throw new UserError('Choose the work type.');
  await Field.startVisit(app, app.user!, { work_type: wt, client_id: num(f.get('client_id')), institution: str(f.get('institution')), lat: num(f.get('lat')), lng: num(f.get('lng')) });
  return app.back({ ok: 'Visit started. Your location is being shared.' }, '/field');
});

r.post('/field/visit/:id/end', auth, async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const outcome = str(f.get('outcome'));
  if (!outcome) throw new UserError('Describe the outcome of the visit.');
  await Field.endVisit(app, app.user!, Number(c.req.param('id')), { outcome, follow_up_on: str(f.get('follow_up_on')), lat: num(f.get('lat')), lng: num(f.get('lng')) }, f.get('evidence'));
  return app.back({ ok: 'Visit submitted to the office for approval.' }, '/field');
});

r.post('/field/sos', auth, async (c) => {
  const app = c.get('app');
  const f = await form(c);
  await Field.sos(app, app.user!, num(f.get('lat')), num(f.get('lng')), str(f.get('note')));
  return app.back({ ok: 'Emergency alert sent to the office. If you are in danger call 112.' }, '/field');
});

export default r;
