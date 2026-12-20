// Public nurse / caregiver sign-up. The account can sign in at once but only sees "waiting for approval" until a
// manager or the owner approves it in Staff approvals. Only the last 4 digits of the ID number are stored.
import { router, form } from './_shared';
import { BarePage } from '../views/layout';
import { ID_PROOF_TYPES, SERVICE_TYPES } from '../lib/config';
import { hashPassword, recordFailure, startSession, tooManyAttempts } from '../lib/auth';
import { phone10, today } from '../lib/util';
import { idLast4 } from '../services/importer';
import { SCREENING, trackReferral } from '../services/people';
import { t } from '../i18n';

const r = router();

const DESIGNATIONS = ['Home Nurse', 'GNM Nurse', 'ANM Nurse', 'BSc Nurse', 'Caregiver', 'Home maid', 'Bystander', 'Physiotherapist', 'Other'];

async function options(app: any) {
  const ents = await app.db.all(`SELECT id, name FROM entities WHERE active = 1 AND kind != 'academy' ORDER BY id`);
  const brs = await app.db.all(`SELECT b.id, b.entity_id, b.name FROM branches b JOIN entities e ON e.id = b.entity_id WHERE e.active = 1 AND b.active = 1 AND e.kind != 'academy' ORDER BY b.entity_id, b.name`);
  return { ents, brs };
}

function JoinForm({ ents, brs, v = {}, errors = [] }: { ents: any[]; brs: any[]; v?: Record<string, string>; errors?: string[] }) {
  const L = ({ en, ml, children, req }: { en: string; ml: string; children: any; req?: boolean }) => (
    <label class="block"><span class="text-sm font-medium text-slate-700">{t(en)}{req ? <span class="text-rose-600"> *</span> : null}</span><span class="block text-xs text-slate-500">{ml}</span><div class="mt-1">{children}</div></label>
  );
  return (
    <div class="mx-auto max-w-2xl p-4 sm:p-8">
      <div class="mb-5 flex items-center gap-3">
        <img src="/brand/logo-mark.webp" alt="" class="h-12 w-12 rounded-xl bg-white p-1 shadow" />
        <div><h1 class="text-xl font-bold text-slate-900">{t('Register as a nurse / caregiver')}</h1><p class="text-sm text-slate-500">നഴ്‌സ് / കെയർഗിവർ രജിസ്ട്രേഷൻ · {t('The office checks your details before you can take duties.')}</p></div>
      </div>
      {errors.length ? <div class="mb-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{errors.map((e) => <div>{t(e)}</div>)}</div> : null}
      <form method="post" action="/join" enctype="multipart/form-data" class="card space-y-4 p-5" x-data={`{ent:'${v.entity_id ?? ents[0]?.id ?? ''}',busy:false}`} {...{ '@submit': 'busy=true' }}>
        <input type="text" name="website" class="hidden" tabindex={-1} autocomplete="off" aria-hidden="true" />
        <input type="hidden" name="src" value={v.src ?? ''} />
        <div class="grid gap-4 sm:grid-cols-2">
          <L en="Work with" ml="ഏത് സ്ഥാപനത്തിൽ" req><select name="entity_id" class="inp" x-model="ent" required>{ents.map((e) => <option value={e.id} selected={String(e.id) === v.entity_id}>{e.name}</option>)}</select></L>
          <L en="Nearest office" ml="അടുത്തുള്ള ഓഫീസ്" req><select name="branch_id" class="inp" required>{brs.map((b) => <option value={b.id} x-show={`ent=='${b.entity_id}'`} selected={String(b.id) === v.branch_id}>{b.name}</option>)}</select></L>
          <L en="Full name" ml="മുഴുവൻ പേര്" req><input name="name" value={v.name ?? ''} required maxlength={100} class="inp" /></L>
          <L en="Mobile number (your login)" ml="മൊബൈൽ നമ്പർ (ലോഗിൻ)" req><input name="phone" value={v.phone ?? ''} required inputmode="numeric" pattern="[0-9 +]{10,14}" class="inp" placeholder="98xxxxxxxx" /></L>
          <L en="Gender" ml="ലിംഗം" req><select name="gender" class="inp" required><option value="">—</option>{[['female', 'Female / സ്ത്രീ'], ['male', 'Male / പുരുഷൻ'], ['other', 'Other']].map(([k, l]) => <option value={k} selected={v.gender === k}>{l}</option>)}</select></L>
          <L en="Date of birth" ml="ജനനത്തീയതി"><input type="date" name="dob" value={v.dob ?? ''} max={today()} class="inp" /></L>
          <L en="I am a" ml="തസ്തിക" req><select name="designation" class="inp" required>{DESIGNATIONS.map((d) => <option selected={v.designation === d}>{d}</option>)}</select></L>
          <L en="Main service" ml="പ്രധാന സേവനം"><select name="service_type" class="inp"><option value="">—</option>{Object.entries(SERVICE_TYPES).map(([k, l]) => <option value={k} selected={v.service_type === k}>{l}</option>)}</select></L>
          <L en="Experience (years)" ml="പരിചയം (വർഷം)"><input type="number" name="experience_years" min="0" max="60" value={v.experience_years ?? ''} class="inp" /></L>
          <L en="Languages" ml="ഭാഷകൾ"><input name="languages" value={v.languages ?? ''} maxlength={100} class="inp" placeholder="Malayalam, Tamil…" /></L>
        </div>
        <L en="Skills" ml="കഴിവുകൾ (ഉദാ: കത്തീറ്റർ കെയർ, ട്യൂബ് ഫീഡിങ്, ബെഡ്സോർ കെയർ)"><textarea name="skills" rows={2} maxlength={600} class="inp">{v.skills ?? ''}</textarea></L>
        <div class="grid gap-4 sm:grid-cols-2">
          <L en="Address" ml="വിലാസം" req><textarea name="address" rows={2} required maxlength={400} class="inp">{v.address ?? ''}</textarea></L>
          <div class="space-y-4">
            <L en="Home area / place" ml="സ്ഥലം" req><input name="home_area" value={v.home_area ?? ''} required maxlength={80} class="inp" /></L>
            <L en="District" ml="ജില്ല"><input name="district" value={v.district ?? ''} maxlength={60} class="inp" /></L>
          </div>
        </div>
        <fieldset class="rounded-xl border border-slate-200 p-4">
          <legend class="px-1 text-sm font-semibold">{t('Proof of identity')} · തിരിച്ചറിയൽ രേഖ</legend>
          <div class="grid gap-4 sm:grid-cols-2">
            <L en="ID proof type" ml="രേഖയുടെ തരം" req><select name="id_proof_type" class="inp" required>{Object.entries(ID_PROOF_TYPES).map(([k, l]) => <option value={k} selected={(v.id_proof_type ?? 'aadhaar') === k}>{l}</option>)}</select></L>
            <L en="ID number — last 4 digits only" ml="അവസാന 4 അക്കങ്ങൾ മാത്രം" req><input name="id_proof_last4" value={v.id_proof_last4 ?? ''} required maxlength={24} class="inp" placeholder="e.g. 4821" /></L>
          </div>
          <p class="mt-2 text-xs text-slate-500">{t('Only the last 4 digits are kept. Never type the full Aadhaar number.')}</p>
          <div class="mt-3 grid gap-4 sm:grid-cols-2">
            <L en="ID proof photo / PDF" ml="രേഖയുടെ ഫോട്ടോ / PDF" req><input type="file" name="id_file" accept="image/*,application/pdf" required class="inp" /></L>
            <L en="Your photo" ml="നിങ്ങളുടെ ഫോട്ടോ"><input type="file" name="photo" accept="image/*" capture="user" class="inp" /></L>
            <L en="Nursing / caregiver certificate" ml="നഴ്‌സിങ് / കെയർഗിവർ സർട്ടിഫിക്കറ്റ്"><input type="file" name="cert_file" accept="image/*,application/pdf" class="inp" /></L>
          </div>
        </fieldset>
        <fieldset class="rounded-xl border border-slate-200 p-4">
          <legend class="px-1 text-sm font-semibold">{t('A few quick questions')} · ചില ചോദ്യങ്ങൾ</legend>
          <div class="grid gap-4 sm:grid-cols-2">
            {SCREENING.map(([k, q, opts]) => <L en={q} ml="" req><select name={`q_${k}`} class="inp" required><option value="">—</option>{opts.map((o) => <option selected={v[`q_${k}`] === o}>{o}</option>)}</select></L>)}
          </div>
        </fieldset>
        <L en="Referred by a staff member? Their mobile number" ml="ഞങ്ങളുടെ സ്റ്റാഫ് പരിചയപ്പെടുത്തിയതാണോ? അവരുടെ മൊബൈൽ"><input name="ref_phone" value={v.ref_phone ?? ''} inputmode="numeric" maxlength={14} class="inp" /></L>
        <div class="grid gap-4 sm:grid-cols-2">
          <L en="Password (min 8 characters)" ml="പാസ്‌വേഡ് (കുറഞ്ഞത് 8 അക്ഷരം)" req><input type="password" name="password" required minlength={8} autocomplete="new-password" class="inp" /></L>
          <L en="Repeat password" ml="പാസ്‌വേഡ് വീണ്ടും" req><input type="password" name="confirm" required minlength={8} autocomplete="new-password" class="inp" /></L>
        </div>
        <label class="flex items-start gap-2 text-sm text-slate-600"><input type="checkbox" name="consent" value="1" required class="mt-1 h-4 w-4" /> <span>{t('My details are true. The office may verify my documents and contact me.')}<span class="block text-xs">എന്റെ വിവരങ്ങൾ ശരിയാണ്; ഓഫീസിന് രേഖകൾ പരിശോധിക്കാം.</span></span></label>
        <button class="btn btn-p w-full !py-3" x-bind:disabled="busy">{t('Register')} · രജിസ്റ്റർ ചെയ്യുക</button>
        <p class="text-center text-sm"><a href="/login" class="text-teal-700 underline">{t('Already registered? Sign in')}</a></p>
        <p class="text-center text-xs text-slate-500">{t('No time now?')} <a href={`/join/quick${v.src ? `?src=${encodeURIComponent(v.src)}` : ''}`} class="text-teal-700 underline">{t('Leave just your name and mobile')}</a> — {t('the office will call you.')}</p>
      </form>
    </div>
  );
}

r.get('/join', async (c) => {
  const app = c.get('app');
  if (app.user) return c.redirect('/field');
  const o = await options(app);
  const q = (k: string, n = 40) => String(c.req.query(k) ?? '').replace(/[^\w .+-]/g, '').slice(0, n);
  const v: Record<string, string> = { src: q('src'), ref_phone: q('ref', 14), phone: q('phone', 14) };
  const ent = o.ents.find((e: any) => String(e.id) === q('e')); if (ent) v.entity_id = String(ent.id);
  return c.html(<BarePage title={t('Register')} appName={app.env.APP_NAME} lang={app.lang}><JoinForm {...o} v={v} /></BarePage>);
});

/* ---------- quick registration: name + mobile only (no login yet). The office calls and sends the full link. ---------- */
const SOURCES = ['whatsapp', 'facebook', 'instagram', 'website', 'referral', 'walk_in', 'other'];
r.get('/join/quick', async (c) => {
  const app = c.get('app');
  const o = await options(app);
  const src = String(c.req.query('src') ?? '').replace(/\W/g, '').slice(0, 20);
  return c.html(<BarePage title={t('Register')} appName={app.env.APP_NAME} lang={app.lang}>
    <div class="mx-auto max-w-md p-4">
      <form method="post" action="/join/quick" class="card space-y-3 p-5">
        <img src="/brand/logo-mark.webp" alt="" class="h-12 w-12 rounded-xl bg-white p-1 shadow" />
        <h1 class="text-xl font-bold">{t('Nursing jobs — quick registration')}</h1>
        <p class="text-sm text-slate-500">പേരും മൊബൈലും മാത്രം — ഓഫീസ് നിങ്ങളെ വിളിക്കും.</p>
        <input type="text" name="website" class="hidden" tabindex={-1} autocomplete="off" aria-hidden="true" />
        <input type="hidden" name="src" value={src} />
        <div x-data={`{ent:'${o.ents[0]?.id ?? ''}'}`} class="space-y-3">
          <select name="entity_id" class="inp" required x-model="ent">{o.ents.map((e: any) => <option value={e.id}>{e.name}</option>)}</select>
          <select name="branch_id" class="inp" required>{o.brs.map((b: any) => <option value={b.id} x-show={`ent=='${b.entity_id}'`}>{t('Nearest office')}: {b.name}</option>)}</select>
        </div>
        <input name="name" required maxlength={100} class="inp" placeholder={t('Full name') + ' · പേര്'} />
        <input name="phone" required inputmode="numeric" pattern="[0-9 +]{10,14}" class="inp" placeholder={t('Mobile number') + ' · മൊബൈൽ'} />
        <input name="home_area" maxlength={80} class="inp" placeholder={t('Your place') + ' · സ്ഥലം'} />
        <button class="btn btn-p w-full !py-3">{t('Send')} · അയയ്ക്കുക</button>
        <p class="text-center text-xs"><a href={`/join${src ? `?src=${src}` : ''}`} class="text-teal-700 underline">{t('Register fully now')}</a></p>
      </form>
    </div></BarePage>);
});

r.post('/join/quick', async (c) => {
  const app = c.get('app');
  const f = await form(c);
  if (f.get('website')) return c.redirect('/login');
  const key = `join|${c.req.header('cf-connecting-ip') ?? ''}`;
  const done = (msg: string, status = 200) => c.html(<BarePage title={t('Register')} appName={app.env.APP_NAME} lang={app.lang}><div class="mx-auto max-w-md p-4"><div class="card p-6 text-center"><p class="text-lg font-semibold">{t(msg)}</p><p class="mt-3 text-sm"><a href="/join" class="text-teal-700 underline">{t('Register fully now')}</a></p></div></div></BarePage>, status as any);
  if (await tooManyAttempts(app.db, key)) return done('Too many registrations from this connection. Try again in a few minutes.', 429);
  const o = await options(app);
  const ent = o.ents.find((e: any) => String(e.id) === String(f.get('entity_id')));
  const br = o.brs.find((b: any) => String(b.id) === String(f.get('branch_id')) && b.entity_id === ent?.id) ?? o.brs.find((b: any) => b.entity_id === ent?.id);
  const name = String(f.get('name') ?? '').trim().slice(0, 100);
  const phone = phone10(f.get('phone'));
  if (!ent || !br || name.length < 3 || !phone || phone.length !== 10) return done('Enter your name and a valid 10-digit mobile number.', 422);
  await recordFailure(app.db, key);
  if (await app.db.value('SELECT id FROM staff_members WHERE phone = ?', phone)) return done('Thank you — we already have your number. The office will contact you.');
  const src = String(f.get('src') ?? '');
  const sid = await app.insert('staff_members', {
    entity_id: ent.id, branch_id: br.id, staff_code: await app.nextCode(ent.id, 'ST'), name, phone, home_area: String(f.get('home_area') ?? '').trim().slice(0, 80) || null,
    designation: 'Home Nurse', employment: 'temporary', staff_type: 'nurse', approval: 'pending', status: 'inactive', verification: 'pending', signup_at: app.now(),
    recruit_stage: 'applied', source: SOURCES.includes(src) ? src : 'other', notes: 'Quick registration (name + mobile)',
  });
  await app.alert('signup', `Quick registration: ${name} (${phone}) — call and send the full form`, { level: 'warning', entity_id: ent.id, branch_id: br.id, url: `/recruitment/${sid}`, dedupe_key: `signup-${sid}` });
  return done('Thank you! The office will call you soon. · നന്ദി! ഓഫീസ് ഉടൻ വിളിക്കും.');
});

r.post('/join', async (c) => {
  const app = c.get('app');
  const f = await form(c);
  const o = await options(app);
  const v = Object.fromEntries([...f.entries()].filter(([k, x]) => typeof x === 'string' && !['password', 'confirm'].includes(k)).map(([k, x]) => [k, String(x)])) as Record<string, string>;
  const again = (errors: string[], status = 422) => c.html(<BarePage title={t('Register')} appName={app.env.APP_NAME} lang={app.lang}><JoinForm {...o} v={v} errors={errors} /></BarePage>, status as any);
  if (f.get('website')) return c.redirect('/login'); // bots fill the hidden field
  const key = `join|${c.req.header('cf-connecting-ip') ?? ''}`;
  if (await tooManyAttempts(app.db, key)) return again(['Too many registrations from this connection. Try again in a few minutes.'], 429);

  const errors: string[] = [];
  const s = (k: string, n = 200) => { const x = String(f.get(k) ?? '').trim(); return x ? x.slice(0, n) : null; };
  const ent = o.ents.find((e: any) => String(e.id) === s('entity_id'));
  const br = o.brs.find((b: any) => String(b.id) === s('branch_id') && b.entity_id === ent?.id);
  if (!ent || !br) errors.push('Choose where you want to work and the nearest office.');
  const name = s('name', 100);
  if (!name || name.length < 3) errors.push('Enter your full name.');
  const phone = phone10(f.get('phone'));
  if (!phone || phone.length !== 10) errors.push('Enter a valid 10-digit mobile number.');
  else if (await app.db.value('SELECT id FROM users WHERE phone = ?', phone)) errors.push('This mobile number already has a login. Sign in, or use "Forgot password" with the office.');
  const quick = phone ? await app.db.first<any>('SELECT * FROM staff_members WHERE phone = ?', phone) : null;
  if (quick && (quick.user_id || !quick.recruit_stage)) errors.push('This mobile number is already registered with the office. Ask the office to create your login.');
  if (!['female', 'male', 'other'].includes(s('gender') ?? '')) errors.push('Choose your gender.');
  const dob = s('dob');
  if (dob && (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || dob > today())) errors.push('Date of birth is not valid.');
  if (!s('address') || !s('home_area')) errors.push('Enter your address and home area.');
  const idType = s('id_proof_type') ?? '';
  if (!(idType in ID_PROOF_TYPES)) errors.push('Choose the ID proof type.');
  const last4 = idLast4(s('id_proof_last4'));
  if (!last4) errors.push('ID number: enter the last 4 digits.');
  const idFile: any = f.get('id_file');
  if (!(idFile instanceof File) || idFile.size === 0) errors.push('Upload a photo or PDF of your ID proof.');
  const pw = String(f.get('password') ?? '');
  if (pw.length < 8 || pw !== f.get('confirm')) errors.push('Passwords must match and be at least 8 characters.');
  if (!f.get('consent')) errors.push('Tick the box to confirm your details.');
  const exp = s('experience_years') ? Number(s('experience_years')) : null;
  if (exp !== null && (!Number.isInteger(exp) || exp < 0 || exp > 60)) errors.push('Experience must be a whole number of years.');
  const screening: Record<string, string> = {};
  for (const [k, , opts] of SCREENING) { const a = s(`q_${k}`); if (!a || !opts.includes(a)) errors.push('Answer the quick questions.'); else screening[k] = a; }
  if (errors.length) return again([...new Set(errors)]);

  // files first: a wrong file type stops the sign-up before anything is saved
  const store = async (folder: string, file: unknown, imageOnly = false) => app.upload(folder, file, imageOnly);
  let idKey: string | null, photoKey: string | null, certKey: string | null;
  try {
    idKey = await store('staff-signup', idFile);
    photoKey = await store('staff-signup', f.get('photo'), true);
    certKey = await store('staff-signup', f.get('cert_file'));
  } catch (e) {
    return again([(e as Error).message]);
  }

  await recordFailure(app.db, key); // counts registrations from this connection (6 → short pause)
  const uid = await app.insert('users', { name, phone, password_hash: await hashPassword(pw), role: 'nurse', entity_id: ent.id, branch_id: br.id, is_active: 1 });
  const src = s('src', 20);
  const rec: Record<string, any> = {
    entity_id: ent.id, branch_id: br.id, user_id: uid, name, phone, gender: s('gender'), dob,
    designation: s('designation', 60) ?? 'Home Nurse', service_type: s('service_type') && s('service_type')! in SERVICE_TYPES ? s('service_type') : null,
    experience_years: exp, languages: s('languages', 100), skills: s('skills', 600), address: s('address', 400), home_area: s('home_area', 80), district: s('district', 60), state: 'Kerala',
    id_proof_type: idType, id_proof_last4: last4, aadhaar_key: idKey, photo_key: photoKey, employment: 'temporary', staff_type: 'nurse',
    approval: 'pending', status: 'inactive', verification: 'pending', signup_at: app.now(),
    recruit_stage: 'screening', screening_json: JSON.stringify(screening), qualification: screening.qualification ?? null, source: quick?.source ?? (src && /^[a-z_]+$/.test(src) ? src : 'website'),
  };
  let sid: number;
  if (quick) { sid = quick.id; await app.patch('staff_members', sid, rec, quick); }
  else sid = await app.insert('staff_members', { ...rec, staff_code: await app.nextCode(ent.id, 'ST') });
  await trackReferral(app, { id: sid, entity_id: ent.id, name }, s('ref_phone', 14));
  if (idKey) await app.insert('staff_documents', { entity_id: ent.id, branch_id: br.id, staff_member_id: sid, doc_type: 'aadhaar', file_key: idKey, notes: 'Uploaded at sign-up', created_by: uid });
  if (certKey) await app.insert('staff_documents', { entity_id: ent.id, branch_id: br.id, staff_member_id: sid, doc_type: 'nursing_cert', file_key: certKey, notes: 'Uploaded at sign-up', created_by: uid });
  await app.alert('signup', `New nurse sign-up: ${name} (${phone})`, { level: 'warning', entity_id: ent.id, branch_id: br.id, url: '/staff-approvals', dedupe_key: `signup-${sid}` });
  await startSession(c, app.db, uid, false);
  app.setFlash({ ok: 'Registered. The office will check your details — you will see open duties here once approved.' });
  return c.redirect('/field');
});

export default r;
