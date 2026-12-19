// The Tata Home Nursing care forms, kept in their original design with English + Malayalam labels:
//  1. Nurse / staff care assessment (Tata-Nurse-Assessment.html)
//  2. Patient care card V2 — patient details, supervisor / nurse / doctor visits, history (Tata_Patient_Card_V2.html)
// Both are full pages with their own styles (not the dashboard layout), so they look the same on phones and in print.

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const ml = (s?: string) => (s ? `<span class="ml">${esc(s)}</span>` : '');
const dmy = (d?: string | null) => (d && /^\d{4}-\d{2}-\d{2}/.test(d) ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : d ?? '');
const dmyt = (d?: string | null) => (d ? `${dmy(d.slice(0, 10))}${d.length > 10 ? ' · ' + d.slice(11, 16) : ''}` : '');

export type Values = Record<string, any>;

/* ---------- location on submit (shared) ---------- */
export function gpsScript(required: boolean) {
  return `<script>
(function(){
var REQ=${required ? 'true' : 'false'};
function say(f,t){var m=f.querySelector('.gps-msg');if(m){m.textContent=t;m.classList.remove('hidden');m.style.display='block'}}
document.querySelectorAll('form[data-gps]').forEach(function(f){
  f.addEventListener('submit',function(e){
    if(f.dataset.done)return; e.preventDefault();
    if(!f.reportValidity())return;
    var b=f.querySelector('button[type=submit],button:not([type])'); if(b){b.disabled=true;b.dataset.t=b.innerHTML;b.innerHTML='Getting location… / സ്ഥലം എടുക്കുന്നു…'}
    function go(){f.dataset.done='1';f.submit()}
    function fail(msg){ if(!REQ){go();return} if(b){b.disabled=false;b.innerHTML=b.dataset.t}
      say(f,'Location is needed to submit. Turn on GPS and allow location, then try again. / സമർപ്പിക്കാൻ ലൊക്കേഷൻ വേണം — GPS ഓണാക്കി അനുവദിക്കുക. ('+msg+')') }
    if(!navigator.geolocation){fail('no GPS');return}
    navigator.geolocation.getCurrentPosition(function(p){f.lat.value=p.coords.latitude;f.lng.value=p.coords.longitude;f.accuracy.value=Math.round(p.coords.accuracy||0);go()},
      function(err){fail(err.message)},{enableHighAccuracy:true,timeout:20000,maximumAge:15000});
  });
});
})();
</script>`;
}
const gpsFields = '<input type="hidden" name="lat"><input type="hidden" name="lng"><input type="hidden" name="accuracy">';

/* =====================================================================================================
   1. CARE ASSESSMENT
   ===================================================================================================== */

const ASSESS_CSS = `<style>:root{--green:#087f78;--ink:#173a3c;--muted:#526c70;--line:#d7e5e4}*{box-sizing:border-box}body{margin:0;background:#f2f7f6;color:var(--ink);font:16px/1.6 "Noto Sans Malayalam","Noto Sans Tamil",Arial,sans-serif}header,main{max-width:820px;margin:auto;padding:24px}header{padding-bottom:10px}.brand{font-size:24px;font-weight:750;color:var(--green)}.ml{display:block;font-size:13px;font-weight:400;color:var(--muted);margin-top:3px}.pilot{background:#fff3d9;color:#795619;padding:12px 16px;border-radius:12px;margin:18px 0;font-size:14px}.pilot.ok{background:#e4f4ec;color:#145c3c}button,.btn{font:inherit;cursor:pointer;border:1px solid var(--line);border-radius:10px;padding:11px 15px;background:white;color:var(--ink);text-decoration:none;display:inline-block}.primary{background:var(--green);color:white;border-color:var(--green)}.card{background:white;border:1px solid var(--line);border-radius:18px;padding:24px;margin:18px 0}.eyebrow{font-size:12px;letter-spacing:1px;color:var(--green);font-weight:bold}h1{font-size:27px;line-height:1.3;margin:12px 0}h2{font-size:19px;margin:0 0 20px}p{color:var(--muted)}.grid{display:grid;grid-template-columns:1fr 1fr;gap:20px}.field{margin:0 0 22px}label,.label{display:block;font-weight:600;margin-bottom:8px}input,select,textarea{width:100%;border:1px solid #bbcfcf;border-radius:10px;padding:13px;font:inherit;color:var(--ink);background:white}input:focus,select:focus,textarea:focus{outline:3px solid #c6e8e2;border-color:var(--green)}textarea{min-height:100px}.note{background:#edf7f5;padding:14px;border-radius:10px;font-size:14px}.actions{display:flex;gap:10px;flex-wrap:wrap;margin:20px 0}footer{padding:20px 0;color:var(--muted);font-size:13px}.check{display:flex;gap:10px;align-items:start;font-weight:400}.check input{width:20px;margin-top:6px}.hidden{display:none}.gps-msg{padding:16px;background:#fde8e8;color:#8a1c1c;border-radius:12px;margin:15px 0}button:focus-visible{outline:3px solid #7abfb7}.ref{display:inline-block;padding:4px 10px;border-radius:20px;background:#e8f3f1;font-size:13px;margin:0 6px 12px 0}.topline{height:5px;background:#087f78;border-radius:18px 18px 0 0;margin:-24px -24px 22px}input[readonly],select:disabled,input:disabled,textarea:disabled{background:#f2f7f6;color:var(--ink);opacity:1}.topbar{max-width:820px;margin:auto;padding:12px 24px 0;font-size:14px}.topbar a{color:var(--green)}.flag{color:#a34214;font-weight:600}@media(max-width:600px){header,main{padding:16px}.card{padding:20px}.grid{grid-template-columns:1fr}h1{font-size:24px}.topline{margin:-20px -20px 20px}.topbar{padding:12px 16px 0}}@media print{.pilot,.actions,.no-print,.topbar,.gps-msg{display:none!important}body{background:white}.card{break-inside:avoid}header{padding-bottom:0}}</style>`;

type Opt = [string, string?]; // value (English), Malayalam
const opt = (o: Opt[], v: any) => o.map(([en, m]) => `<option value="${esc(en)}"${String(v ?? '') === en ? ' selected' : ''}>${esc(en)}${m ? ' / ' + esc(m) : ''}</option>`).join('');

function aInput(name: string, label: string, mlLabel: string, v: Values, extra = '') {
  return `<div class="field"><label for="${name}">${esc(label)}${ml(mlLabel)}</label><input id="${name}" name="${name}" value="${esc(v[name])}" ${extra}></div>`;
}
function aSelect(name: string, label: string, mlLabel: string, o: Opt[], v: Values, extra = '') {
  return `<div class="field"><label for="${name}">${esc(label)}${ml(mlLabel)}</label><select id="${name}" name="${name}" ${extra}>${opt(o, v[name])}</select></div>`;
}
function aText(name: string, label: string, mlLabel: string, v: Values, placeholder = '') {
  return `<div class="field"><label for="${name}">${esc(label)}${ml(mlLabel)}</label><textarea id="${name}" name="${name}"${placeholder ? ` placeholder="${esc(placeholder)}"` : ''}>${esc(v[name])}</textarea></div>`;
}
function aChecks(name: string, label: string, mlLabel: string, items: string[], v: Values) {
  const on: string[] = Array.isArray(v[name]) ? v[name] : [];
  return `<div class="field"><span class="label">${esc(label)}${ml(mlLabel)}</span>${items.map((i) => `<label class="check"><input type="checkbox" name="${name}" value="${esc(i)}"${on.includes(i) ? ' checked' : ''}>${esc(i)}</label>`).join('')}</div>`;
}

/** Every answer of the assessment (except the header): [name, kind] — used to read the form and to show it */
export const ASSESS_KEYS: [string, 'one' | 'many'][] = [
  ['assessor', 'one'], ['role', 'one'], ['visit', 'one'], ['review', 'one'],
  ['mobility', 'one'], ['transfer', 'one'], ['daily', 'one'], ['bedsore', 'one'], ['wound', 'one'], ['bed', 'many'], ['needs_list', 'many'], ['needs', 'one'],
  ['safety_list', 'many'], ['safety', 'one'], ['sources', 'many'], ['records', 'one'], ['meds', 'one'], ['insulin', 'one'], ['insulin_notes', 'one'],
  ['pending', 'one'], ['skills_list', 'many'], ['skills', 'one'],
  ['contact_phone', 'one'], ['location', 'one'], ['duty_from', 'one'], ['duty_to', 'one'],
];

export const ASSESS_ROLES: Opt[] = [['Qualified nurse', 'യോഗ്യതയുള്ള നഴ്‌സ്'], ['Care supervisor — non-clinical observations', 'കെയർ സൂപ്പർവൈസർ — ക്ലിനിക്കൽ അല്ലാത്ത നിരീക്ഷണം']];

export type AssessCtx = {
  action: string;              // form POST url ('' when only viewing)
  readonly: boolean;
  entityName: string;
  clientName: string; clientCode: string;
  patients: { id: number; name: string; code: string }[]; patientId: number | null;
  staffName: string; staffCode: string;
  refNo?: string; status?: string; submittedBy?: string; submittedAt?: string; geo?: string;
  backHref: string; gpsRequired: boolean;
  reviewHtml?: string;          // office review box
  flash?: string;
};

export function assessmentPage(c: AssessCtx, v: Values) {
  const ro = c.readonly;
  const pat = c.patients.find((p) => p.id === c.patientId) ?? c.patients[0];
  const body = `
<div class="card"><h2>Your record<span class="ml">തിരിച്ചറിയൽ വിവരം</span></h2>
  <span class="ref">Client ID · ${esc(c.clientCode)}</span>${pat ? `<span class="ref">Patient ID · ${esc(pat.code)}</span>` : ''}${c.refNo ? `<span class="ref">Assessment · ${esc(c.refNo)}</span>` : ''}
  <div class="grid">
    <div class="field"><label for="client">Client / responsible person<span class="ml">ക്ലയന്റ് / ഉത്തരവാദപ്പെട്ട വ്യക്തി</span></label><input id="client" value="${esc(c.clientName)}" readonly></div>
    <div class="field"><label for="patient_id">Patient name<span class="ml">രോഗിയുടെ പേര്</span></label>${c.patients.length > 1 && !ro
      ? `<select id="patient_id" name="patient_id" required>${c.patients.map((p) => `<option value="${p.id}"${p.id === c.patientId ? ' selected' : ''}>${esc(p.name)} · ${esc(p.code)}</option>`).join('')}</select>`
      : `<input id="patient_id" value="${esc(pat?.name ?? '')}" readonly>${pat ? `<input type="hidden" name="patient_id" value="${pat.id}">` : ''}`}</div>
    ${aInput('contact_phone', 'Contact phone', 'ബന്ധപ്പെടാനുള്ള ഫോൺ', v, 'type="tel" inputmode="tel" pattern="[0-9+ \\-]{10,15}"')}
    ${aInput('location', 'Location / landmark', 'സ്ഥലം / ലാൻഡ്മാർക്ക്', v, 'type="text"')}
  </div>
</div>
<div class="card"><h2>Assigned staff &amp; duty<span class="ml">സ്റ്റാഫും ഡ്യൂട്ടി കാലയളവും</span></h2>
  <div class="grid">
    <div class="field"><label for="caregiver">Staff name<span class="ml">സ്റ്റാഫ് പേര്</span></label><input id="caregiver" value="${esc(c.staffName)}" readonly></div>
    <div class="field"><label for="staff-id">Staff ID<span class="ml">സ്റ്റാഫ് നമ്പർ</span></label><input id="staff-id" value="${esc(c.staffCode)}" readonly></div>
    ${aInput('duty_from', 'Duty from', 'ഡ്യൂട്ടി തുടക്കം', v, 'type="date"')}
    ${aInput('duty_to', 'Duty to', 'ഡ്യൂട്ടി അവസാനം', v, 'type="date"')}
  </div>
</div>
<section id="assessment-form">
<div class="card"><h2>01 · Visit details<span class="ml">സന്ദർശന വിവരങ്ങൾ</span></h2><div class="grid">
  ${aInput('assessor', 'Assessed by', 'പരിശോധിച്ച വ്യക്തി', v, 'required placeholder="Name"')}
  <div class="field"><label for="role">Role<span class="ml">ചുമതല</span></label><select id="role" name="role" required><option value="">Select / തിരഞ്ഞെടുക്കുക</option>${opt(ASSESS_ROLES, v.role)}</select></div>
  ${aInput('visit', 'Visit date', 'സന്ദർശന തീയതി', v, 'type="date" required')}
  ${aInput('review', 'Next review date', 'അടുത്ത പരിശോധന തീയതി', v, 'type="date"')}
</div></div>
<div class="card"><h2>02 · Current support needs<span class="ml">ഇപ്പോൾ ആവശ്യമായ സഹായം</span></h2>
  ${aSelect('mobility', 'Walking & mobility', 'നടത്തവും ചലനശേഷിയും', [['Not assessed', 'പരിശോധിച്ചിട്ടില്ല'], ['Walks independently', 'സ്വയം നടക്കുന്നു'], ["Needs another person's assistance", 'മറ്റൊരാളുടെ സഹായം വേണം'], ['Uses walking stick', 'വടി ഉപയോഗിക്കുന്നു'], ['Uses walker', 'വാക്കർ ഉപയോഗിക്കുന്നു'], ['Uses wheelchair', 'വീൽചെയർ ഉപയോഗിക്കുന്നു'], ['Mostly / fully in bed', 'കൂടുതലും / പൂർണ്ണമായും കിടപ്പിൽ']], v)}
  <div class="grid">
    ${aSelect('transfer', 'Bed / chair transfer', 'കിടക്കയിൽനിന്ന് കസേരയിലേക്ക് മാറൽ', [['Not assessed', 'പരിശോധിച്ചിട്ടില്ല'], ['Independent', 'സ്വയം'], ['Assistance required — describe below', 'സഹായം വേണം — താഴെ വിവരിക്കുക']], v)}
    ${aSelect('daily', 'Personal care', 'കുളി, വസ്ത്രം, toilet സഹായം', [['Not assessed', 'പരിശോധിച്ചിട്ടില്ല'], ['Independent', 'സ്വയം'], ['Some assistance', 'കുറച്ച് സഹായം'], ['Full assistance', 'പൂർണ്ണ സഹായം']], v)}
  </div>
  ${aSelect('bedsore', 'Bedsore / pressure injury', 'ബെഡ്സോർ / കിടപ്പുപുണ്ണ്', [['Not assessed', 'പരിശോധിച്ചിട്ടില്ല'], ['Family reports bedsore', 'കുടുംബം അറിയിച്ചു'], ['Observed by assessor', 'നേരിട്ട് കണ്ടു'], ['No sore observed in assessed areas', 'പരിശോധിച്ച ഭാഗങ്ങളിൽ പുണ്ണില്ല'], ['Unable to check', 'പരിശോധിക്കാൻ കഴിഞ്ഞില്ല']], v)}
  ${aText('wound', 'Location, source & existing care instructions', 'പുണ്ണിന്റെ സ്ഥലം, വിവരം ലഭിച്ച ഉറവിടം, നിലവിലെ care നിർദേശങ്ങൾ', v)}
  ${aChecks('bed', 'Bed, mattress & linen', 'കിടക്കയും മെത്തയും ബെഡ്ഷീറ്റും', ['Suitable bed available', 'Pressure-relieving mattress available', 'Clean bedsheets available', 'Linen change assistance needed', 'Equipment / linen needs review'], v)}
  ${aChecks('needs_list', 'Care needs — select applicable', 'ആവശ്യമായവ തിരഞ്ഞെടുക്കുക', ['Feeding assistance', 'Toileting support', 'Memory / communication support', 'Night-time assistance', 'Catheter present', 'Feeding tube present', 'Oxygen equipment present'], v)}
  ${aText('needs', 'Other care needs / observations', 'ഭക്ഷണം, ഓർമ്മ, ആശയവിനിമയം, രാത്രി സഹായം, പ്രത്യേക ഉപകരണങ്ങൾ', v, 'Record observed needs and source; do not infer a diagnosis.')}
  ${aChecks('safety_list', 'Safety & facilities', 'സുരക്ഷയും സൗകര്യങ്ങളും', ['Fall concern', 'Stairs / access concern', 'Safe sleeping space available', 'Rest arrangement confirmed', 'Food arrangement confirmed', 'Further review needed'], v)}
  ${aText('safety', 'Home safety & caregiver facilities', 'വീഴ്ചാസാധ്യത, പ്രവേശനം, വിശ്രമം, ഉറങ്ങാനുള്ള സൗകര്യം', v)}
</div>
<div class="card"><h2>03 · Records &amp; medicines<span class="ml">ചികിത്സാരേഖകളും മരുന്നുകളും</span></h2>
  ${aChecks('sources', 'Information sources checked', 'പരിശോധിച്ച ഉറവിടങ്ങൾ', ['Family report', 'Patient report', 'Prescription', 'Discharge summary', 'Direct observation', 'Documents not available'], v)}
  ${aText('records', 'Documents reviewed / information source', 'Prescription, discharge summary, കുടുംബവിവരം — തീയതിയോടെ', v)}
  ${aText('meds', 'Current medicine details / verification needed', 'Prescription അനുസരിച്ച് പേര്, dose, സമയം, നൽകുന്ന മാർഗം രേഖപ്പെടുത്തുക', v)}
  ${aSelect('insulin', 'Insulin support', 'ഇൻസുലിൻ സംബന്ധിച്ച സഹായം', [['Not assessed', 'പരിശോധിച്ചിട്ടില്ല'], ['Family reports insulin use', 'കുടുംബം ഇൻസുലിൻ ഉപയോഗം അറിയിച്ചു'], ['Prescription reviewed — details below', 'Prescription പരിശോധിച്ചു — താഴെ വിവരം'], ['Not reported', 'അറിയിച്ചിട്ടില്ല']], v)}
  ${aText('insulin_notes', 'Existing instructions / source', 'നിലവിലെ നിർദേശങ്ങൾ; മരുന്ന് മാറ്റാനുള്ള അനുമതിയല്ല', v)}
  <div class="note">This form records care needs. It does not authorise diagnosis or medicine changes.<span class="ml">ഈ ഫോം പരിചരണ ആവശ്യങ്ങൾ രേഖപ്പെടുത്താൻ മാത്രം; രോഗനിർണയത്തിനോ മരുന്ന് മാറ്റത്തിനോ അനുമതിയല്ല.</span></div>
</div>
<div class="card"><h2>04 · Review &amp; follow-up<span class="ml">പരിശോധനയും തുടർനടപടിയും</span></h2>
  ${aText('pending', 'Differences / details still to confirm', 'കുടുംബവിവരത്തിൽനിന്നുള്ള വ്യത്യാസങ്ങളും സ്ഥിരീകരിക്കേണ്ട കാര്യങ്ങളും', v)}
  ${aChecks('skills_list', 'Required caregiver skills', 'ആവശ്യമായ കഴിവുകൾ', ['Personal hygiene', 'Bed making / linen change', 'Walking support', 'Transfer assistance', 'Feeding assistance', 'Positioning support', 'Observation and reporting'], v)}
  ${aText('skills', 'Caregiver skills required', 'ഈ dutyക്ക് വേണ്ട verified skills', v)}
  <div class="note">Doctor visit — record it on the patient care card (Field Visit → Doctor).<span class="ml">ഡോക്ടർ വിസിറ്റ് Patient Care Card-ൽ രേഖപ്പെടുത്തുക.</span></div>
</div>
</section>`;
  const status = c.refNo
    ? `<div class="pilot ${c.status === 'reviewed' ? 'ok' : ''}"><strong>${c.status === 'reviewed' ? 'REVIEWED BY OFFICE' : 'SUBMITTED TO OFFICE'}</strong> · ${esc(c.refNo)}<br>${esc(c.submittedBy ?? '')} · ${esc(c.submittedAt ?? '')}${c.geo ? `<br>${c.geo}` : ''}<span class="ml">${c.status === 'reviewed' ? 'ഓഫീസ് പരിശോധിച്ചു' : 'ഓഫീസിലേക്ക് അയച്ചു — പരിശോധന കാത്തിരിക്കുന്നു'}</span></div>`
    : `<div class="pilot"><strong>SUBMIT TO OFFICE</strong><br>Submitting saves this assessment to the patient's record with your location.<span class="ml">സമർപ്പിച്ചാൽ ഈ വിലയിരുത്തൽ നിങ്ങളുടെ ലൊക്കേഷനോടൊപ്പം രോഗിയുടെ രേഖയിൽ ഓഫീസിലേക്ക് സേവ് ആകും.</span></div>`;
  const disable = ro ? `<script>document.querySelectorAll('#care-form input,#care-form select,#care-form textarea').forEach(function(e){e.disabled=true})</script>` : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Care assessment · ${esc(c.entityName)}</title>${ASSESS_CSS}</head><body>
<div class="topbar no-print"><a href="${esc(c.backHref)}">← Back / തിരികെ</a></div>
<header><div class="brand">${esc(c.entityName)}</div><span class="ml">Care · Connection · Trust</span>${c.flash ? `<div class="pilot ok">${esc(c.flash)}</div>` : ''}${status}</header>
<main>
<form id="care-form" method="post" action="${esc(c.action)}"${ro ? '' : ' data-gps'}>
${gpsFields}
<div class="card"><div class="topline"></div><div class="eyebrow">PRIVATE · PATIENT RECORD</div><h1>Care assessment<span class="ml">നഴ്‌സ് / സ്റ്റാഫ് വിലയിരുത്തൽ</span></h1><p>English first · മലയാളം സഹായവിവരം</p></div>
${body}
<div class="gps-msg hidden" role="alert"></div>
<div class="actions">${ro ? '' : '<button type="submit" class="primary">Submit to office<span class="ml" style="color:inherit">ഓഫീസിലേക്ക് സമർപ്പിക്കുക</span></button>'}<button type="button" onclick="window.print()">Print / Save PDF</button></div>
</form>
${c.reviewHtml ?? ''}
<footer>Private form · ${esc(c.entityName)} · ${c.refNo ? esc(c.refNo) : 'New assessment'}</footer></main>
${disable}${ro ? '' : gpsScript(c.gpsRequired)}
</body></html>`;
}

/** Read the assessment form into a plain object */
export function readAssessment(f: FormData): Values {
  const out: Values = {};
  for (const [k, kind] of ASSESS_KEYS) {
    if (kind === 'many') out[k] = f.getAll(k).map(String).filter(Boolean).slice(0, 20);
    else out[k] = String(f.get(k) ?? '').trim().slice(0, 4000);
  }
  return out;
}

/* =====================================================================================================
   2. PATIENT CARE CARD V2
   ===================================================================================================== */

const CARD_CSS = `<style>body{background:#eff5f5;color:#143b43;font:16px/1.55 system-ui,"Noto Sans Malayalam",sans-serif;max-width:740px;margin:auto;padding:16px}header,section{background:white;border-radius:16px;padding:18px;margin:12px 0}header{background:#103e47;color:white}h2,h3{margin:5px 0}small{color:#536d70;display:block}header small{color:#cfe3e3}button,select,input,textarea{font:inherit;border-radius:8px;padding:10px;border:1px solid #b3cbcb;box-sizing:border-box;width:100%;background:white;color:inherit}button,.btn{width:auto;color:white;background:#086e68;margin:3px;cursor:pointer;border:0;border-radius:8px;padding:10px 14px;text-decoration:none;display:inline-block}button.light,.btn.light{background:white;color:#086e68;border:1px solid #b3cbcb}label{display:block;margin:12px 0}b{color:#a34214}summary{cursor:pointer;font-weight:bold}nav{display:flex;gap:4px;position:sticky;top:0;background:#eff5f5;padding:6px 0;z-index:2}nav button{flex:1;margin:0}button[aria-pressed=true]{background:#103e47;outline:2px solid #e4a945}.top{display:flex;justify-content:space-between;align-items:center;font-size:14px}.top a{color:#086e68}.msg{background:#e4f4ec;color:#145c3c;padding:12px;border-radius:12px;margin:8px 0}.err{background:#fde8e8;color:#8a1c1c;padding:12px;border-radius:12px;margin:8px 0}.hidden{display:none}.pill{display:inline-block;font-size:12px;padding:2px 8px;border-radius:999px;background:#e8f3f1;color:#086e68;margin-left:6px}.pill.amber{background:#fff3d9;color:#795619}.pill.red{background:#fde8e8;color:#8a1c1c}.kv{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;font-size:14px;margin-top:8px}.kv dt{color:#536d70}.kv dd{margin:0;white-space:pre-line}hr{border:0;border-top:1px solid #d7e5e4}@media print{nav,.top,form button,.no-print{display:none!important}section[hidden]{display:block!important}body{background:white}}</style>`;

type CardField = { name: string; en: string; ml: string; type?: string; options?: string[]; pattern?: string; placeholder?: string };
const cf = (name: string, en: string, mlText: string, type?: string, extra: Partial<CardField> = {}): CardField => ({ name, en, ml: mlText, type, ...extra });

export const PATIENT_FIELDS: CardField[] = [
  cf('name', 'Patient name', 'രോഗിയുടെ പേര്'),
  cf('age', 'Age', 'വയസ്സ്', 'number'),
  cf('family_contact', 'Family contact', 'ബന്ധപ്പെടേണ്ട വ്യക്തിയും ഫോണും'),
  cf('location', 'Location', 'വിലാസവും ലാൻഡ്മാർക്കും'),
  cf('main_concern', 'Main concern', 'പ്രധാന പ്രശ്നം'),
  cf('family_report', 'Family report', 'കുടുംബം പറഞ്ഞ രോഗചരിത്രം, ശസ്ത്രക്രിയകൾ, മരുന്നുകൾ, അലർജി', 'notes'),
  cf('reported_by', 'Reported by', 'വിവരം നൽകിയ വ്യക്തി'),
  cf('reported_on', 'Reported date', 'തീയതി', 'date'),
];

export const VISIT_TYPES: [string, string, string][] = [['supervisor', 'Supervisor', 'സൂപ്പർവൈസർ'], ['nurse', 'Nurse', 'നഴ്‌സ്'], ['doctor', 'Doctor', 'ഡോക്ടർ']];

export const VISIT_COMMON: CardField[] = [
  cf('visit_at', 'Visit time', 'തീയതിയും സമയവും', 'datetime-local'),
  cf('complaint', 'Current complaint', 'ഇപ്പോഴത്തെ പ്രശ്നം'),
  cf('history_reviewed', 'Reviewed history', 'പരിശോധിച്ച രോഗചരിത്രവും അലർജിയും', 'notes'),
  cf('measured_at', 'Measured at', 'അളന്ന സമയം', 'datetime-local'),
  cf('bp', 'BP (mmHg)', 'മുകളിലെയും താഴത്തെയും മൂല്യം അല്ലെങ്കിൽ അളന്നിട്ടില്ല', undefined, { pattern: '\\s*(\\d{2,3}\\s*/\\s*\\d{2,3}|[Nn]ot measured|അളന്നിട്ടില്ല)\\s*', placeholder: '120/80 or Not measured' }),
  cf('sugar', 'Sugar (mg per dL)', 'മൂല്യവും ഭക്ഷണവുമായി ബന്ധപ്പെട്ട സമയവും അല്ലെങ്കിൽ അളന്നിട്ടില്ല', undefined, { placeholder: 'e.g. 142 after food / Not measured' }),
  cf('pulse', 'Pulse (bpm)', 'പൾസ്', undefined, { pattern: '\\s*(\\d{2,3}|[Nn]ot measured|അളന്നിട്ടില്ല)\\s*' }),
  cf('spo2', 'SpO₂ (%)', 'ഓക്സിജൻ നില', undefined, { pattern: '\\s*(\\d{2,3}|[Nn]ot measured|അളന്നിട്ടില്ല)\\s*' }),
  cf('temperature', 'Temperature (°C)', 'ശരീരതാപനില', undefined, { pattern: '\\s*(\\d{2}(\\.\\d)?|[Nn]ot measured|അളന്നിട്ടില്ല)\\s*' }),
];

export const VISIT_ROLE: Record<string, CardField[]> = {
  supervisor: [cf('mobility', 'Mobility & daily care', 'ചലനം, ഭക്ഷണം, ശുചിത്വം, സുരക്ഷ, ഉപകരണങ്ങൾ', 'notes'), cf('duty_staff', 'Duty staff', 'ഡ്യൂട്ടി സ്റ്റാഫും നിർദേശങ്ങളും'), cf('internship', 'Internship review', 'പരിശീലനയോഗ്യത, സമ്മതം, മേൽനോട്ടം')],
  nurse: [cf('nursing_care', 'Nursing care', 'മുറിവ്, കത്തീറ്റർ, ട്യൂബ് ഫീഡിങ്, ചെയ്ത പരിചരണം', 'notes'), cf('progress', 'Progress', 'മുൻ വിസിറ്റിൽ നിന്നുള്ള മാറ്റം')],
  doctor: [cf('diagnosis', 'Diagnosis', 'ഡോക്ടറുടെ വിലയിരുത്തൽ', 'notes'), cf('doctor_orders', 'Doctor orders', 'ചികിത്സാ നിർദേശങ്ങളും റിവ്യൂവും', 'notes')],
};

export const VISIT_PLAN: CardField[] = [
  cf('treatment_plan', 'Treatment plan', 'നിലവിലെ ചികിത്സയും മരുന്നുകളും നിർദേശിച്ച വ്യക്തിയും', 'notes'),
  cf('start_date', 'Start date', 'തുടക്കം', 'date'),
  cf('duration', 'Duration or review', 'എത്ര ദിവസം അല്ലെങ്കിൽ പുനഃപരിശോധന തീയതി'),
  cf('next_visit', 'Next visit', 'അടുത്ത വിസിറ്റ്', 'date'),
  cf('assigned_to', 'Assigned to', 'അടുത്തതായി പോകേണ്ട വ്യക്തി'),
  cf('handover', 'Handover', 'അടുത്തയാൾ ശ്രദ്ധിക്കേണ്ട കാര്യങ്ങൾ', 'notes'),
];

export const ALL_VISIT_FIELDS = [...VISIT_COMMON, ...Object.values(VISIT_ROLE).flat(), ...VISIT_PLAN];

function cardFields(list: CardField[], v: Values, opts: { required?: string[] } = {}) {
  return list.map((f) => {
    const req = opts.required?.includes(f.name) ? ' required' : '';
    const input = f.type === 'notes'
      ? `<textarea name="${f.name}" rows="3"${req}>${esc(v[f.name])}</textarea>`
      : `<input autocomplete="off" type="${f.type ?? 'text'}" name="${f.name}" value="${esc(v[f.name])}"${f.pattern ? ` pattern="${esc(f.pattern)}"` : ''}${f.placeholder ? ` placeholder="${esc(f.placeholder)}"` : ''}${f.type === 'number' ? ' min="0" max="120"' : ''}${req}>`;
    return `<label>${esc(f.en)}<small>${esc(f.ml)}</small>${input}</label>`;
  }).join('');
}

export type CardCtx = {
  entityName: string;
  patient: any; client: any;
  last: any | null;              // latest visit
  visits: any[]; assessments: any[];
  tab: number;
  backHref: string; gpsRequired: boolean;
  canEditPatient: boolean; canVisit: boolean;
  defaultType: string;           // visit type preselected from the user's role
  staffName?: string;
  flash?: string; error?: string;
  nowLocal: string;
};

export function careCardPage(c: CardCtx) {
  const p = c.patient, l = c.last;
  const vv: Values = { visit_at: c.nowLocal, measured_at: c.nowLocal, assigned_to: '' };
  const typeOpts = VISIT_TYPES.map(([k, en, m]) => `<option value="${k}"${k === c.defaultType ? ' selected' : ''}>${en} / ${m}</option>`).join('');
  const sugar = l?.sugar && !/not measured|അളന്നിട്ടില്ല/i.test(l.sugar) ? `ഷുഗർ ${esc(l.sugar)}` : 'ഷുഗർ അളന്നിട്ടില്ല';
  const header = `<header>${esc(c.entityName.toUpperCase())} · V2<h2>Patient Care Card</h2>${esc(p.name)} · ${esc(p.patient_code)} / Client ${esc(c.client.client_code)}<br>
പ്രധാന പ്രശ്നം · ${esc(p.main_concern || '—')}<br>
${l ? `${esc(dmyt(l.visit_at))} · ${esc(l.visit_type ? VISIT_TYPES.find((x) => x[0] === l.visit_type)?.[1] : '')} · BP ${esc(l.bp || '—')}${/\d/.test(l.bp ?? '') ? ' mmHg' : ''}<br>${sugar} · അടുത്ത വിസിറ്റ് ${esc(dmy(l.next_visit) || '—')}` : 'വിസിറ്റുകൾ ഇതുവരെ ഇല്ല · No visits yet'}
${p.age || p.gender ? `<small>${esc([p.age ? `${p.age} yrs` : '', p.gender].filter(Boolean).join(' · '))}</small>` : ''}</header>`;

  const patientPanel = `<section><h3>Patient details · അടിസ്ഥാന വിവരങ്ങൾ</h3>
<form method="post" action="/care/patients/${p.id}">${cardFields(PATIENT_FIELDS, { ...p, reported_on: p.reported_on ?? '' }, { required: ['name'] })}
<p><small>കുടുംബം നൽകിയ വിവരങ്ങൾ ക്ലിനിക്കൽ പരിശോധനയ്ക്ക് ശേഷം മാത്രം സ്ഥിരീകരിക്കുക. · Confirm family-reported details only after a clinical check.</small></p>
${c.canEditPatient ? '<button>Save patient details · സേവ് ചെയ്യുക</button>' : ''}
</form>
<p class="no-print"><a class="btn light" href="/care/assess/new?client_id=${c.client.id}&patient_id=${p.id}">+ Care assessment · വിലയിരുത്തൽ</a></p></section>`;

  const roleDivs = Object.entries(VISIT_ROLE).map(([k, list]) => `<div data-role="${k}">${cardFields(list, {})}</div>`).join('');
  const visitPanel = `<section><h3>My Visits · അസൈൻ ചെയ്ത വിസിറ്റ്</h3>${esc(p.name)} · ${esc(p.patient_code)} · മുൻ വിസിറ്റ് History-യിൽ കാണാം
${c.canVisit ? `<form method="post" action="/care/patients/${p.id}/visits" data-gps>${gpsFields}
<label>Visit type<small>വിസിറ്റിന്റെ ഉദ്ദേശ്യം</small><select name="visit_type" id="vtype" required>${typeOpts}</select></label>
${cardFields(VISIT_COMMON, vv, { required: ['visit_at'] })}
<div id="role">${roleDivs}</div>
${cardFields(VISIT_PLAN, {})}
<div class="err hidden gps-msg" role="alert"></div>
<button type="submit">Submit to Office · ഓഫീസിലേക്ക് അയക്കുക</button>
<p><small>Your location is recorded when you submit. · സമർപ്പിക്കുമ്പോൾ നിങ്ങളുടെ ലൊക്കേഷൻ രേഖപ്പെടുത്തും.</small></p>
</form>` : '<p><small>You can view this card. Visits are entered by the staff on duty and supervisors.</small></p>'}</section>`;

  const vBadge = (s: string) => `<span class="pill ${s === 'reviewed' ? '' : 'amber'}">${s === 'reviewed' ? 'Reviewed' : 'Submitted'}</span>`;
  const history = [
    ...c.visits.map((x) => ({ at: x.visit_at || x.created_at, html: `<details${x === c.visits[0] ? ' open' : ''}><summary>${esc(dmyt(x.visit_at || x.created_at))} · ${esc(VISIT_TYPES.find((t) => t[0] === x.visit_type)?.[1] ?? x.visit_type)} ${vBadge(x.status)}${x.geo_flag ? '<span class="pill red">far from home</span>' : ''}</summary>
${[x.complaint, x.bp ? `BP ${x.bp}${/\d/.test(x.bp) ? ' mmHg' : ''}` : '', x.sugar ? `Sugar ${x.sugar}` : '', x.pulse ? `Pulse ${x.pulse}` : '', x.spo2 ? `SpO₂ ${x.spo2}%` : '', x.temperature ? `Temp ${x.temperature} °C` : ''].filter(Boolean).map(esc).join(' · ')}
${x.handover ? `<br><small>Handover · ${esc(x.handover)}</small>` : ''}<br><small>${esc(x.user_name ?? '')} · ${esc(x.ref_no)}${x.next_visit ? ` · അടുത്ത വിസിറ്റ് ${esc(dmy(x.next_visit))}` : ''}</small>
<p class="no-print"><a href="/care/visits/${x.id}">Open full visit →</a></p></details><hr>` })),
    ...c.assessments.map((a) => ({ at: a.created_at, html: `<details><summary>${esc(dmy(a.visit_date || a.created_at.slice(0, 10)))} · Care assessment ${vBadge(a.status)}</summary><small>${esc(a.assessor_name ?? '')} · ${esc(a.ref_no)}</small><p class="no-print"><a href="/care/assess/${a.id}">Open assessment →</a></p></details><hr>` })),
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const historyPanel = `<section><h3>Visit history · വിസിറ്റ് ചരിത്രം</h3>${history.length ? history.map((h) => h.html).join('') : '<p><small>No visits or assessments yet. · ഇതുവരെ വിസിറ്റുകൾ ഇല്ല.</small></p>'}</section>`;

  const tabs = ['Client / Patient', 'Field Visit', 'History'];
  return `<!doctype html><html lang="ml"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(c.entityName)} | Patient Care · ${esc(p.patient_code)}</title>${CARD_CSS}</head><body>
<div class="top"><a href="${esc(c.backHref)}">← Back / തിരികെ</a><span>${c.staffName ? esc(c.staffName) : ''}</span></div>
${header}
${c.flash ? `<div class="msg">${esc(c.flash)}</div>` : ''}${c.error ? `<div class="err">${esc(c.error)}</div>` : ''}
<nav>${tabs.map((t, i) => `<button type="button" aria-pressed="${i === c.tab}">${t}</button>`).join('')}</nav>
<main>${patientPanel}${visitPanel}${historyPanel}</main>
<script>
var root=document.querySelector('main'),nb=document.querySelectorAll('nav button');
function show(i){[].forEach.call(root.children,function(p,j){p.hidden=i!==j;nb[j].setAttribute('aria-pressed',i===j)});try{history.replaceState(null,'','?tab='+i)}catch(e){}}
[].forEach.call(nb,function(b,i){b.onclick=function(){show(i)}});show(${c.tab});
var s=document.getElementById('vtype');
function roles(){if(!s)return;document.querySelectorAll('#role [data-role]').forEach(function(d){var on=d.dataset.role===s.value;d.hidden=!on;d.querySelectorAll('input,textarea,select').forEach(function(e){e.disabled=!on})})}
if(s){s.onchange=roles;roles()}
${c.canEditPatient ? '' : "document.querySelectorAll('form[action$=\"/care/patients/" + p.id + "\"] input,form[action$=\"/care/patients/" + p.id + "\"] textarea').forEach(function(e){e.readOnly=true})"}
</script>
${gpsScript(c.gpsRequired)}
</body></html>`;
}

/** One visit, read-only, in the card style */
export function visitPage(c: { entityName: string; v: any; patient: any; client: any; backHref: string; reviewHtml?: string; flash?: string }) {
  const v = c.v, data = JSON.parse(v.data_json || '{}');
  const rows = [...VISIT_COMMON, ...(VISIT_ROLE[v.visit_type] ?? []), ...VISIT_PLAN].filter((f) => data[f.name])
    .map((f) => `<dt>${esc(f.en)}<small>${esc(f.ml)}</small></dt><dd>${esc(f.type?.startsWith('date') ? dmyt(String(data[f.name]).replace('T', ' ')) : data[f.name])}</dd>`).join('');
  return `<!doctype html><html lang="ml"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(v.ref_no)} · Patient visit</title>${CARD_CSS}</head><body>
<div class="top"><a href="${esc(c.backHref)}">← Back / തിരികെ</a><button class="light" onclick="window.print()">Print</button></div>
<header>${esc(c.entityName.toUpperCase())} · ${esc(v.ref_no)}<h2>${esc(VISIT_TYPES.find((t) => t[0] === v.visit_type)?.[1] ?? v.visit_type)} visit</h2>${esc(c.patient.name)} · ${esc(c.patient.patient_code)} / Client ${esc(c.client.client_code)}<br>
<small>${esc(v.user_name ?? '')} · ${esc(dmyt(v.visit_at || v.created_at))} · ${v.status === 'reviewed' ? 'Reviewed by office' : 'Waiting for office review'}</small></header>
${c.flash ? `<div class="msg">${esc(c.flash)}</div>` : ''}
<section><dl class="kv">${rows || '<dd>No details entered.</dd>'}</dl>
<p><small>${v.lat != null ? `Location recorded${v.distance_m != null ? ` · ${v.distance_m} m from the client's home` : ''}${v.accuracy ? ` (±${v.accuracy} m)` : ''}` : 'No location recorded'}${v.geo_flag ? ' · <b>outside the expected area</b>' : ''}</small></p></section>
${c.reviewHtml ?? ''}
</body></html>`;
}

/** Read the visit form */
export function readVisit(f: FormData): Values {
  const type = String(f.get('visit_type') ?? '');
  const list = [...VISIT_COMMON, ...(VISIT_ROLE[type] ?? []), ...VISIT_PLAN];
  const out: Values = { visit_type: type };
  for (const fl of list) out[fl.name] = String(f.get(fl.name) ?? '').trim().slice(0, 4000);
  return out;
}
