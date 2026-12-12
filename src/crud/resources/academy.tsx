// DearCare Academy: courses, batches, students, admissions & fees, faculty, certificates, placements.
import { F } from '../fields';
import { Opt } from '../options';
import { resource } from '../types';
import { UserError } from '../../lib/app';
import { DOC_TYPES } from '../../lib/config';
import { addMonths, dmy, enumOptions, inr, label, monthEnd, monthStart, randomCode, today } from '../../lib/util';
import { Badge, Card, Empty } from '../../views/ui';
import { batchPl } from '../../services/reports';
import { sessionCost } from '../../services/payroll';
import { attendancePercent, feeBalance, netFee, placeAsStaff, scorePercent } from '../../services/academy';
import { raw } from 'hono/html';
import { slugify } from './website';

const two = (a: any, b: any) => <>{a ?? '—'}<div class="text-xs text-slate-500">{b ?? ''}</div></>;
const ACADEMY = { entityKind: 'academy', module: 'academy' } as const;

export const courses = resource({
  ...ACADEMY, slug: 'courses', table: 'courses', title: 'Courses', singular: 'Course', hasBranch: false, search: ['t.name', 't.code'],
  fields: () => [
    F.text('code', 'Course code', { required: true, maxLength: 20, unique: true }),
    F.text('name', 'Course name', { required: true }),
    F.number('duration_days', 'Duration (days)', { required: true, integer: true, min: 1, default: 15 }),
    F.number('fee', 'Course fee (₹)', { required: true }),
    F.number('theory_hours', 'Theory hours', { integer: true }),
    F.number('practical_hours', 'Practical hours', { integer: true }),
    F.number('field_hours', 'Field / clinical hours', { integer: true }),
    F.number('pass_mark', 'Pass mark (%)', { required: true, integer: true, max: 100, default: 50 }),
    F.number('min_attendance', 'Minimum attendance (%)', { required: true, integer: true, max: 100, default: 80 }),
    F.bool('active', 'Open for admission', { default: 1 }),
    F.textarea('eligibility', 'Eligibility'),
    F.textarea('syllabus', 'Syllabus / modules (internal)'),
    F.section('Academy website'),
    F.bool('show_on_website', 'Show this course on the website', { default: 0 }),
    F.bool('featured', 'Feature on the home page', { default: 0 }),
    F.text('slug', 'Web address', { help: 'Leave empty to create it from the name, e.g. /courses/gda-general-nursing-assistant' }),
    F.number('website_order', 'Order on website', { integer: true, default: 0 }),
    F.text('tagline', 'Tagline', { wide: true, placeholder: 'One line shown under the course name' }),
    F.textarea('summary', 'Card summary', { maxLength: 260, help: 'Two lines shown on the course cards.' }),
    F.textarea('description', 'Overview', { help: 'Shown at the top of the course page. Blank line = new paragraph.' }),
    F.text('duration_label', 'Duration (as shown)', { placeholder: 'e.g. 45 days, 3 months + internship' }),
    F.text('age_limit', 'Age limit (as shown)', { placeholder: 'e.g. Up to 30 years, No age limit' }),
    F.bool('show_fee', 'Show the fee on the website', { default: 0 }),
    F.file('image_key', 'Course image', { media: 'image' }),
    F.textarea('highlights', 'Why choose this course', { help: 'One per line:  Title | short text' }),
    F.textarea('curriculum', 'Curriculum', { help: 'One module per line:  Module title | point; point; point' }),
    F.textarea('careers', 'Career opportunities', { help: 'One per line.' }),
  ],
  beforeSave: async (app, d, rec) => {
    if (d.show_on_website || d.slug) {
      d.slug = slugify(d.slug || d.name || rec?.name);
      if (await app.db.value('SELECT id FROM courses WHERE slug = ? AND id != ?', d.slug, rec?.id ?? 0)) throw new UserError(['Another course already uses this web address.']);
    }
    if (!d.slug) d.slug = null;
  },
  select: ', (SELECT COUNT(*) FROM batches b WHERE b.course_id = t.id) AS batch_count',
  columns: [
    { key: 'code', label: 'Code' }, { key: 'name', label: 'Course' },
    { key: 'duration_days', label: 'Duration', render: (r) => `${r.duration_days} days` },
    { key: 'fee', label: 'Fee', render: (r) => inr(r.fee) },
    { key: 'batch_count', label: 'Batches' },
    { key: 'active', label: 'Status', render: (r) => <Badge v={r.active ? 'active' : 'inactive'} /> },
    { key: 'show_on_website', label: 'Website', render: (r) => (r.show_on_website ? <Badge v="on website" tone="blue" /> : <span class="text-xs text-slate-400">hidden</span>) },
  ],
  orderBy: 't.show_on_website DESC, t.website_order, t.name',
  actions: (app, r) => [
    { label: 'New batch', href: `/m/batches/new?course_id=${r.id}`, style: 'p' },
    ...(r.show_on_website && r.slug && app.env.SITE_URL ? [{ label: 'View on website', href: `${app.env.SITE_URL.replace(/\/$/, '')}/courses/${r.slug}`, blank: true }] : []),
  ],
  display: (r) => r.name,
});

export const batches = resource({
  ...ACADEMY, slug: 'batches', table: 'batches', title: 'Batches', singular: 'Batch', search: ['t.batch_code', 'c.name', 'f.name'],
  codeField: 'batch_code', codeType: 'BT', orderBy: 't.start_date DESC',
  select: ', c.name AS course_name, f.name AS faculty_name, br.name AS branch_name, (SELECT COUNT(*) FROM admissions a WHERE a.batch_id = t.id) AS students',
  joins: 'JOIN courses c ON c.id = t.course_id LEFT JOIN faculties f ON f.id = t.lead_faculty_id LEFT JOIN branches br ON br.id = t.branch_id',
  fields: () => [
    F.select('course_id', 'Course', Opt.courses, { required: true }),
    F.select('lead_faculty_id', 'Lead faculty', Opt.faculty),
    F.date('start_date', 'Start date', { required: true }),
    F.date('end_date', 'End date'),
    F.number('capacity', 'Seats', { required: true, integer: true, min: 1, default: 30 }),
    F.select('mode', 'Mode', enumOptions(['offline', 'online', 'blended']), { required: true, default: 'blended' }),
    F.select('status', 'Status', enumOptions(['planned', 'running', 'completed', 'cancelled']), { required: true, default: 'planned' }),
    F.textarea('notes', 'Notes'),
  ],
  columns: [
    { key: 'batch_code', label: 'Batch' }, { key: 'course_name', label: 'Course' },
    { key: 'start_date', label: 'Dates', render: (r) => `${dmy(r.start_date)} – ${dmy(r.end_date)}` },
    { key: 'faculty_name', label: 'Faculty' },
    { key: 'students', label: 'Students', render: (r) => `${r.students} / ${r.capacity}` },
    { key: 'status', label: 'Status', render: (r) => <Badge v={r.status} /> },
    { key: 'branch_name', label: 'Branch' },
  ],
  filters: { status: ['Status', enumOptions(['planned', 'running', 'completed', 'cancelled'])], course_id: ['Course', Opt.courses] },
  beforeSave: async (_a, d) => { if (d.end_date && d.end_date < d.start_date) throw new UserError('End date is before the start date.'); },
  display: (r) => `${r.batch_code}${r.course_name ? ' · ' + r.course_name : ''}`,
  actions: (_a, r) => [
    { label: 'Admit student', href: `/m/admissions/new?batch_id=${r.id}`, style: 'p' },
    { label: 'Certificates for passed students', href: `/academy/batch/${r.id}/certificates`, post: true, confirm: 'Create draft certificates for every student who meets attendance, marks and fee rules?' },
    { label: 'Print all certificates', href: `/academy/batch/${r.id}/certificates/print`, blank: true },
  ],
  panels: async (app, r) => {
    const pl = await batchPl(app, r.id);
    const adm = await app.db.all('SELECT a.*, s.name AS student_name FROM admissions a JOIN students s ON s.id = a.student_id WHERE a.batch_id = ? ORDER BY s.name', r.id);
    const att = new Map<number, number | null>();
    for (const a of adm) att.set(a.id, await attendancePercent(app, a.id));
    const sessions = await app.db.all('SELECT fs.*, f.name AS faculty_name, f.pay_type, f.rate FROM faculty_sessions fs JOIN faculties f ON f.id = fs.faculty_id WHERE fs.batch_id = ? ORDER BY fs.date DESC LIMIT 60', r.id);
    const costs = new Map<number, number>();
    for (const s of sessions) costs.set(s.id, await sessionCost(app, s));
    const fac = await Opt.faculty(app);
    const active = adm.filter((a) => a.status === 'active');
    const tiles: [string, string][] = [['billed', 'Fees billed'], ['fees', 'Fees collected'], ['receivable', 'Still to collect'], ['faculty', 'Faculty cost'], ['expenses', 'Other batch costs'], ['net', 'Batch profit']];
    return (
      <>
        <div class="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
          {tiles.map(([k, l]) => <div class="card p-3"><div class="text-xs text-slate-500">{l}</div><div class={`text-lg font-semibold ${k === 'net' ? ((pl as any).net < 0 ? 'text-rose-600' : 'text-emerald-700') : ''}`}>{inr((pl as any)[k])}</div></div>)}
        </div>
        <p class="mt-1 text-xs text-slate-500">Profit = approved fee receipts − faculty cost (from the teaching log) − approved expenses tagged to this batch.</p>
        <div class="mt-4 grid gap-4 xl:grid-cols-2">
          <form method="post" action={`/academy/batch/${r.id}/attendance`} class="card overflow-x-auto p-4">
            <div class="mb-3 flex flex-wrap items-end gap-2">
              <h2 class="font-semibold">Class attendance</h2>
              <input type="date" name="date" value={today()} max={today()} class="inp ml-auto !w-auto" />
              <select name="session_type" class="inp !w-auto"><option value="theory">Theory</option><option value="practical">Practical</option><option value="field">Field</option></select>
            </div>
            <div class="mb-2 text-xs"><button type="button" class="underline" onclick="document.querySelectorAll('.att-sel').forEach(s=>s.value='present')">All present</button> · <button type="button" class="underline" onclick="document.querySelectorAll('.att-sel').forEach(s=>s.value='absent')">All absent</button></div>
            <table class="tbl w-full"><thead><tr><th>Student</th><th>Attendance %</th><th>Fee balance</th><th>Today</th></tr></thead><tbody>
              {adm.length ? adm.map((a) => (
                <tr><td><a class="text-teal-700" href={`/m/admissions/${a.id}`}>{a.student_name}</a><div class="text-xs text-slate-500">{a.admission_no} · <Badge v={a.status} /></div></td>
                  <td>{att.get(a.id) ?? '—'}</td><td class={feeBalance(a) > 0 ? 'text-rose-600' : ''}>{inr(feeBalance(a))}</td>
                  <td>{a.status === 'active' ? <select name={`status_${a.id}`} class="att-sel inp !py-1"><option value="present">Present</option><option value="late">Late</option><option value="absent">Absent</option><option value="excused">Excused</option></select> : null}</td></tr>
              )) : <Empty cols={4} text="No admissions yet." />}
            </tbody></table>
            {active.length ? <button class="btn btn-p mt-3">Save attendance</button> : null}
          </form>
          <div class="card p-4">
            <h2 class="mb-3 font-semibold">Teaching log (drives faculty pay)</h2>
            <form method="post" action={`/academy/batch/${r.id}/session`} class="grid grid-cols-2 gap-2 border-b pb-4">
              <select name="faculty_id" class="inp col-span-2" required>{Object.entries(fac).map(([k, v]) => <option value={k} selected={String(r.lead_faculty_id) === k}>{v}</option>)}</select>
              <input type="date" name="date" value={today()} class="inp" required />
              <select name="session_type" class="inp"><option value="theory">Theory</option><option value="practical">Practical</option><option value="field">Field / clinical</option></select>
              <input type="number" step="0.5" name="hours" value="2" class="inp" placeholder="Hours" required />
              <input name="topic" class="inp" placeholder="Topic" />
              <button class="btn btn-p col-span-2">Log session</button>
            </form>
            <table class="tbl mt-2 w-full"><tbody>
              {sessions.length ? sessions.map((s) => <tr><td>{dmy(s.date)}</td><td>{s.faculty_name}</td><td>{label(s.session_type)} · {s.hours} h</td><td>{s.topic}</td><td>{inr(costs.get(s.id))}</td></tr>) : <Empty text="No sessions logged." />}
            </tbody></table>
          </div>
        </div>
      </>
    );
  },
});

export const students = resource({
  ...ACADEMY, slug: 'students', table: 'students', title: 'Students', singular: 'Student', search: ['t.name', 't.phone', 't.student_code', 't.email', 't.guardian_name', 't.guardian_phone', 't.district'],
  codeField: 'student_code', codeType: 'SD',
  select: `, br.name AS branch_name, (SELECT COUNT(*) FROM student_documents d WHERE d.student_id = t.id AND d.status = 'pending') AS pending_docs`,
  joins: 'LEFT JOIN branches br ON br.id = t.branch_id',
  fields: () => [
    F.text('name', 'Full name', { required: true }),
    F.tel('phone', 'Phone', { required: true }),
    F.email('email', 'Email'),
    F.select('gender', 'Gender', enumOptions(['female', 'male', 'other'])),
    F.date('dob', 'Date of birth'),
    F.select('course_id', 'Course interested in', Opt.courses),
    F.text('education', 'Education (e.g. SSLC, Plus Two, GNM)'),
    F.text('guardian_name', 'Guardian'),
    F.tel('guardian_phone', 'Guardian phone'),
    F.textarea('address', 'Address'),
    F.text('district', 'District'),
    F.file('photo_key', 'Photo', { imageOnly: true }),
    F.select('eligibility', 'Eligibility check', enumOptions(['pending', 'eligible', 'not_eligible']), { required: true, default: 'pending' }),
    F.select('status', 'Status', enumOptions(['registered', 'admitted', 'completed', 'placed', 'dropped']), { required: true, default: 'registered' }),
    F.textarea('notes', 'Notes'),
  ],
  columns: [
    { key: 'student_code', label: 'Code' },
    { key: 'name', label: 'Student', render: (r) => two(r.name, r.phone) },
    { key: 'education', label: 'Education' },
    { key: 'eligibility', label: 'Eligibility', render: (r) => <Badge v={r.eligibility} /> },
    { key: 'pending_docs', label: 'Documents', render: (r) => (r.pending_docs ? <Badge v={`${r.pending_docs} pending`} tone="amber" /> : '—') },
    { key: 'status', label: 'Status', render: (r) => <Badge v={r.status} /> },
    { key: 'branch_name', label: 'Branch' },
  ],
  filters: { status: ['Status', enumOptions(['registered', 'admitted', 'completed', 'placed', 'dropped'])], eligibility: ['Eligibility', enumOptions(['pending', 'eligible', 'not_eligible'])], source: ['Source', { website: 'Website registration' }] },
  display: (r) => `${r.name} · ${r.student_code}`,
  actions: (_a, r) => {
    const a: any[] = [{ label: 'Admit to batch', href: `/m/admissions/new?student_id=${r.id}`, style: 'p' }, { label: 'Record placement', href: `/m/placements/new?student_id=${r.id}` }];
    if (['completed', 'admitted'].includes(r.status)) {
      for (const e of _a.access.allEntities.filter((x) => x.kind !== 'academy')) {
        a.push({ label: `Join ${e.name} as staff`, href: `/students/${r.id}/make-staff/${e.id}`, post: true, confirm: `Create a staff record in ${e.name} for this student? Their certificate is copied to the staff documents.` });
      }
    }
    if (!r.user_id) a.push({ label: 'Create student login', href: `/people/student/${r.id}/login`, post: true, confirm: 'Create a student-portal login using the phone number?' });
    return a;
  },
  panels: async (app, r) => {
    const adm = await app.db.all('SELECT a.*, b.batch_code, c.name AS course_name FROM admissions a JOIN batches b ON b.id = a.batch_id JOIN courses c ON c.id = b.course_id WHERE a.student_id = ?', r.id);
    const stats = new Map<number, [number | null, number | null]>();
    for (const a of adm) stats.set(a.id, [await attendancePercent(app, a.id), await scorePercent(app, a.id)]);
    const docs = await app.db.all('SELECT * FROM student_documents WHERE student_id = ? ORDER BY id DESC', r.id);
    const docUrls = new Map<number, string | null>();
    for (const d of docs) docUrls.set(d.id, await app.fileUrl(d.file_key));
    const certs = await app.db.all('SELECT * FROM certificates WHERE student_id = ? ORDER BY id DESC', r.id);
    const places = await app.db.all('SELECT p.*, e.name AS entity_name FROM placements p LEFT JOIN entities e ON e.id = p.placed_entity_id WHERE p.student_id = ?', r.id);
    return (
      <>
      {r.profile_json ? (() => {
        let p: Record<string, any> = {};
        try { p = JSON.parse(r.profile_json); } catch { /* ignore */ }
        return (
          <Card title="Online registration form" cls="mb-5">
            <dl class="grid gap-x-6 gap-y-2 px-4 pb-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
              {Object.entries(p).filter(([, v]) => v !== '' && v != null).map(([k, v]) => <div><dt class="text-xs text-slate-500">{label(k)}</dt><dd class="whitespace-pre-line">{String(v)}</dd></div>)}
            </dl>
          </Card>
        );
      })() : null}
      <div class="grid gap-4 xl:grid-cols-2">
        <Card title="Admissions" cls="overflow-x-auto">
          <table class="tbl w-full"><thead><tr><th>Admission</th><th>Batch</th><th>Attendance</th><th>Score</th><th>Balance</th><th>Status</th></tr></thead><tbody>
            {adm.length ? adm.map((a) => <tr><td><a class="text-teal-700" href={`/m/admissions/${a.id}`}>{a.admission_no}</a></td><td>{a.batch_code} · {a.course_name}</td><td>{stats.get(a.id)![0] ?? '—'}%</td><td>{stats.get(a.id)![1] ?? '—'}%</td><td>{inr(feeBalance(a))}</td><td><Badge v={a.status} /></td></tr>) : <Empty cols={6} text="Not admitted yet." />}
          </tbody></table>
        </Card>
        <div class="card p-4">
          <h2 class="mb-3 font-semibold">Documents & verification</h2>
          <form method="post" enctype="multipart/form-data" action={`/students/${r.id}/documents`} class="mb-3 flex flex-wrap gap-2">
            <select name="doc_type" class="inp !w-auto">{Object.entries(DOC_TYPES).map(([k, v]) => <option value={k}>{v}</option>)}</select>
            <input type="file" name="file" required class="inp flex-1" /><button class="btn btn-g">Upload</button>
          </form>
          <table class="tbl w-full"><tbody>
            {docs.length ? docs.map((d) => (
              <tr><td>{DOC_TYPES[d.doc_type] ?? d.doc_type}</td><td><a class="text-teal-700 underline" target="_blank" href={docUrls.get(d.id) ?? '#'}>view</a></td><td><Badge v={d.status} /><div class="text-xs text-slate-500">{d.remarks}</div></td>
                <td>{d.status === 'pending' ? (
                  <form method="post" action={`/documents/${d.id}/verify`} class="flex gap-1"><input name="remarks" class="inp !py-1 !text-xs" placeholder="remarks" />
                    <button name="status" value="verified" class="btn btn-p !px-2 !py-1 text-xs">Verify</button><button name="status" value="rejected" class="btn btn-d !px-2 !py-1 text-xs">Reject</button></form>
                ) : null}</td></tr>
            )) : <Empty text="No documents uploaded." />}
          </tbody></table>
        </div>
        <Card title="Certificates" cls="overflow-x-auto">
          <table class="tbl w-full"><tbody>
            {certs.length ? certs.map((c) => <tr><td><a class="text-teal-700" href={`/m/certificates/${c.id}`}>{c.certificate_no}</a></td><td>{c.title}</td><td><Badge v={c.status} /></td><td>verified {c.verify_count}×</td></tr>) : <Empty text="None yet." />}
          </tbody></table>
        </Card>
        <Card title="Placements" cls="overflow-x-auto">
          <table class="tbl w-full"><tbody>
            {places.length ? places.map((p) => <tr><td>{dmy(p.placed_on)}</td><td>{p.entity_name ?? p.employer}</td><td>{p.position}</td><td><Badge v={p.status} /></td></tr>) : <Empty text="Not placed yet." />}
          </tbody></table>
        </Card>
      </div>
      </>
    );
  },
});

export const admissions = resource({
  ...ACADEMY, slug: 'admissions', table: 'admissions', title: 'Admissions & fees', singular: 'Admission', search: ['t.admission_no', 's.name', 's.phone', 's.student_code', 'c.name', 'b.batch_code'],
  codeField: 'admission_no', codeType: 'AD',
  select: ', s.name AS student_name, s.phone AS student_phone, b.batch_code, c.name AS course_name',
  joins: 'JOIN students s ON s.id = t.student_id JOIN batches b ON b.id = t.batch_id JOIN courses c ON c.id = b.course_id',
  fields: () => [
    F.select('student_id', 'Student', Opt.students, { required: true, createOnly: true }),
    F.select('batch_id', 'Batch', Opt.batches, { required: true, createOnly: true }),
    F.date('admitted_on', 'Admission date', { required: true, default: today() }),
    F.number('fee_total', 'Course fee (₹)', { help: 'Leave blank to use the course fee.' }),
    F.number('discount', 'Discount / scholarship (₹)', { default: 0 }),
    F.select('payment_plan', 'Payment plan', { full: 'Full payment', installments: 'Instalments', salary_deduction: 'Deduct from salary after placement' }, { required: true, default: 'full' }),
    F.number('installment_count', 'Number of instalments', { integer: true, min: 1, max: 24, virtual: true, createOnly: true, default: 1 }),
    F.select('status', 'Status', enumOptions(['active', 'completed', 'failed', 'dropped']), { required: true, default: 'active' }),
    F.textarea('notes', 'Notes'),
  ],
  columns: [
    { key: 'admission_no', label: 'Admission' },
    { key: 'student_name', label: 'Student', render: (r) => two(r.student_name, r.student_phone) },
    { key: 'batch_code', label: 'Batch', render: (r) => `${r.batch_code} · ${r.course_name}` },
    { key: 'net', label: 'Fee', render: (r) => inr(netFee(r)) },
    { key: 'paid', label: 'Paid', render: (r) => inr(r.fee_paid) },
    { key: 'balance', label: 'Balance', render: (r) => <b class={feeBalance(r) > 0 ? 'text-rose-600' : 'text-emerald-700'}>{inr(feeBalance(r))}</b> },
    { key: 'payment_plan', label: 'Plan', render: (r) => label(r.payment_plan) },
    { key: 'status', label: 'Status', render: (r) => <Badge v={r.status} /> },
  ],
  filters: { status: ['Status', enumOptions(['active', 'completed', 'failed', 'dropped'])], batch_id: ['Batch', Opt.batches], payment_plan: ['Plan', enumOptions(['full', 'installments', 'salary_deduction'])] },
  beforeSave: async (app, d, rec) => {
    if (!rec) {
      const b = await app.db.first('SELECT b.*, c.fee FROM batches b JOIN courses c ON c.id = b.course_id WHERE b.id = ?', d.batch_id);
      const s = await app.db.find('students', d.student_id);
      if (!b || !s || b.entity_id !== d.entity_id || s.entity_id !== d.entity_id) throw new UserError('Student and batch must belong to the selected academy.');
      if (Number(await app.db.value('SELECT COUNT(*) FROM admissions WHERE batch_id = ?', b.id)) >= b.capacity) throw new UserError('This batch is full.');
      if (await app.db.value('SELECT id FROM admissions WHERE student_id = ? AND batch_id = ?', s.id, b.id)) throw new UserError('Student is already admitted to this batch.');
      if (d.fee_total === null || d.fee_total === undefined) d.fee_total = b.fee;
    }
    d.fee_total ??= rec?.fee_total ?? 0;
    d.discount = d.discount ?? 0;
    if (Number(d.discount) > Number(d.fee_total)) throw new UserError('Discount cannot exceed the fee.');
  },
  afterSave: async (app, id, d, creating, form) => {
    if (!creating) return;
    const n = d.payment_plan === 'full' ? 1 : Math.max(1, Number(form.get('installment_count') || 1));
    const net = Number(d.fee_total) - Number(d.discount);
    const each = Math.floor(net / n);
    for (let i = 1; i <= n; i++) {
      await app.db.insert('fee_installments', { admission_id: id, seq: i, due_on: addMonths(d.admitted_on, i - 1), amount: i === n ? net - each * (n - 1) : each, source: d.payment_plan === 'salary_deduction' ? 'salary_deduction' : 'direct' });
    }
    await app.db.run(`UPDATE students SET status = 'admitted' WHERE id = ? AND status = 'registered'`, d.student_id);
  },
  display: (r) => `${r.admission_no}${r.student_name ? ' · ' + r.student_name : ''}`,
  actions: async (app, r) => {
    const has = await app.db.value(`SELECT id FROM certificates WHERE admission_id = ? AND status != 'revoked'`, r.id);
    return has ? [] : [{ label: 'Prepare certificate', href: `/m/certificates/new?admission_id=${r.id}&title=${encodeURIComponent(r.course_name ?? '')}`, style: 'p' }];
  },
  panels: async (app, r) => {
    const ins = await app.db.all('SELECT * FROM fee_installments WHERE admission_id = ? ORDER BY seq', r.id);
    const asmt = await app.db.all('SELECT * FROM assessments WHERE admission_id = ? ORDER BY assessed_on', r.id);
    const course = await app.db.first('SELECT c.* FROM batches b JOIN courses c ON c.id = b.course_id WHERE b.id = ?', r.batch_id);
    const att = await attendancePercent(app, r.id);
    const sc = await scorePercent(app, r.id);
    const acc = await Opt.accounts(app);
    return (
      <>
        <div class="grid gap-3 sm:grid-cols-4">
          <div class="card p-4"><div class="text-xs text-slate-500">Net fee</div><div class="text-xl font-semibold">{inr(netFee(r))}</div></div>
          <div class="card p-4"><div class="text-xs text-slate-500">Paid (approved)</div><div class="text-xl font-semibold text-emerald-700">{inr(r.fee_paid)}</div></div>
          <div class="card p-4"><div class="text-xs text-slate-500">Attendance</div><div class={`text-xl font-semibold ${att !== null && att < course.min_attendance ? 'text-rose-600' : ''}`}>{att ?? '—'}%</div><div class="text-xs text-slate-500">min {course.min_attendance}%</div></div>
          <div class="card p-4"><div class="text-xs text-slate-500">Score</div><div class={`text-xl font-semibold ${sc !== null && sc < course.pass_mark ? 'text-rose-600' : ''}`}>{sc ?? '—'}%</div><div class="text-xs text-slate-500">pass {course.pass_mark}%</div></div>
        </div>
        <div class="mt-4 grid gap-4 xl:grid-cols-2">
          <Card title="Fee instalments" cls="overflow-x-auto">
            <table class="tbl w-full"><thead><tr><th>#</th><th>Due</th><th>Amount</th><th>Paid</th><th>Status</th><th></th></tr></thead>
              {ins.map((i) => (
                <tbody x-data="{o:false}">
                  <tr><td>{i.seq}</td><td class={i.due_on < today() && i.status !== 'paid' ? 'text-rose-600' : ''}>{dmy(i.due_on)}</td><td>{inr(i.amount)}</td><td>{inr(i.paid)}</td>
                    <td><Badge v={i.status} /> {i.source === 'salary_deduction' ? <span class="text-xs text-slate-500">salary deduction</span> : null}</td>
                    <td>{i.status !== 'paid' ? <button {...{ '@click': 'o=!o' }} class="text-sm text-teal-700 underline">Receive</button> : null}</td></tr>
                  {i.status !== 'paid' ? (
                    <tr x-show="o" x-cloak><td colspan={6}>
                      <form method="post" action={`/fees/${i.id}/pay`} class="grid grid-cols-2 gap-2 sm:grid-cols-5">
                        <input type="number" step="0.01" name="amount" value={i.amount - i.paid} class="inp" required />
                        <input type="date" name="date" value={today()} class="inp" required />
                        <select name="account_id" class="inp">{Object.entries(acc).map(([k, v]) => <option value={k}>{v}</option>)}</select>
                        <input name="reference" class="inp" placeholder="UTR / receipt" />
                        <button class="btn btn-p">Save receipt</button>
                      </form></td></tr>
                  ) : null}
                </tbody>
              ))}
            </table>
            <p class="p-3 text-xs text-slate-500">Receipts are drafts until finance approves them; the paid amount updates on approval.</p>
          </Card>
          <div class="card p-4">
            <h2 class="mb-3 font-semibold">Assessments</h2>
            <form method="post" action={`/academy/admission/${r.id}/assessment`} class="grid grid-cols-2 gap-2 border-b pb-4 sm:grid-cols-3">
              <select name="kind" class="inp">{['theory', 'practical', 'field', 'viva', 'final'].map((k) => <option value={k}>{label(k)}</option>)}</select>
              <input name="title" class="inp sm:col-span-2" placeholder="e.g. Vital signs practical" required />
              <input type="number" step="0.5" name="marks" class="inp" placeholder="Marks" />
              <input type="number" step="0.5" name="max_marks" value="100" class="inp" required />
              <input type="date" name="assessed_on" value={today()} class="inp" required />
              <input name="remarks" class="inp col-span-2" placeholder="Remarks / mentoring notes" />
              <button class="btn btn-p">Add</button>
            </form>
            <table class="tbl mt-2 w-full"><tbody>
              {asmt.length ? asmt.map((a) => <tr><td>{dmy(a.assessed_on)}</td><td>{label(a.kind)}</td><td>{a.title}</td><td><b>{a.marks ?? '—'}</b>/{Number(a.max_marks)}</td><td class="text-xs text-slate-500">{a.remarks}</td></tr>) : <Empty text="No assessments yet." />}
            </tbody></table>
          </div>
        </div>
      </>
    );
  },
});

export const faculty = resource({
  ...ACADEMY, slug: 'faculty', table: 'faculties', title: 'Faculty', singular: 'Faculty member', search: ['t.name', 't.phone', 't.faculty_code', 't.email', 't.specialisation'],
  codeField: 'faculty_code', codeType: 'FC',
  select: `, (SELECT COUNT(*) FROM faculty_sessions s WHERE s.faculty_id = t.id AND s.date >= '${monthStart()}') AS month_sessions`,
  fields: () => [
    F.text('name', 'Name', { required: true }),
    F.tel('phone', 'Phone', { required: true }),
    F.email('email', 'Email'),
    F.text('qualification', 'Qualification'),
    F.text('specialisation', 'Teaches'),
    F.select('pay_type', 'Pay basis', { monthly: 'Fixed monthly', per_session: 'Per session', per_hour: 'Per hour' }, { required: true, default: 'per_session' }),
    F.number('rate', 'Rate (₹ per month / session / hour)', { required: true }),
    F.text('bank_details', 'Bank / UPI'),
    F.date('joined_on', 'Joined on'),
    F.select('status', 'Status', enumOptions(['active', 'inactive']), { required: true, default: 'active' }),
  ],
  columns: [
    { key: 'faculty_code', label: 'Code' },
    { key: 'name', label: 'Name', render: (r) => two(r.name, r.phone) },
    { key: 'specialisation', label: 'Teaches' },
    { key: 'pay', label: 'Pay', render: (r) => `${inr(r.rate)} / ${({ monthly: 'month', per_session: 'session', per_hour: 'hour' } as any)[r.pay_type]}` },
    { key: 'month_sessions', label: 'Sessions this month' },
    { key: 'status', label: 'Status', render: (r) => <Badge v={r.status} /> },
  ],
  actions: (_a, r) => (r.user_id ? [] : [{ label: 'Create faculty login', href: `/people/faculty/${r.id}/login`, post: true, confirm: 'Create a login using the phone number?' }]),
  panels: async (app, r) => {
    const sessions = await app.db.all('SELECT s.*, b.batch_code FROM faculty_sessions s JOIN batches b ON b.id = s.batch_id WHERE s.faculty_id = ? ORDER BY s.date DESC LIMIT 40', r.id);
    const sal = await app.db.all(`SELECT * FROM salaries WHERE payee_type = 'faculty' AND payee_id = ? ORDER BY period_end DESC LIMIT 12`, r.id);
    return (
      <div class="grid gap-4 xl:grid-cols-2">
        <Card title="Teaching log" cls="overflow-x-auto">
          <table class="tbl w-full"><thead><tr><th>Date</th><th>Batch</th><th>Type</th><th>Hours</th><th>Paid in</th></tr></thead><tbody>
            {sessions.length ? sessions.map((s) => <tr><td>{dmy(s.date)}</td><td>{s.batch_code}</td><td>{label(s.session_type)}</td><td>{s.hours}</td><td>{s.salary_id ? `Salary #${s.salary_id}` : 'unpaid'}</td></tr>) : <Empty cols={5} text="No sessions yet." />}
          </tbody></table>
        </Card>
        <Card title="Payroll" right={<a href="/payroll" class="text-sm text-teal-700">Run payroll →</a>} cls="overflow-x-auto">
          <table class="tbl w-full"><thead><tr><th>Month</th><th>Units</th><th>Net</th><th>Status</th></tr></thead><tbody>
            {sal.length ? sal.map((s) => <tr><td><a class="text-teal-700" href={`/m/salaries/${s.id}`}>{s.period_start.slice(0, 7)}</a></td><td>{Number(s.units)} {s.unit_label}</td><td>{inr(s.net)}</td><td><Badge v={s.status} /></td></tr>) : <Empty cols={4} text="No salaries yet." />}
          </tbody></table>
        </Card>
      </div>
    );
  },
});
void monthEnd;

export const certificates = resource({
  ...ACADEMY, slug: 'certificates', table: 'certificates', title: 'Certificates', singular: 'Certificate', hasBranch: false,
  search: ['t.certificate_no', 't.verify_code', 't.title', 's.name'],
  select: ', s.name AS student_name', joins: 'JOIN students s ON s.id = t.student_id',
  fields: () => [
    F.select('admission_id', 'Admission', Opt.admissions, { required: true, createOnly: true }),
    F.text('title', 'Certificate title', { required: true, placeholder: 'Certificate in Geriatric Care Assistance' }),
    F.text('grade', 'Grade / result', { maxLength: 10 }),
    F.date('issued_on', 'Issue date', { default: today() }),
    F.file('file_key', 'Signed certificate (PDF / image)'),
  ],
  columns: [
    { key: 'certificate_no', label: 'Certificate no.' },
    { key: 'student_name', label: 'Student' },
    { key: 'title', label: 'Title' },
    { key: 'issued_on', label: 'Issued', render: (r) => dmy(r.issued_on) },
    { key: 'file', label: 'File', render: (r) => (r.file_key ? '✔' : <span class="text-xs text-amber-600">not uploaded</span>) },
    { key: 'verify_count', label: 'Verifications' },
    { key: 'status', label: 'Status', render: (r) => <Badge v={r.status} /> },
  ],
  filters: { status: ['Status', enumOptions(['draft', 'issued', 'revoked'])] },
  beforeSave: async (app, d, rec) => {
    if (rec) {
      if (rec.status === 'revoked') throw new UserError('Revoked certificates cannot be edited.');
      return;
    }
    const s = app.access.scope('a', { hasBranch: false });
    const adm = await app.db.first(`SELECT a.* FROM admissions a WHERE a.id = ? AND ${s.sql}`, d.admission_id, ...s.params);
    if (!adm) throw new UserError('Admission not found.');
    if (await app.db.value(`SELECT id FROM certificates WHERE admission_id = ? AND status != 'revoked'`, adm.id)) throw new UserError('A certificate already exists for this admission.');
    let code = randomCode(10);
    while (await app.db.value('SELECT id FROM certificates WHERE verify_code = ?', code)) code = randomCode(10);
    Object.assign(d, { entity_id: adm.entity_id, student_id: adm.student_id, certificate_no: await app.nextCode(adm.entity_id, 'CERT', true), verify_code: code, status: 'draft' });
  },
  display: (r) => r.certificate_no,
  actions: (app, r) => {
    const a: any[] = [{ label: 'Verify on website', href: app.verifyUrl(r.verify_code), blank: true }, { label: 'Print', href: `/certificates/${r.id}/print`, blank: true }];
    if (r.status === 'draft') a.push({ label: 'Issue certificate', href: `/certificates/${r.id}/issue`, post: true, style: 'p', confirm: 'Issue now? The student will see it in their portal and it becomes publicly verifiable.' });
    if (r.status === 'issued') a.push({ label: 'Revoke', href: `/certificates/${r.id}/revoke`, post: true, style: 'd', confirm: 'Revoke this certificate? Verification will show it as revoked.' });
    return a;
  },
  panels: async (app, r) => {
    const adm = await app.db.find('admissions', r.admission_id);
    const c = await app.db.first('SELECT c.* FROM batches b JOIN courses c ON c.id = b.course_id WHERE b.id = ?', adm.batch_id);
    const att = await attendancePercent(app, adm.id);
    const sc = await scorePercent(app, adm.id);
    const url = app.verifyUrl(r.verify_code);
    const ok = (b: boolean) => (b ? '✔' : <span class="text-rose-600">✘</span>);
    return (
      <div class="grid gap-4 lg:grid-cols-[1fr_260px]">
        <div class="card p-4 text-sm">
          <h2 class="mb-2 font-semibold">Eligibility check</h2>
          <ul class="space-y-1">
            <li>Attendance: <b>{att ?? 'not recorded'}{att !== null ? '%' : ''}</b> (minimum {c.min_attendance}%) {ok(att === null || att >= c.min_attendance)}</li>
            <li>Assessment score: <b>{sc ?? 'not recorded'}{sc !== null ? '%' : ''}</b> (pass {c.pass_mark}%) {ok(sc === null || sc >= c.pass_mark)}</li>
            <li>Fee balance: <b>{inr(feeBalance(adm))}</b> {ok(feeBalance(adm) <= 0.009 || adm.payment_plan === 'salary_deduction')}</li>
            <li>Signed file uploaded: {r.file_key ? '✔' : <span class="text-amber-600">not yet — edit to upload the signed scan</span>}</li>
          </ul>
          <div class="mt-4 rounded-lg bg-slate-50 p-3">
            <div class="text-xs text-slate-500">Public verification link (print as QR on the certificate)</div>
            <div class="break-all font-mono text-xs">{url}</div>
            <div class="mt-1 text-xs text-slate-500">Verification code: <b class="font-mono">{r.verify_code}</b></div>
          </div>
        </div>
        <div class="card grid place-items-center p-4"><div id="qr"></div><div class="mt-2 text-xs text-slate-500">Scan to verify</div></div>
        <script src="/vendor/qrcode.min.js"></script>
        {raw(`<script>new QRCode(document.getElementById('qr'), {text: ${JSON.stringify(url)}, width: 180, height: 180});</script>`)}
      </div>
    );
  },
});

export const placements = resource({
  ...ACADEMY, slug: 'placements', table: 'placements', title: 'Placements', singular: 'Placement', hasBranch: false, orderBy: 't.placed_on DESC',
  search: ['s.name', 's.phone', 's.student_code', 't.employer', 't.position', 'e.name'],
  select: ', s.name AS student_name, e.name AS placed_name', joins: 'JOIN students s ON s.id = t.student_id LEFT JOIN entities e ON e.id = t.placed_entity_id',
  fields: () => [
    F.select('student_id', 'Student', Opt.students, { required: true, createOnly: true }),
    F.select('admission_id', 'From admission', Opt.admissions),
    F.select('placed_entity_id', 'Placed in our entity', async (app) => Object.fromEntries(app.access.allEntities.filter((e) => e.kind !== 'academy').map((e) => [String(e.id), e.name])), { help: 'Choose Tata Home Nursing or DearCare Services for an internal placement.' }),
    F.text('employer', 'External employer / hospital'),
    F.text('position', 'Position'),
    F.date('placed_on', 'Placed on', { required: true, default: today() }),
    F.number('salary', 'Salary (₹ / month)'),
    F.number('fee_deduction_per_month', 'Fee recovery per month (₹)', { default: 0 }),
    F.number('deduction_months', 'Recovery months', { integer: true, max: 24, default: 0 }),
    F.select('status', 'Status', enumOptions(['active', 'left', 'completed']), { required: true, default: 'active' }),
    F.bool('create_staff', 'Create a staff record in the placed entity', { virtual: true, createOnly: true, default: 1 }),
    F.textarea('notes', 'Notes'),
  ],
  columns: [
    { key: 'placed_on', label: 'Date', render: (r) => dmy(r.placed_on) },
    { key: 'student_name', label: 'Student' },
    { key: 'where', label: 'Placed at', render: (r) => r.placed_name ?? r.employer ?? '—' },
    { key: 'position', label: 'Position' },
    { key: 'salary', label: 'Salary', render: (r) => (r.salary ? inr(r.salary) : '—') },
    { key: 'recovery', label: 'Fee recovery', render: (r) => (r.fee_deduction_per_month > 0 ? `${inr(r.fee_deduction_per_month)} × ${r.deduction_months}` : '—') },
    { key: 'status', label: 'Status', render: (r) => <Badge v={r.status} /> },
  ],
  afterSave: async (app, id, d, creating, form) => {
    const st = await app.db.find('students', d.student_id);
    await app.db.run(`UPDATE students SET status = 'placed' WHERE id = ?`, st.id);
    if (creating && d.placed_entity_id && form.get('create_staff')) {
      await placeAsStaff(app, st, Number(d.placed_entity_id), { position: d.position, salary: d.salary, placedOn: d.placed_on, placementId: id });
      return;
    }
  },
  display: (r) => `Placement${r.student_name ? ' · ' + r.student_name : ''}`,
});
