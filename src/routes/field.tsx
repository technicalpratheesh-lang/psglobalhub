// Mobile web field app for nurses and coordinators (installable to the home screen).
import { raw } from 'hono/html';
import { router, auth, form, num, str } from './_shared';
import { mobile } from '../lib/render';
import { UserError } from '../lib/app';
import { FIELD_ALLOWANCE, VISIT_TYPES } from '../lib/config';
import { dmy, label, timeIst, today } from '../lib/util';
import { Badge } from '../views/ui';
import * as Field from '../services/field';
import { t } from '../i18n';

const r = router();

r.get('/field', auth, async (c) => {
  const app = c.get('app');
  const u = app.user!;
  const duty = await Field.activeDuty(app, u);
  const todayAtt = duty ? await app.db.first('SELECT * FROM attendances WHERE assignment_id = ? AND date = ?', duty.id, today()) : null;
  const recent = duty ? await app.db.all('SELECT * FROM attendances WHERE assignment_id = ? ORDER BY date DESC LIMIT 10', duty.id) : [];
  const open = await app.db.first(`SELECT v.*, c.name AS client_name FROM field_visits v LEFT JOIN clients c ON c.id = v.client_id WHERE v.user_id = ? AND v.status = 'open'`, u.id);
  const visits = await app.db.all(`SELECT v.*, c.name AS client_name FROM field_visits v LEFT JOIN clients c ON c.id = v.client_id WHERE v.user_id = ? AND date(v.started_at, '+330 minutes') = date('now', '+330 minutes') ORDER BY v.started_at DESC`, u.id);
  const isCoord = ['field_coordinator', 'care_coordinator'].includes(u.role);
  const clients = isCoord ? await app.db.all(`SELECT id, name, location FROM clients WHERE branch_id = ? AND status = 'active' ORDER BY name`, u.branch_id) : [];
  const gps = (extra = '') => <><input type="hidden" name="lat" /><input type="hidden" name="lng" />{extra ? <input type="hidden" name="accuracy" /> : null}</>;

  return mobile(app, t('Field app'), (
    <div x-data="field()" x-init="init()" class="space-y-4">
      <div class="card p-4">
        <div class="flex items-center gap-3">
          <span class="relative flex h-3 w-3"><span x-show="sharing" class="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75"></span><span {...{ ':class': "sharing ? 'bg-emerald-500' : 'bg-slate-300'" }} class="relative inline-flex h-3 w-3 rounded-full"></span></span>
          <div><div class="font-semibold" x-text={`sharing ? ${JSON.stringify(t('Sharing live location'))} : ${JSON.stringify(t('Location sharing is off'))}`}></div><div class="text-xs text-slate-500" x-text="status"></div></div>
          <button {...{ '@click': 'sharing ? stop() : start()', ':class': "sharing ? 'btn-g' : 'btn-p'" }} class="btn ml-auto !py-2 text-sm" x-text={`sharing ? ${JSON.stringify(t('Stop'))} : ${JSON.stringify(t('Start'))}`}></button>
        </div>
        <p class="mt-2 text-xs text-slate-500">{t('Keep this page open during duty / visits and allow location for this site. Sharing pauses when the screen is locked — the Android app works in the background.')}</p>
      </div>

      {duty ? (
        <div class="card p-4">
          <div class="text-xs uppercase tracking-wide text-slate-500">{t('Your duty')}</div>
          <div class="text-lg font-semibold">{duty.client_name}</div>
          <div class="text-sm text-slate-600">{duty.patient_name ? `${t('Patient')}: ${duty.patient_name} · ` : ''}{duty.client_location}</div>
          <div class="mt-1 text-xs text-slate-500">{duty.duty_code} · {label(duty.shift)} · {t('since {d}', { d: dmy(duty.start_date) })}</div>
          {duty.client_lat ? <a class="mt-1 inline-block text-sm text-teal-700 underline" href={`https://www.google.com/maps/dir/?api=1&destination=${duty.client_lat},${duty.client_lng}`}>{t('Directions')}</a> : null}
          {duty.scope ? <details class="mt-2 text-sm"><summary class="cursor-pointer text-slate-600">{t('Duty scope')}</summary><p class="mt-1 whitespace-pre-line">{duty.scope}</p></details> : null}
          <div class="mt-4 grid grid-cols-2 gap-3">
            <form method="post" action="/field/check-in" class="gps-form">{gps('acc')}
              <button class="btn btn-p w-full" disabled={!!todayAtt?.check_in_at}>{todayAtt?.check_in_at ? `${t('Checked in')} ${timeIst(todayAtt.check_in_at)}` : t('Check in')}</button></form>
            <form method="post" action="/field/check-out" class="gps-form">{gps()}
              <button class="btn btn-g w-full" disabled={!todayAtt?.check_in_at || !!todayAtt?.check_out_at}>{todayAtt?.check_out_at ? `${t('Checked out')} ${timeIst(todayAtt.check_out_at)}` : t('Check out')}</button></form>
          </div>
          {recent.length ? (
            <table class="tbl mt-4 w-full"><tr><th>{t('Date')}</th><th>{t('Status')}</th><th>{t('In time')}</th><th>{t('Out time')}</th></tr>
              {recent.map((a) => <tr><td>{dmy(a.date)}</td><td>{label(a.status)}</td><td>{a.check_in_at ? timeIst(a.check_in_at) : '—'}</td><td>{a.check_out_at ? timeIst(a.check_out_at) : '—'}</td></tr>)}
            </table>
          ) : null}
        </div>
      ) : u.role === 'nurse' ? <div class="card p-4 text-sm text-slate-600">{t('No active duty is assigned to you right now. The office will assign your next duty.')}</div> : null}

      {isCoord ? (
        <div class="card p-4">
          <div class="mb-2 font-semibold">{t('Field visits today')}</div>
          {open ? (
            <>
              <div class="rounded-xl bg-sky-50 p-3 text-sm">{t('In progress')}: <b>{label(open.work_type)}</b> · {open.client_name ?? open.institution} · {t('since {d}', { d: timeIst(open.started_at) })}</div>
              <form method="post" enctype="multipart/form-data" action={`/field/visit/${open.id}/end`} class="gps-form mt-3 space-y-3" data-optional-gps="1">{gps()}
                <textarea name="outcome" required rows={3} class="inp" placeholder={t('What happened? Outcome, next action…')}></textarea>
                <label class="block text-sm">{t('Photo / evidence')}<input type="file" name="evidence" accept="image/*,application/pdf" capture="environment" class="inp mt-1" /></label>
                <label class="block text-sm">{t('Follow-up date')}<input type="date" name="follow_up_on" class="inp mt-1" /></label>
                <button class="btn btn-p w-full">{t('Finish & submit visit')}</button>
              </form>
            </>
          ) : (
            <form method="post" action="/field/visit" class="gps-form space-y-3" data-optional-gps="1">{gps()}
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

      <form method="post" action="/field/sos" class="gps-form card p-4" data-optional-gps="1" data-confirm={t('Send an emergency alert to the office now?')}>{gps()}
        <input name="note" class="inp" placeholder={t('What is the emergency? (optional)')} />
        <button class="btn btn-d mt-3 w-full text-lg">{t('SOS — alert office')}</button>
        <p class="mt-2 text-center text-xs text-slate-500">{t('For police, fire or ambulance call')} <a href="tel:112" class="font-semibold underline">112</a></p>
      </form>
    </div>
  ), raw(`<script>
var T=${JSON.stringify({ tap: t('Tap Start to share your location with the office.'), nogps: t('This phone/browser has no GPS support.'), wait: t('Waiting for GPS…'), gpserr: t('GPS error'), allow: t('Allow location for this site.'), stopped: t('Stopped.'), sent: t('Last sent'), retry: t('Could not send — will retry.'), offline: t('Offline — will retry.'), getting: t('Getting GPS…'), req: t('Location is required for check-in/out. Turn on GPS and allow location.') })};
function field(){return{sharing:false,status:T.tap,watch:null,last:0,wake:null,battery:null,
async init(){try{const b=await navigator.getBattery?.();if(b){this.battery=Math.round(b.level*100);b.onlevelchange=()=>this.battery=Math.round(b.level*100)}}catch(e){}
try{if(localStorage.getItem('share')==='1')this.start()}catch(e){}
document.querySelectorAll('.gps-form').forEach(f=>f.addEventListener('submit',e=>{e.preventDefault();if(f.dataset.confirm&&!confirm(f.dataset.confirm))return;this.withGps(f)}))},
start(){if(!navigator.geolocation){this.status=T.nogps;return}this.sharing=true;try{localStorage.setItem('share','1')}catch(e){}this.status=T.wait;
this.watch=navigator.geolocation.watchPosition(p=>this.send(p),e=>this.status=T.gpserr+': '+e.message+'. '+T.allow,{enableHighAccuracy:true,maximumAge:15000,timeout:30000});
navigator.wakeLock?.request('screen').then(w=>this.wake=w).catch(()=>{})},
stop(){this.sharing=false;try{localStorage.setItem('share','0')}catch(e){}if(this.watch!==null)navigator.geolocation.clearWatch(this.watch);this.wake?.release();this.status=T.stopped},
async send(p){const now=Date.now();if(now-this.last<${app.pingSeconds}*1000)return;this.last=now;
const body=new URLSearchParams({lat:p.coords.latitude,lng:p.coords.longitude,accuracy:Math.round(p.coords.accuracy||0),speed:p.coords.speed||0});if(this.battery!==null)body.append('battery',this.battery);
try{const r=await fetch('/field/ping',{method:'POST',headers:{Accept:'application/json'},body});this.status=r.ok?T.sent+' '+new Date().toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'})+' (±'+Math.round(p.coords.accuracy)+' m)':T.retry}catch(e){this.status=T.offline}},
withGps(form){const btn=form.querySelector('button');if(btn){btn.disabled=true;btn.dataset.t=btn.textContent;btn.textContent=T.getting}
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
  await Field.checkOut(app, app.user!, k.lat, k.lng);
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
