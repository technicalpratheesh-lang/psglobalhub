// Live map of nurses and field coordinators (polling every 20 s).
import { raw } from 'hono/html';
import { router, need, forbid } from './_shared';
import { page } from '../lib/render';
import { ROLES, VISIT_TYPES } from '../lib/config';
import { ago, distanceM, timeIst, today } from '../lib/util';
import { liveStatus } from '../services/field';
import type { App } from '../lib/app';

const r = router();

async function fieldUsers(app: App) {
  const ids = app.access.fieldBranchIds();
  if (!ids.length) return [];
  return app.db.all(
    `SELECT u.*, b.name AS branch_name, e.code AS entity_code, s.id AS staff_id FROM users u
     LEFT JOIN branches b ON b.id = u.branch_id LEFT JOIN entities e ON e.id = b.entity_id LEFT JOIN staff_members s ON s.user_id = u.id
     WHERE u.role IN ('nurse','staff','field_coordinator','care_coordinator') AND u.is_active = 1 AND u.branch_id IN (${ids.map(() => '?').join(',')}) ORDER BY u.name`, ...ids,
  );
}

r.get('/live', need('live'), async (c) => {
  const app = c.get('app');
  const focus = Number(c.req.query('focus')) || null;
  return page(app, 'Live tracking', (
    <div x-data="live()" x-init="init()" class="grid gap-4 lg:grid-cols-[340px_1fr]">
      <div class="card flex max-h-[calc(100vh-170px)] flex-col overflow-hidden">
        <div class="border-b p-3">
          <div class="flex items-center gap-2"><h1 class="font-semibold">Field staff</h1><span class="ml-auto text-xs text-slate-500">updates every 20 s · <span x-text="updated"></span></span></div>
          <div class="mt-2 flex gap-1 text-xs">
            <template x-for="f in ['all','live','idle','offline']"><button {...{ '@click': 'filter=f', ':class': "filter===f?'bg-teal-700 text-white':'bg-slate-100'" }} class="rounded-full px-2.5 py-1 capitalize" x-text="f + ' (' + count(f) + ')'"></button></template>
          </div>
          <input x-model="q" placeholder="Search name…" class="inp mt-2 !py-1.5" />
        </div>
        <div class="flex-1 overflow-y-auto">
          <template x-for="u in list()" {...{ ':key': 'u.id' }}>
            <button {...{ '@click': 'focus(u)', ':class': "sel===u.id?'bg-teal-50':''" }} class="block w-full border-b px-3 py-2.5 text-left hover:bg-slate-50">
              <div class="flex items-center gap-2">
                <span class="dot" {...{ ':style': "'background:'+color(u.status)" }}></span>
                <span class="text-sm font-medium" x-text="u.name"></span>
                <span class="ml-auto text-xs text-slate-500" x-text="u.seen"></span>
              </div>
              <div class="ml-5 text-xs text-slate-500">
                <span x-text="u.role"></span><span x-show="u.branch"> · <span x-text="u.branch"></span></span>
                <template x-if="u.duty"><div>On duty: <b x-text="u.duty.client"></b>
                  <span x-show="u.duty.distance !== null" {...{ ':class': "u.duty.distance > geofence ? 'text-rose-600 font-medium' : 'text-emerald-700'" }} x-text="' · ' + fmtDist(u.duty.distance) + ' from client'"></span></div></template>
                <template x-if="u.visit"><div class="text-sky-700">Visit: <span x-text="u.visit.type + ' · ' + (u.visit.client||'') + ' since ' + u.visit.since"></span></div></template>
                <div x-show="u.checked_in">In <span x-text="u.checked_in"></span><span x-show="u.checked_out"> · Out <span x-text="u.checked_out"></span></span><span x-show="u.geo_flag" class="text-rose-600"> · outside geofence</span></div>
                <div x-show="u.battery !== null">Battery <span x-text="u.battery + '%'"></span></div>
              </div>
            </button>
          </template>
          <p x-show="!list().length" class="p-4 text-sm text-slate-500">No field staff match. Create logins for nurses from their staff profile.</p>
        </div>
        <div class="border-t p-3 text-xs" x-show="sel">
          <div class="flex items-center gap-2"><label>Route on</label><input type="date" x-model="trailDate" {...{ '@change': 'loadTrail()' }} class="inp !w-auto !py-1" /><span class="ml-auto" x-text="trailKm !== null ? trailKm + ' km' : ''"></span></div>
        </div>
      </div>
      <div id="map" class="card"></div>
    </div>
  ), {
    head: <><link rel="stylesheet" href="/vendor/leaflet/leaflet.css" /><script src="/vendor/leaflet/leaflet.js"></script>{raw('<style>#map{height:calc(100vh - 170px);min-height:420px;border-radius:.9rem}.dot{width:14px;height:14px;border-radius:50%;border:2px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.25);display:inline-block}</style>')}</>,
    scripts: raw(`<script>
function live(){return{users:[],filter:'all',q:'',sel:${focus ?? 'null'},updated:'',map:null,markers:{},homes:{},trail:null,trailDate:'${today()}',trailKm:null,fitted:false,geofence:${app.geofence},
color(s){return{live:'#10b981',idle:'#f59e0b',offline:'#94a3b8'}[s]},
fmtDist(m){return m>=1000?(m/1000).toFixed(1)+' km':m+' m'},
count(f){return f==='all'?this.users.length:this.users.filter(u=>u.status===f).length},
list(){return this.users.filter(u=>(this.filter==='all'||u.status===this.filter)&&u.name.toLowerCase().includes(this.q.toLowerCase()))},
init(){if(this.map||document.getElementById('map')._leaflet_id)return;this.map=L.map('map').setView([11.25,75.78],9);L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'&copy; OpenStreetMap'}).addTo(this.map);this.load();setInterval(()=>this.load(),20000)},
async load(){const r=await fetch('/live/positions',{headers:{Accept:'application/json'}});this.users=await r.json();this.updated=new Date().toLocaleTimeString('en-IN',{hour:'2-digit',minute:'2-digit'});const bounds=[];
this.users.forEach(u=>{if(u.lat===null)return;const icon=L.divIcon({className:'',html:'<div class="dot" style="background:'+this.color(u.status)+';width:18px;height:18px"></div>',iconSize:[18,18]});
const pop='<b>'+u.name+'</b><br>'+u.role+(u.duty?'<br>Duty: '+u.duty.client:'')+'<br>Seen '+u.seen+(u.phone?'<br><a href="tel:'+u.phone+'">Call '+u.phone+'</a>':'')+(u.duty?'<br><a href="'+u.duty.url+'">Open duty</a>':'');
if(this.markers[u.id]){this.markers[u.id].setLatLng([u.lat,u.lng]).setIcon(icon).setPopupContent(pop)}else{this.markers[u.id]=L.marker([u.lat,u.lng],{icon}).addTo(this.map).bindPopup(pop).bindTooltip(u.name)}
if(u.duty&&u.duty.lat&&!this.homes[u.id]){this.homes[u.id]=L.circle([u.duty.lat,u.duty.lng],{radius:this.geofence,color:'#0f766e',weight:1,fillOpacity:.06}).addTo(this.map).bindTooltip('Client: '+u.duty.client)}
bounds.push([u.lat,u.lng])});
if(!this.fitted&&bounds.length){this.map.fitBounds(bounds,{padding:[40,40],maxZoom:14});this.fitted=true}
if(this.sel&&!this.trail){const u=this.users.find(x=>x.id===this.sel);if(u)this.focus(u)}},
focus(u){this.sel=u.id;if(u.lat!==null){this.map.setView([u.lat,u.lng],15);this.markers[u.id]&&this.markers[u.id].openPopup()}this.loadTrail()},
async loadTrail(){if(!this.sel)return;const r=await fetch('/live/trail/'+this.sel+'?date='+this.trailDate,{headers:{Accept:'application/json'}});const d=await r.json();if(this.trail)this.map.removeLayer(this.trail);this.trailKm=d.km;
if(d.points.length>1){const last=d.points[d.points.length-1];this.trail=L.layerGroup([L.polyline(d.points.map(p=>[p[0],p[1]]),{color:'#2563eb',weight:4,opacity:.7}),L.circleMarker(d.points[0],{radius:6,color:'#16a34a'}).bindTooltip('Start '+d.points[0][2]),L.circleMarker(last,{radius:6,color:'#dc2626'}).bindTooltip('Last '+last[2])]).addTo(this.map)}else{this.trail=null}}}}
</script>`),
  });
});

r.get('/live/positions', need('live'), async (c) => {
  const app = c.get('app');
  const users = await fieldUsers(app);
  const t = today();
  const staffIds = users.map((u) => u.staff_id).filter(Boolean);
  const userIds = users.map((u) => u.id);
  const ph = (n: number) => Array(n).fill('?').join(',') || 'NULL';
  const duties = staffIds.length ? await app.db.all(`SELECT a.id, a.staff_member_id, c.name AS client, c.lat, c.lng FROM assignments a JOIN clients c ON c.id = a.client_id WHERE a.status = 'active' AND a.staff_member_id IN (${ph(staffIds.length)})`, ...staffIds) : [];
  const att = staffIds.length ? await app.db.all(`SELECT * FROM attendances WHERE date = ? AND staff_member_id IN (${ph(staffIds.length)})`, t, ...staffIds) : [];
  const visits = userIds.length ? await app.db.all(`SELECT v.*, c.name AS client_name FROM field_visits v LEFT JOIN clients c ON c.id = v.client_id WHERE v.status = 'open' AND v.user_id IN (${ph(userIds.length)})`, ...userIds) : [];
  return c.json(users.map((u) => {
    const d = duties.find((x) => x.staff_member_id === u.staff_id);
    const a = att.find((x) => x.staff_member_id === u.staff_id);
    const v = visits.find((x) => x.user_id === u.id);
    return {
      id: u.id, name: u.name, role: ROLES[u.role] ?? u.role, phone: u.phone, branch: u.branch_name ? `${u.entity_code} · ${u.branch_name}` : null,
      lat: u.last_lat, lng: u.last_lng, accuracy: u.last_accuracy, battery: u.last_battery, seen: ago(u.last_seen_at), status: liveStatus(u.last_seen_at),
      duty: d ? { client: d.client, lat: d.lat, lng: d.lng, distance: distanceM(u.last_lat, u.last_lng, d.lat, d.lng), url: `/m/duties/${d.id}` } : null,
      checked_in: a?.check_in_at ? timeIst(a.check_in_at) : null, checked_out: a?.check_out_at ? timeIst(a.check_out_at) : null, geo_flag: !!a?.geo_flag,
      visit: v ? { type: VISIT_TYPES[v.work_type] ?? v.work_type, client: v.client_name ?? v.institution, since: timeIst(v.started_at) } : null,
    };
  }));
});

r.get('/live/trail/:id', need('live'), async (c) => {
  const app = c.get('app');
  const id = Number(c.req.param('id'));
  if (!(await fieldUsers(app)).some((u) => u.id === id)) throw forbid();
  const date = c.req.query('date') ?? today();
  // the day in India time, expressed in UTC
  const from = new Date(`${date}T00:00:00+05:30`).toISOString().slice(0, 19).replace('T', ' ');
  const to = new Date(`${date}T23:59:59+05:30`).toISOString().slice(0, 19).replace('T', ' ');
  const pts = await app.db.all('SELECT lat, lng, recorded_at FROM location_pings WHERE user_id = ? AND recorded_at BETWEEN ? AND ? ORDER BY recorded_at', id, from, to);
  let km = 0;
  for (let i = 1; i < pts.length; i++) km += (distanceM(pts[i - 1].lat, pts[i - 1].lng, pts[i].lat, pts[i].lng) ?? 0) / 1000;
  return c.json({ points: pts.map((p) => [p.lat, p.lng, timeIst(p.recorded_at)]), km: Math.round(km * 10) / 10 });
});

export default r;
