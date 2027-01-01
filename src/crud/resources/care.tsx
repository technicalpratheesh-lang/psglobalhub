// Care operations: enquiries, clients, staff, duties, invoices, reviews.
import { attendanceCard } from '../../views/attcard';
import { EnteredBy, lastEdit, DutyReceipts } from '../../views/enteredby';
import { dutySubjects } from '../../services/timeline';
import { StaffBusinessesCard } from '../../routes/multibiz';
import * as Commission from '../../services/commission';
import * as Svc from '../../services/svccycle';
import { autoPresent, clearAutoAfter } from '../../services/autopresent';
import { LeaveRange } from '../../views/leaverange';
import { Completeness } from '../../views/completeness';
import { PayParts } from '../../views/payparts';
import { F } from '../fields';
import { Opt } from '../options';
import { resource } from '../types';
import { UserError } from '../../lib/app';
import { ALL_CATEGORIES, ENQUIRY_SOURCES, SERVICE_TYPES } from '../../lib/config';
import { NeedsForm, NeedsSummary } from '../../views/careneeds';
import { parseNeeds, readNeeds } from '../../lib/careneeds';
import { addDays, diffDays, dmy, enumOptions, inr, label, minDate, maxDate, monthsDays, timeIst, today, truncate } from '../../lib/util';
import { Badge, Card, Empty } from '../../views/ui';
import { cycleFor, daysWorked, advanceBalance, dutyEstimate, billAnchor, separateBilling } from '../../services/payroll';
import { liveStatus } from '../../services/field';
import { ago } from '../../lib/util';
import { StaffDocs } from '../../views/staffdocs';
import { ID_PROOF_TYPES } from '../../lib/config';
import { idLast4 } from '../../services/importer';
import { t, t as tt } from '../../i18n';
import { syncPatientFromClient } from '../../services/staffapp';
import { dutyConflicts } from '../../services/dutyrules';

// current cycle of a duty in SQL (list page): today in India, or the end date when the duty has ended
const UPTO = `MIN(date('now', '+330 minutes'), COALESCE(t.end_date, date('now', '+330 minutes')))`;
// open client cycle (service-day billing): from the day after the last invoice
const OPEN = `COALESCE(date((SELECT MAX(i.period_end) FROM invoices i WHERE i.assignment_id = t.id AND i.status != 'cancelled'), '+1 day'), COALESCE(t.bill_start_date, t.start_date))`;
const CYC_START = `date(t.start_date, '+' || (MAX(0, CAST((julianday(${UPTO}) - julianday(t.start_date)) / t.cycle_days AS INTEGER)) * t.cycle_days) || ' days')`;
import { CarePanel } from '../../views/carepanel';
import { ShareBox } from '../../views/sharebox';
import { invoiceLink, waNumber } from '../../services/bills';

const two = (a: any, b: any) => <>{a ?? '—'}<div class="text-xs text-slate-500">{b ?? ''}</div></>;

/* ============================ ENQUIRIES ============================ */
export const enquiries = resource({
  slug: 'enquiries', table: 'enquiries', title: 'Enquiries', singular: 'Enquiry', module: 'care',
  search: ['t.name', 't.phone', 't.enquiry_code', 't.location', 't.email', 't.interest', 't.legacy_ref'], codeField: 'enquiry_code', codeType: 'EQ', hasCreatedBy: true,
  select: ', b.name AS branch_name', joins: 'LEFT JOIN branches b ON b.id = t.branch_id',
  fields: () => [
    F.text('name', 'Name', { required: true }),
    F.tel('phone', 'Phone', { required: true }),
    F.text('location', 'Location / area'),
    F.select('interest', 'Interested in', enumOptions(['care_service', 'staff_job', 'academy_course', 'other']), { required: true, default: 'care_service' }),
    F.select('service_type', 'Service', SERVICE_TYPES),
    F.select('source', 'Source', ENQUIRY_SOURCES),
    F.text('campaign', 'Campaign / ad'),
    F.select('status', 'Status', enumOptions(['new', 'contacted', 'follow_up', 'converted', 'lost']), { required: true, default: 'new' }),
    F.date('follow_up_on', 'Next follow-up'),
    F.select('assigned_to', 'Assigned to', (app) => Opt.users(app, ['reception', 'care_coordinator', 'branch_manager', 'entity_admin', 'owner'])),
    F.bool('is_test', 'Test entry — exclude from reports'),
    F.textarea('notes', 'Notes'),
  ],
  columns: [
    { key: 'enquiry_code', label: 'Code' },
    { key: 'created_at', label: 'Received', render: (r) => dmy(r.created_at, true) },
    { key: 'name', label: 'Name', render: (r) => two(r.name, r.phone) },
    { key: 'interest', label: 'Interest', render: (r) => two(label(r.interest), SERVICE_TYPES[r.service_type] ?? '') },
    { key: 'source', label: 'Source', render: (r) => ENQUIRY_SOURCES[r.source] ?? label(r.source) },
    { key: 'status', label: 'Status', render: (r) => <><Badge v={r.status} />{r.is_test ? <> <Badge v="test" tone="slate" /></> : null}</> },
    { key: 'follow_up_on', label: 'Follow-up', render: (r) => r.follow_up_on ? <span class={r.follow_up_on < today() && !['converted', 'lost'].includes(r.status) ? 'font-medium text-rose-600' : ''}>{dmy(r.follow_up_on)}</span> : '—' },
    { key: 'branch_name', label: 'Branch' },
  ],
  filters: {
    status: ['Status', enumOptions(['new', 'contacted', 'follow_up', 'converted', 'lost'])],
    interest: ['Interest', enumOptions(['care_service', 'staff_job', 'academy_course', 'other'])],
    source: ['Source', ENQUIRY_SOURCES],
  },
  where: (_app, q) => {
    const parts: string[] = [];
    const params: any[] = [];
    if (q.get('due') === '1') { parts.push(`t.follow_up_on <= ? AND t.status NOT IN ('converted','lost')`); params.push(today()); }
    if (q.get('tests') !== '1') parts.push('t.is_test = 0');
    return parts.length ? { sql: parts.join(' AND '), params } : null;
  },
  display: (r) => `${r.enquiry_code} · ${r.name}`,
  actions: (app, r) => {
    const a: any[] = [{ label: 'Call', href: `tel:${r.phone}` }, { label: 'WhatsApp', href: `https://wa.me/91${String(r.phone).replace(/\D/g, '').slice(-10)}`, blank: true }];
    if (r.interest === 'care_service' && r.status !== 'converted' && app.can('care')) a.push({ label: 'Find a nurse', href: `/match?enquiry_id=${r.id}` });
    if (r.status !== 'converted') {
      if (r.interest === 'academy_course' && app.can('academy')) a.push({ label: 'Convert to student', href: `/enquiries/${r.id}/convert/student`, post: true, style: 'p' });
      else if (r.interest === 'staff_job') a.push({ label: 'Register as staff', href: `/enquiries/${r.id}/convert/staff`, post: true, style: 'p' });
      else a.push({ label: 'Convert to client', href: `/enquiries/${r.id}/convert/client`, post: true, style: 'p' });
    }
    return a;
  },
  panels: async (app, r) => {
    const calls = await app.db.all('SELECT c.*, u.name AS user_name FROM call_logs c LEFT JOIN users u ON u.id = c.user_id WHERE c.phone = ? ORDER BY c.called_at DESC LIMIT 20', r.phone);
    return (
      <Card title="Calls with this number" right={app.can('reception') ? <a class="text-sm text-teal-700" href={`/m/calls/new?phone=${encodeURIComponent(r.phone)}&caller_name=${encodeURIComponent(r.name)}&enquiry_id=${r.id}&direction=outgoing&purpose=follow_up`}>+ Log a call</a> : null}>
        <table class="tbl w-full"><tbody>
          {calls.length ? calls.map((c) => <tr><td>{dmy(c.called_at, true)}</td><td>{label(c.direction)}</td><td>{c.user_name}</td><td>{c.notes}</td></tr>) : <Empty text="No calls logged yet." />}
        </tbody></table>
      </Card>
    );
  },
});

/* ============================ CLIENTS ============================ */
export const clients = resource({
  slug: 'clients', table: 'clients', title: 'Clients', singular: 'Client', module: 'care',
  beforeSave: async (_app, d) => {
    // keep only the last 4 digits of the ID number (a full Aadhaar number is never stored)
    if ('id_proof_last4' in d) {
      const v = idLast4(d.id_proof_last4);
      if (d.id_proof_last4 && !v) throw new UserError('ID number: enter the last 4 digits.');
      d.id_proof_last4 = v;
    }
  },
  afterSave: async (app, id) => { await syncPatientFromClient(app, id); },
  search: ['t.name', 't.phone', 't.alt_phone', 't.client_code', 't.legacy_id', 't.patient_name', 't.location', 't.address', 't.email', 't.id_proof_last4'], codeField: 'client_code', codeType: 'CL',
  select: ', b.name AS branch_name', joins: 'LEFT JOIN branches b ON b.id = t.branch_id',
  fields: () => [
    F.text('name', 'Client / payer name', { required: true }),
    F.tel('phone', 'Phone', { required: true }),
    F.tel('alt_phone', 'Alternate phone'),
    F.email('email', 'Email'),
    F.select('kind', 'Client type', { family: 'Family / individual', institution: 'Hospital / institution (DearCare Services)' }, { required: true, default: 'family' }),
    F.select('status', 'Status', enumOptions(['active', 'prospect', 'paused', 'closed']), { required: true, default: 'active' }),
    F.section('Patient'),
    F.text('patient_name', 'Patient name'),
    F.number('patient_age', 'Age', { integer: true, max: 120 }),
    F.select('patient_gender', 'Gender', enumOptions(['female', 'male', 'other'])),
    F.select('service_type', 'Service needed', SERVICE_TYPES),
    F.textarea('condition', 'Condition / care needs'),
    F.select('pref_gender', 'Preferred nurse gender', { female: 'Female nurse', male: 'Male nurse' }, { help: 'Used by "Find a nurse".' }),
    F.text('pref_language', 'Preferred language', { placeholder: 'e.g. Malayalam, Tamil, Hindi', maxLength: 60 }),
    F.section('Proof of identity'),
    F.select('id_proof_type', 'ID proof type', ID_PROOF_TYPES, { default: 'aadhaar' }),
    F.text('id_proof_last4', 'ID number — last 4 digits only', { maxLength: 24, placeholder: 'e.g. 4821', help: 'Only the last 4 digits are kept. Never type the full Aadhaar number.' }),
    F.file('id_proof_key', 'ID proof scan (front & back, PDF/photo)'),
    F.section('Location'),
    F.textarea('address', 'Address'),
    F.text('location', 'Area / landmark'),
    F.coords('lat', 'lng', 'Home location (latitude, longitude)', { help: 'Used for the check-in geofence. Type "11.2588, 75.7804", paste a Google Maps link, or tap My location at the house.' }),
    F.text('source', 'Source'),
    F.text('legacy_id', 'Old register number', { maxLength: 40 }),
    F.textarea('notes', 'Notes'),
  ],
  columns: [
    { key: 'client_code', label: 'Code', render: (r) => two(r.client_code, r.legacy_id ? `Old #${r.legacy_id}` : '') },
    { key: 'name', label: 'Client', render: (r) => two(r.name, r.phone) },
    { key: 'patient_name', label: 'Patient' },
    { key: 'service_type', label: 'Service', render: (r) => SERVICE_TYPES[r.service_type] ?? label(r.service_type) },
    { key: 'location', label: 'Area' },
    { key: 'status', label: 'Status', render: (r) => <Badge v={r.status} /> },
    { key: 'branch_name', label: 'Branch' },
  ],
  filters: { status: ['Status', enumOptions(['active', 'prospect', 'paused', 'closed'])], service_type: ['Service', SERVICE_TYPES], kind: ['Type', enumOptions(['family', 'institution'])] },
  display: (r) => `${r.name} · ${r.client_code}`,
  actions: (app, r) => {
    const a: any[] = [{ label: 'Find a nurse', href: `/match?client_id=${r.id}`, style: 'p' }, { label: 'New duty', href: `/m/duties/new?client_id=${r.id}` }, { label: 'Post open duty', href: `/open-duties/new?client_id=${r.id}` }, { label: 'Service invoice', href: `/invoices/service/new?client_id=${r.id}` }, { label: 'Patient care card', href: `/care/start?client_id=${r.id}` }, { label: 'Add review', href: `/m/reviews/new?client_id=${r.id}` }];
    a.push({ label: 'Link to fill details', href: `/details-link/clients/${r.id}` });
    if (!r.home_checked_at && app.can('care') && (app.access.isOwner || ['entity_admin', 'branch_manager'].includes(app.user!.role))) a.push({ label: 'Send for a home check', href: `/home-checks?tab=new&client_id=${r.id}` });
    if (!r.user_id && app.can('care')) a.push({ label: 'Create customer app login', href: `/people/client/${r.id}/login`, post: true, confirm: 'Create an app login for this family with their mobile number? They will see only their own care, reports and payments.' });
    if (r.lat && r.lng) a.push({ label: 'Map', href: `https://www.google.com/maps?q=${r.lat},${r.lng}`, blank: true });
    return a;
  },
  panels: async (app, r) => {
    const [duties, invoices, reviews, out] = await Promise.all([
      app.db.all('SELECT a.*, s.name AS staff_name FROM assignments a JOIN staff_members s ON s.id = a.staff_member_id WHERE a.client_id = ? ORDER BY a.start_date DESC', r.id),
      app.db.all('SELECT * FROM invoices WHERE client_id = ? ORDER BY id DESC LIMIT 20', r.id),
      app.db.all('SELECT v.*, s.name AS staff_name FROM client_reviews v LEFT JOIN staff_members s ON s.id = v.staff_member_id WHERE v.client_id = ? ORDER BY v.reviewed_on DESC LIMIT 20', r.id),
      app.db.value(`SELECT COALESCE(SUM(amount - paid_amount),0) FROM invoices WHERE client_id = ? AND status IN ('issued','partly_paid')`, r.id),
    ]);
    const outstanding = Number(out);
    return (
      <>
      <Completeness type="clients" row={r} />
      <div class="grid gap-4 xl:grid-cols-2">
        <Card title="Duties" right={<a href={`/m/duties/new?client_id=${r.id}`} class="text-sm text-teal-700">+ New duty</a>} cls="overflow-x-auto">
          <table class="tbl w-full"><thead><tr><th>Duty</th><th>Staff</th><th>Period</th>{app.access.sees('money_rates') ? <th>Rate/day</th> : null}<th>Status</th></tr></thead><tbody>
            {duties.length ? duties.map((d) => <tr><td><a class="text-teal-700" href={`/m/duties/${d.id}`}>{d.duty_code}</a></td><td>{d.staff_name}</td><td>{dmy(d.start_date)} → {d.end_date ? dmy(d.end_date) : 'now'}</td>{app.access.sees('money_rates') ? <td>{inr(d.client_rate)}</td> : null}<td><Badge v={d.status} /></td></tr>) : <Empty cols={5} text="No duties yet." />}
          </tbody></table>
        </Card>
        {app.access.sees('invoices') ? <Card title="Invoices" right={<span class="text-sm">Outstanding <b class="text-rose-600">{inr(outstanding)}</b> · <a class="text-teal-700" href={`/clients/${r.id}/statement`}>Account statement →</a></span>} cls="overflow-x-auto">
          <table class="tbl w-full"><thead><tr><th>Invoice</th><th>Period</th><th>Amount</th><th>Balance</th><th>Status</th></tr></thead><tbody>
            {invoices.length ? invoices.map((i) => <tr><td><a class="text-teal-700" href={`/m/invoices/${i.id}`}>{i.invoice_no}</a></td><td>{i.period_start ? `${dmy(i.period_start)} – ${dmy(i.period_end)}` : '—'}</td><td>{inr(i.amount)}</td><td>{inr(i.amount - i.paid_amount)}</td><td><Badge v={i.status} /></td></tr>) : <Empty cols={5} text="No invoices." />}
          </tbody></table>
        </Card> : null}
        <Card title="Care requirements" icon="clipboard-list" cls="xl:col-span-2" right={<span class="text-xs text-slate-500">{tt('Families can also answer on their self-fill link')}</span>}>
          <div class="p-4"><NeedsSummary service={r.service_type} answers={parseNeeds(r.care_json)} />
            <details class="mt-3"><summary class="cursor-pointer text-sm text-teal-700">{tt('Ask / edit the questions')}</summary>
              <form method="post" action={`/clients/${r.id}/care-needs`} class="mt-3"><NeedsForm service={r.service_type} answers={parseNeeds(r.care_json)} /><button class="btn btn-p mt-3">{tt('Save care requirements')}</button></form>
            </details></div>
        </Card>
        <div class="xl:col-span-2">{await CarePanel({ app, client: r })}</div>
        <Card title="Reviews & complaints" cls="overflow-x-auto xl:col-span-2">
          <table class="tbl w-full"><thead><tr><th>Date</th><th>Type</th><th>Staff</th><th>Score</th><th>Comments</th></tr></thead><tbody>
            {reviews.length ? reviews.map((v) => <tr><td>{dmy(v.reviewed_on)}</td><td>{label(v.review_type)}</td><td>{v.staff_name}</td><td>{v.client_score == null ? '—' : Number(v.client_score) + Number(v.office_score ?? 0)}</td><td>{truncate(v.comments, 140)}</td></tr>) : <Empty cols={5} text="No reviews yet." />}
          </tbody></table>
        </Card>
      </div>
      </>
    );
  },
});

/* ============================ STAFF ============================ */
export const staff = resource({
  slug: 'staff', table: 'staff_members', title: 'Staff / nurses', singular: 'Staff member', module: 'care',
  beforeSave: async (_app, d) => {
    if ('staff_type' in d && !['nurse', 'internal'].includes(d.staff_type)) d.staff_type = 'nurse';
    // keep only the last 4 digits of the ID number (a full Aadhaar number is never stored)
    if ('id_proof_last4' in d) {
      const v = idLast4(d.id_proof_last4);
      if (d.id_proof_last4 && !v) throw new UserError('ID number: enter the last 4 digits.');
      d.id_proof_last4 = v;
    }
  },
  search: ['t.name', 't.phone', 't.alt_phone', 't.staff_code', 't.legacy_id', 't.home_area', 't.district', 't.designation', 't.skills', 't.languages', 't.id_proof_last4'], codeField: 'staff_code', codeType: 'ST',
  select: `, b.name AS branch_name, (SELECT c.name FROM assignments a JOIN clients c ON c.id = a.client_id WHERE a.staff_member_id = t.id AND a.status = 'active' ORDER BY a.start_date DESC LIMIT 1) AS duty_client`,
  joins: 'LEFT JOIN branches b ON b.id = t.branch_id',
  fields: () => [
    F.text('name', 'Full name', { required: true }),
    F.tel('phone', 'Phone', { required: true }),
    F.tel('alt_phone', 'Family / alternate phone'),
    F.select('gender', 'Gender', enumOptions(['female', 'male', 'other'])),
    F.date('dob', 'Date of birth'),
    F.text('designation', 'Designation', { default: 'Home Nurse', maxLength: 100 }),
    F.select('service_type', 'Main service', SERVICE_TYPES),
    F.select('grade', 'Grade', { A: 'A', B: 'B', 'C+': 'C+', C: 'C' }),
    F.select('employment', 'Employment', enumOptions(['permanent', 'temporary', 'trainee', 'part_time']), { required: true, default: 'temporary' }),
    F.select('status', 'Status', enumOptions(['available', 'on_duty', 'leave', 'inactive']), { required: true, default: 'available' }),
    F.select('staff_type', 'Staff type', { nurse: 'Nurse / caregiver (duties at client homes)', internal: 'Internal staff (logs a daily work entry)' }, { default: 'nurse', help: 'Internal staff mark their day in the staff app; a manager approves it before it counts as present.' }),
    { ...F.number('daily_rate', 'Default pay per day (₹)'), feature: 'money_rates' },
    { ...F.number('monthly_salary', 'Monthly salary (₹) — internal staff', { help: 'Paid for approved days: monthly salary ÷ days in the month × approved days.' }), feature: 'money_rates' },
    F.text('qualification', 'Qualification', { maxLength: 120, placeholder: 'e.g. GNM, ANM, GDA, BSc Nursing' }),
    F.number('experience_years', 'Experience (years)', { integer: true, max: 60 }),
    F.text('languages', 'Languages'),
    F.textarea('skills', 'Skills (e.g. catheter care, Ryles tube, bed-sore care)'),
    F.section('Address'),
    F.textarea('address', 'Address'),
    F.text('home_area', 'Home area'),
    F.coords('home_lat', 'home_lng', 'Home location (latitude, longitude)', { help: 'Optional. Used to find the nearest nurse for a client. Type "11.2588, 75.7804" or paste a Google Maps link.' }),
    F.text('district', 'District'),
    F.text('state', 'State', { default: 'Kerala' }),
    F.section('Documents & verification'),
    F.file('photo_key', 'Photo', { imageOnly: true }),
    F.section('Proof of identity'),
    F.select('id_proof_type', 'ID proof type', ID_PROOF_TYPES, { default: 'aadhaar' }),
    F.text('id_proof_last4', 'ID number — last 4 digits only', { maxLength: 24, placeholder: 'e.g. 4821', help: 'Only the last 4 digits are kept. Never type the full Aadhaar number.' }),
    F.file('aadhaar_key', 'ID proof scan (front & back, PDF/photo)'),
    F.select('verification', 'Verification', enumOptions(['pending', 'verified', 'rejected']), { required: true, default: 'pending' }),
    F.text('bank_details', 'Bank / UPI for salary'),
    F.date('joined_on', 'Joined on'),
    F.text('legacy_id', 'Old register number', { maxLength: 40 }),
    F.textarea('notes', 'Notes'),
  ],
  columns: [
    { key: 'staff_code', label: 'Code', render: (r) => two(r.staff_code, r.legacy_id ? `Old #${r.legacy_id}` : '') },
    { key: 'name', label: 'Name', render: (r) => two(r.name, r.phone) },
    { key: 'designation', label: 'Role', render: (r) => `${r.designation}${r.grade ? ' · ' + r.grade : ''}` },
    { key: 'employment', label: 'Type', render: (r) => label(r.employment) },
    { key: 'status', label: 'Status', render: (r) => <><Badge v={r.status} />{r.approval === 'pending' ? <> <Badge v="awaiting approval" tone="amber" /></> : r.approval === 'rejected' ? <> <Badge v="rejected" /></> : r.verification !== 'verified' ? <> <Badge v="unverified" tone="amber" /></> : null}{r.staff_type === 'internal' ? <> <Badge v="internal" tone="blue" /></> : null}</> },
    { key: 'duty_client', label: 'Current duty' },
    { key: 'district', label: 'District' },
    { key: 'branch_name', label: 'Branch' },
  ],
  filters: {
    status: ['Status', enumOptions(['available', 'on_duty', 'leave', 'inactive'])],
    employment: ['Type', enumOptions(['permanent', 'temporary', 'trainee', 'part_time'])],
    service_type: ['Service', SERVICE_TYPES],
    verification: ['Verification', enumOptions(['pending', 'verified', 'rejected'])],
    approval: ['Sign-up', { pending: 'Awaiting approval', approved: 'Approved', rejected: 'Rejected' }],
    staff_type: ['Staff type', { nurse: 'Nurse / caregiver', internal: 'Internal staff' }],
  },
  display: (r) => `${r.name} · ${r.staff_code}${r.legacy_id ? ` · Old #${r.legacy_id}` : ''}`,
  actions: (app, r) => {
    const a: any[] = r.status === 'inactive' || r.status === 'leave'
      ? [{ label: 'Make active', href: `/staff/${r.id}/active`, post: true, style: 'p', confirm: 'Make this staff member active so duties can be assigned?' }]
      : [{ label: 'Assign duty', href: `/m/duties/new?staff_member_id=${r.id}`, style: 'p' },
         { label: 'Make inactive', href: `/staff/${r.id}/inactive`, post: true, style: 'd', confirm: 'Make this staff member inactive? They cannot be given new duties until made active again.' }];
    if (!r.user_id && (app.can('users') || app.can('care'))) a.push({ label: 'Create field-app login', href: `/people/staff/${r.id}/login`, post: true, confirm: 'Create a login for this staff member using their phone number?' });
    a.push({ label: 'Biodata (share / PDF)', href: `/staff/${r.id}/biodata` });
    a.push({ label: 'Link to fill details', href: `/details-link/staff/${r.id}` });
    return a;
  },
  panels: async (app, r) => {
    const since = addDays(today(), -45);
    // independent lookups together: one wait instead of one per query
    const [duties, att, reviews, salaries, login, adv, paid, photo, docsCard, checkins, bizCard, asm, inc, repl] = await Promise.all([
      app.db.all('SELECT a.*, c.name AS client_name FROM assignments a JOIN clients c ON c.id = a.client_id WHERE a.staff_member_id = ? ORDER BY a.start_date DESC LIMIT 30', r.id),
      app.db.all('SELECT * FROM attendances WHERE staff_member_id = ? AND date >= ? ORDER BY date DESC', r.id, since),
      app.db.all('SELECT v.*, c.name AS client_name FROM client_reviews v JOIN clients c ON c.id = v.client_id WHERE v.staff_member_id = ? ORDER BY v.reviewed_on DESC LIMIT 10', r.id),
      app.db.all(`SELECT * FROM salaries WHERE payee_type = 'staff' AND payee_id = ? ORDER BY period_end DESC LIMIT 12`, r.id),
      r.user_id ? app.db.find('users', r.user_id) : Promise.resolve(null),
      advanceBalance(app, 'staff', r.id),
      app.can('finance') || app.can('payroll') ? app.db.all<any>(`SELECT t.id, t.voucher_no, t.date, t.category, t.amount, t.status FROM transactions t WHERE t.direction = 'out' AND t.status IN ('draft','approved')
        AND ((t.party_type = 'staff' AND t.party_id = ?) OR (t.link_type = 'salary' AND t.link_id IN (SELECT id FROM salaries WHERE payee_type = 'staff' AND payee_id = ?))) ORDER BY t.date DESC, t.id DESC LIMIT 100`, r.id, r.id) : Promise.resolve(null),
      app.fileUrl(r.photo_key),
      StaffDocs({ app, staff: r }),
      attendanceCard(app, { userId: r.user_id, staffId: r.id, office: r.staff_type === 'internal', entities: app.access.entityIds() }),
      StaffBusinessesCard({ app, staff: r }),
      app.db.all<any>('SELECT a.*, u.name AS by_name FROM staff_assessments a LEFT JOIN users u ON u.id = a.user_id WHERE a.staff_member_id = ? ORDER BY a.assessed_on DESC LIMIT 6', r.id),
      app.db.all<any>('SELECT * FROM incentives WHERE staff_member_id = ? ORDER BY id DESC LIMIT 6', r.id),
      app.db.all<any>(`SELECT n.duty_code AS new_code, n.id AS new_id, n.start_date, o.duty_code AS old_code, c.name AS client_name, sn.name AS new_staff, so.name AS old_staff, n.staff_member_id = ? AS came_in
        FROM assignments n JOIN assignments o ON o.id = n.replaces_id JOIN clients c ON c.id = n.client_id JOIN staff_members sn ON sn.id = n.staff_member_id JOIN staff_members so ON so.id = o.staff_member_id
        WHERE n.staff_member_id = ? OR o.staff_member_id = ? ORDER BY n.start_date DESC LIMIT 10`, r.id, r.id, r.id),
    ]);
    const worked = att.reduce((s, a) => s + (a.status === 'present' ? 1 : a.status === 'half_day' ? 0.5 : 0), 0);
    const scored = reviews.filter((v) => v.client_score != null);
    const avg = scored.length ? Math.round(scored.reduce((s, v) => s + Number(v.client_score) + Number(v.office_score ?? 0), 0) / scored.length * 10) / 10 : null;
    const advTotal = (paid ?? []).filter((x) => x.category === 'staff_advance').reduce((a, x) => a + Number(x.amount), 0);
    const tone: Record<string, string> = { present: 'bg-emerald-100 text-emerald-800', half_day: 'bg-amber-100 text-amber-800', absent: 'bg-rose-100 text-rose-800', leave: 'bg-slate-200', replacement: 'bg-sky-100' };
    const stars = reviews.filter((v) => v.client_score != null).slice(0, 3);
    return (
      <>
        <Completeness type="staff" row={r} />
        {bizCard}
        {docsCard}
        {checkins}
        {duties.some((d) => d.status === 'active') ? <LeaveRange action={`/staff/${r.id}/leave-range`} note={tt('Marks the days on every running duty of this staff member (planned leave up to 60 days ahead).')} /> : null}
        <div class="grid gap-3 sm:grid-cols-4">
          <div class="card p-4"><div class="text-xs text-slate-500">Days worked (45 days)</div><div class="text-2xl font-semibold">{worked}</div></div>
          <div class="card p-4"><div class="text-xs text-slate-500">Average review</div><div class={`text-2xl font-semibold ${avg !== null && avg < 60 ? 'text-rose-600' : 'text-emerald-700'}`}>{avg ?? '—'}<span class="text-sm text-slate-400">/100</span></div></div>
          {app.access.sees('advances') ? <div class="card p-4"><div class="text-xs text-slate-500">Advance balance</div><div class={`text-2xl font-semibold ${adv > 0 ? 'text-rose-600' : ''}`}>{inr(adv)}</div></div> : null}
          <div class="card p-4"><div class="text-xs text-slate-500">Field-app login</div><div class="mt-1 text-sm">{login ? <>{login.phone} · <Badge v={liveStatus(login.last_seen_at)} /><div class="text-xs text-slate-500">seen {ago(login.last_seen_at)}</div></> : <span class="text-slate-500">Not created</span>}</div></div>
        </div>
        {photo ? <div class="card mt-4 inline-block p-2"><img src={photo} class="h-40 rounded-lg object-cover" alt="Photo" /></div> : null}
        <div class="mt-4 grid gap-4 xl:grid-cols-2">
          <Card title="Last 3 client reviews" icon="star" right={<a class="text-teal-700" href={`/feedback?tab=staff`}>All ratings →</a>}>
            <div class="space-y-2 p-4 text-sm">
              {stars.length ? stars.map((v) => <div class="flex justify-between gap-2 border-b border-slate-100 pb-1 last:border-0"><span>{dmy(v.reviewed_on)} · {v.client_name}{v.suggestions ? <span class="block text-xs text-slate-500">“{v.suggestions}”</span> : null}{v.comments ? <span class="block text-xs text-rose-600">{v.comments}</span> : null}</span>
                <span class="whitespace-nowrap text-amber-500">{'★'.repeat(Math.round(Number(v.client_score) / 16))}<span class="text-slate-300">{'★'.repeat(5 - Math.round(Number(v.client_score) / 16))}</span></span></div>) : <div class="text-slate-500">No client ratings yet.</div>}
            </div>
          </Card>
          <Card title="Assessments, incentives & replacements" icon="clipboard-check" right={<span class="flex gap-3"><a class="text-teal-700" href={`/performance/assess/${r.id}`}>+ Assess</a>{r.recruit_stage || r.approval !== 'approved' ? <a class="text-teal-700" href={`/recruitment/${r.id}`}>Recruitment →</a> : null}</span>}>
            <div class="space-y-3 p-4 text-sm">
              <div>{asm.length ? asm.map((a) => <div class="flex justify-between"><span>{dmy(a.assessed_on)} · {label(a.kind)} · {a.by_name}</span><span class="text-amber-500">{'★'.repeat(a.overall ?? 0)}</span></div>) : <span class="text-slate-500">No skills / supervisor assessments yet.</span>}</div>
              {inc.length ? <div class="border-t border-slate-100 pt-2">{inc.map((x) => <div class="flex justify-between"><span>{x.kind === 'referral' ? 'Referral incentive' : `Bonus ${x.period}`}</span><span>{app.access.sees('money_rates') ? inr(x.amount) : null} <Badge v={x.status} /></span></div>)}</div> : null}
              {repl.length ? <div class="border-t border-slate-100 pt-2">{repl.map((x) => <div><a class="text-teal-700" href={`/m/duties/${x.new_id}`}>{x.new_code}</a> {dmy(x.start_date)} · {x.client_name}: {x.came_in ? `replaced ${x.old_staff}` : `replaced by ${x.new_staff}`}</div>)}</div> : null}
              {r.agreement_accepted_at ? <div class="border-t border-slate-100 pt-2 text-emerald-700">✓ Staff agreement accepted {dmy(r.agreement_accepted_at)}</div> : null}
            </div>
          </Card>
          <Card title="Duty history" cls="overflow-x-auto">
            <table class="tbl w-full"><thead><tr><th>Duty</th><th>Client</th><th>Period</th>{app.access.sees('money_rates') ? <th>Pay/day</th> : null}<th>Status</th></tr></thead><tbody>
              {duties.length ? duties.map((d) => <tr><td><a class="text-teal-700" href={`/m/duties/${d.id}`}>{d.duty_code}</a></td><td>{d.client_name}</td><td>{dmy(d.start_date)} → {d.end_date ? dmy(d.end_date) : 'now'}</td>{app.access.sees('money_rates') ? <td>{inr(d.staff_rate)}</td> : null}<td><Badge v={d.status} /></td></tr>) : <Empty cols={5} text="No duties." />}
            </tbody></table>
          </Card>
          {paid && app.access.sees('advances') ? <Card title="Payments to this staff member" cls="overflow-x-auto" right={<span class="text-sm">Total advances <b>{inr(advTotal)}</b></span>}>
            <table class="tbl w-full"><thead><tr><th>Date</th><th>For</th><th>Amount</th><th>Voucher</th></tr></thead><tbody>
              {paid.length ? paid.map((x) => <tr><td>{dmy(x.date)}</td><td>{ALL_CATEGORIES[x.category] ?? label(x.category)}{x.status === 'draft' ? <> <Badge v="pending" tone="amber" /></> : null}</td><td>{inr(x.amount)}</td><td><a class="text-teal-700" href={`/transactions/${x.id}/print`}>{x.voucher_no}</a></td></tr>) : <Empty cols={4} text="No payments recorded." />}
            </tbody></table>
          </Card> : null}
          {app.access.sees('salaries') ? <Card title="Salaries" cls="overflow-x-auto">
            <table class="tbl w-full"><thead><tr><th>Period</th><th>Days</th><th>Net</th><th>Status</th></tr></thead><tbody>
              {salaries.length ? salaries.map((s) => <tr><td><a class="text-teal-700" href={`/m/salaries/${s.id}`}>{dmy(s.period_start)} – {dmy(s.period_end)}</a></td><td>{s.units}</td><td>{inr(s.net)}</td><td><Badge v={s.status} /></td></tr>) : <Empty cols={4} text="No salaries yet." />}
            </tbody></table>
          </Card> : null}
          <Card title="Attendance — last 45 days">
            <div class="flex flex-wrap gap-1 p-4 pt-0">
              {att.length ? att.map((a) => <span title={`${dmy(a.date)} · ${label(a.status)}${a.geo_flag ? ' · outside geofence' : ''}`} class={`grid h-8 w-8 place-items-center rounded text-[10px] ${tone[a.status] ?? ''} ${a.geo_flag ? 'ring-2 ring-rose-400' : ''}`}>{a.date.slice(8)}</span>) : <span class="text-sm text-slate-500">No attendance recorded.</span>}
            </div>
          </Card>
          <Card title="Reviews" cls="overflow-x-auto">
            <table class="tbl w-full"><tbody>
              {reviews.length ? reviews.map((v) => <tr><td>{dmy(v.reviewed_on)}</td><td>{label(v.review_type)}</td><td>{v.client_name}</td><td><b>{v.client_score == null ? '—' : Number(v.client_score) + Number(v.office_score ?? 0)}</b></td></tr>) : <Empty text="No reviews." />}
            </tbody></table>
          </Card>
        </div>
      </>
    );
  },
});

/* ============================ DUTIES ============================ */
export const duties = resource({
  slug: 'duties', table: 'assignments', title: 'Duties', singular: 'Duty', module: 'care',
  search: ['t.duty_code', 't.plan_name', 't.legacy_ref', 'c.name', 'c.phone', 'c.client_code', 'c.patient_name', 'c.location', 's.name', 's.phone', 's.staff_code'], codeField: 'duty_code', codeType: 'DT', orderBy: 't.start_date DESC', hasCreatedBy: true,
  select: `, c.name AS client_name, c.client_code, c.location AS client_location, s.name AS staff_name, s.legacy_id AS staff_old,
    (SELECT u.name FROM users u WHERE u.id = t.created_by) AS creator_name, ${lastEdit('assignments')},
    (SELECT GROUP_CONCAT(x.voucher_no || char(31) || COALESCE(x.counterparty_name, x.party_name, '') || char(31) || x.amount || char(31) || x.status || char(31) || x.id, char(30))
       FROM transactions x JOIN invoices i ON i.id = x.link_id WHERE x.link_type = 'invoice' AND i.assignment_id = t.id AND x.status IN ('draft','approved')) AS receipts, s.phone AS staff_phone, b.name AS branch_name,
    ${CYC_START} AS cyc_start,
    (SELECT COALESCE(SUM(CASE a2.status WHEN 'present' THEN 1 WHEN 'half_day' THEN 0.5 ELSE 0 END), 0) FROM attendances a2
      WHERE a2.assignment_id = t.id AND a2.date >= ${CYC_START} AND a2.date <= ${UPTO}) AS cyc_days,
    (SELECT COUNT(*) FROM attendances a2 WHERE a2.assignment_id = t.id AND a2.status IN ('absent','leave') AND a2.date >= ${CYC_START} AND a2.date <= ${UPTO}) AS cyc_off,
    (SELECT COALESCE(SUM(CASE a3.status WHEN 'present' THEN 1 WHEN 'half_day' THEN 0.5 ELSE 0 END), 0) FROM attendances a3 WHERE a3.assignment_id = t.id AND a3.date >= ${OPEN} AND a3.date <= ${UPTO}) AS svc_days,
    (SELECT COUNT(*) FROM attendances a3 WHERE a3.assignment_id = t.id AND a3.status IN ('absent','leave') AND a3.date >= ${OPEN} AND a3.date <= ${UPTO}) AS svc_off`,
  joins: 'JOIN clients c ON c.id = t.client_id JOIN staff_members s ON s.id = t.staff_member_id LEFT JOIN branches b ON b.id = t.branch_id',
  fields: () => [
    F.select('client_id', 'Client', Opt.clients, { required: true }),
    F.select('staff_member_id', 'Staff member', Opt.staff, { required: true }),
    F.select('service_type', 'Service', SERVICE_TYPES),
    { type: 'custom', name: '_care_needs', label: 'Job questions', virtual: true, render: async (app: any, rec: any) => {
      // the questions follow the Service chosen above; a new duty starts from the client's answers
      let answers = parseNeeds(rec?.care_json);
      if (!rec?.id) {
        const cid = Number(app.c?.req.query('client_id') ?? 0);
        const s = app.access.scope('t');
        if (cid) answers = parseNeeds(await app.db.value(`SELECT t.care_json FROM clients t WHERE ${s.sql} AND t.id = ?`, ...s.params, cid));
      }
      return <details open={!rec?.id || Object.keys(answers).length > 0} class="rounded-xl border border-teal-200 bg-teal-50/40 p-3">
        <summary class="cursor-pointer text-sm font-semibold text-teal-800">{tt('Job questions for the chosen service')} <span class="font-normal text-slate-500">· {tt('help the staff know the work before they go')}</span></summary>
        <div class="mt-3"><NeedsForm service={rec?.service_type ?? null} answers={answers} serviceField="service_type" /></div>
      </details>;
    } },
    F.select('shift', 'Shift', { '24h': '24 hours (live-in)', day_12h: 'Day 12 hours', night_12h: 'Night 12 hours', hourly: 'Hourly / visits' }, { required: true, default: '24h' }),
    F.date('start_date', 'Start date', { required: true, default: today() }),
    F.date('end_date', 'End date'),
    F.number('cycle_days', 'Billing / salary cycle (days)', { required: true, integer: true, min: 1, max: 31, default: 28 }),
    { ...F.number('client_rate', 'Client charge per day (₹)', { help: 'Leave empty for a fixed plan: it is worked out from the plan amount.' }), feature: 'money_rates' },
    { ...F.number('staff_rate', 'Staff pay per day (₹)', { help: 'Leave empty to use the commission set for this service (Finance → Commission per service): client charge − company %.' }), feature: 'money_rates' },
    { ...F.number('incentive_pct', 'Staff incentive (% of client charge)', { min: 0, max: 50, help: 'Added to each salary as an incentive. Filled from the commission settings for this service when left empty on a new duty.' }), feature: 'money_rates' },
    F.select('client_cycle_basis', 'Client billing cycle counts', { service: 'Days of service — leave days extend the cycle (bill after 28 service days)', calendar: 'Calendar days — bill every 28 days' }, { default: 'service', help: 'Service days: if the staff is on leave and the family looks after the patient, those days are added at the end, so the client always gets the full 28 days before the invoice.' }),
    F.date('bill_start_date', 'Client billing cycle starts', { help: 'Only when the client is billed on a different date from the staff salary cycle (e.g. the client started with an earlier nurse). Leave empty to use the start date for both.' }),
    F.select('status', 'Status', { active: 'Active', hold: 'On hold — waiting for office verification', completed: 'Completed', cancelled: 'Cancelled', replaced: 'Replaced' }, { required: true, default: 'active' }),
    F.text('hold_reason', 'Hold reason', { maxLength: 200, placeholder: 'e.g. imported — verify client and staff profiles' }),
    F.select('replaces_id', 'Continues duty (replacement for)', Opt.duties),
    F.text('position', 'Second carer / position', { maxLength: 80, placeholder: 'e.g. Second carer — night help', help: 'Only when the client really needs two carers on the same shift. Duplicate duties are refused otherwise.' }),
    F.section('Plan / scheme'),
    F.text('plan_name', 'Plan name', { placeholder: 'e.g. Monthly 24-hour care', maxLength: 120 }),
    F.bool('auto_renew', 'Repeat every cycle automatically until stopped', { default: 1, help: 'The plan continues into the next month by itself. Each finished cycle gets its invoice and a draft salary automatically. Stop it any time from the duty page.' }),
    F.select('billing_mode', 'Client billing', { per_day: 'Per day worked (attendance × rate)', fixed: 'Fixed amount per cycle' }, { default: 'per_day' }),
    { ...F.number('plan_amount', 'Fixed plan amount per cycle (₹)', { help: 'Only for fixed billing.' }), feature: 'money_rates' },
    F.textarea('scope', 'Duty scope agreed with family'),
    F.textarea('notes', 'Office notes'),
  ],
  columns: [
    { key: 'duty_code', label: 'Duty' },
    { key: 'client_name', label: 'Customer', render: (r) => two(r.client_name, [r.client_code, r.client_location].filter(Boolean).join(' · ')) },
    { key: 'staff_name', label: 'Staff allocated', render: (r) => two(r.staff_name, [r.staff_old ? `Old #${r.staff_old}` : null, r.staff_phone].filter(Boolean).join(' · ')) },
    { key: 'receipts', label: 'Receipts · paid by', feature: 'daybook', render: (r, app) => <DutyReceipts r={r} amounts={app.can('finance') || app.can('finance.check')} link={app.can('finance')} /> },
    { key: 'start_date', label: 'Period', render: (r) => <>{dmy(r.start_date)} → {r.end_date ? dmy(r.end_date) : 'ongoing'}{r.start_date <= today() && r.status !== 'hold' ? <div class="text-[11px] text-slate-500">{monthsDays(diffDays(r.start_date, r.end_date && r.end_date < today() ? r.end_date : today()) + 1, tt)}</div> : null}{r.bill_start_date && r.bill_start_date !== r.start_date ? <div class="text-[11px] text-sky-700">client billing from {dmy(r.bill_start_date)}</div> : null}{r.status === 'hold' && r.hold_reason ? <div class="text-[11px] text-amber-700">{r.hold_reason}</div> : null}</> },
    { key: 'rates', label: 'Rates / day', feature: 'money_rates', render: (r) => `${inr(r.client_rate)} / ${inr(r.staff_rate)}` },
    { key: 'cyc_days', label: 'This cycle (so far)', render: (r, app) => r.cyc_start ? (
      <div class="whitespace-nowrap text-xs leading-5" title={`Cycle from ${dmy(r.cyc_start)}. Tentative: present days × rate; nothing is billed until the invoice and salary are made.`}>
        {r.client_cycle_basis !== 'calendar' && r.status === 'active' ? (() => {
          const left = Math.max(0, Number(r.cycle_days) - Number(r.svc_days));
          return <div class="mb-0.5 rounded bg-teal-50 px-1.5 text-teal-900" title="Client cycle counts days of actual service; leave days extend it.">
            <b>{left}</b> {left === 1 ? 'day' : 'days'} left · {Number(r.svc_days)}/{r.cycle_days} service{Number(r.svc_off) ? <span class="text-rose-600"> · +{r.svc_off} leave</span> : null}
            <div class="text-[11px] text-slate-600">bill ≈ {dmy(addDays(today(), left + 1))}{r.end_date && !r.auto_renew ? ` · duty ends ${dmy(r.end_date)}` : ''}</div></div>;
        })() : null}
        <div><b class="text-sm">{Number(r.cyc_days)}</b> / {r.cycle_days} days{Number(r.cyc_off) ? <span class="text-rose-600"> · {r.cyc_off} off</span> : null}</div>
        {app.access.sees('money_rates') ? <><div class="text-emerald-700">Client {inr(r.billing_mode === 'fixed' && Number(r.plan_amount) > 0 ? Number(r.plan_amount) : Number(r.cyc_days) * Number(r.client_rate))}</div>
        <div class="text-slate-600">Staff {inr(Number(r.cyc_days) * Number(r.staff_rate))}</div></> : null}
      </div>) : '—' },
    { key: 'status', label: 'Status', render: (r) => <><Badge v={r.status} />{r.status === 'active' ? <div class="mt-0.5 text-[11px] text-slate-500">{r.auto_renew ? '↻ repeats' : r.end_date ? `stops ${dmy(r.end_date)}` : ''}</div> : null}</> },
    { key: 'branch_name', label: 'Branch' },
    { key: 'creator_name', label: 'Entered / edited', render: (r) => <EnteredBy r={r} /> },
  ],
  customFilters: ['view'],
  filters: { view: ['Show', { active: 'Active', hold: 'On hold', history: 'History (ended)' }], status: ['Status', enumOptions(['active', 'hold', 'completed', 'cancelled', 'replaced'])], auto_renew: ['Plan', { '1': 'Repeats every cycle', '0': 'Stopping' }], shift: ['Shift', enumOptions(['24h', 'day_12h', 'night_12h', 'hourly'])] },
  where: (_a, q) => {
    const v = q.get('view');
    return v === 'active' ? { sql: `t.status = 'active'`, params: [] } : v === 'hold' ? { sql: `t.status = 'hold'`, params: [] }
      : v === 'history' ? { sql: `t.status IN ('completed','cancelled','replaced')`, params: [] } : null;
  },
  timeline: (app, r) => dutySubjects(app, r.id),
  display: (r) => `${r.duty_code}${r.client_name ? ' · ' + r.client_name : ''}`,
  beforeSave: async (app, d, rec, form) => {
    // rates this role cannot see are not on its edit form: keep what the duty already has
    if (rec) for (const k of ['client_rate', 'staff_rate', 'incentive_pct', 'plan_amount']) if (d[k] === undefined) d[k] = rec[k];
    if (form?.get('cn__on')) { const ans = readNeeds(d.service_type ?? rec?.service_type, form); d.care_json = Object.keys(ans).length ? JSON.stringify(ans) : null; }
    const c = await app.db.find('clients', d.client_id);
    const s = await app.db.find('staff_members', d.staff_member_id);
    if (!c || !s || c.entity_id !== d.entity_id || s.entity_id !== d.entity_id) throw new UserError('Client, staff and duty must belong to the same entity.');
    if (d.end_date && d.end_date < d.start_date) throw new UserError('End date is before the start date.');
    if (d.bill_start_date === d.start_date) d.bill_start_date = null;
    if (d.bill_start_date && (d.bill_start_date > d.start_date || diffDays(d.bill_start_date, d.start_date) >= 2 * Number(d.cycle_days)))
      throw new UserError('Client billing cycle start must be on or before the duty start, within the last two cycles.');
    if (d.status === 'hold') d.hold_reason ||= 'Waiting for office verification';
    else d.hold_reason = null;
    if (s.approval && s.approval !== 'approved') throw new UserError(`${s.name} signed up and is not approved yet. Approve them in Staff approvals first.`);
    // only active staff get duties (a duty already running with someone keeps them when other details are edited)
    if (d.status === 'active' && (!rec || rec.staff_member_id !== d.staff_member_id) && (s.status === 'inactive' || s.status === 'leave'))
      throw new UserError(`${s.name} is ${s.status === 'leave' ? 'on leave' : 'inactive'}. Only active staff can be given a duty — make them active on their page first.`);
    if (d.billing_mode === 'fixed') {
      if (!(Number(d.plan_amount) > 0)) throw new UserError('Enter the fixed plan amount per cycle.');
      d.client_rate ??= Math.round((Number(d.plan_amount) / Number(d.cycle_days)) * 100) / 100;
    } else if (d.client_rate === null || d.client_rate === undefined) throw new UserError('Client charge per day is required.');
    // commission per service: staff pay = client charge − company %, staff incentive % (only where left empty)
    const rule = await Commission.ruleFor(app, d.entity_id, d.service_type ?? c.service_type);
    if (d.staff_rate === null || d.staff_rate === undefined || d.staff_rate === '') {
      if (!rule) throw new UserError('Staff pay per day is required (no commission is set for this service yet — Finance → Commission per service).');
      d.staff_rate = Commission.staffRateFrom(Number(d.client_rate), rule.company_pct);
    }
    if (!rec && (d.incentive_pct === null || d.incentive_pct === undefined || d.incentive_pct === '')) d.incentive_pct = rule?.staff_incentive_pct ?? 0;
    d.incentive_pct = Number(d.incentive_pct ?? rec?.incentive_pct ?? 0) || 0;
    if (d.auto_renew && rec && !rec.auto_renew) Object.assign(d, { stop_reason: null, stopped_by: null, stopped_at: null });
    // no duplicate duties (same person on two overlapping shifts, or two carers on one client's shift without a position)
    const changed = !rec || rec.status !== 'active' || rec.staff_member_id !== d.staff_member_id || rec.client_id !== d.client_id || rec.shift !== d.shift
      || d.start_date < rec.start_date || (d.end_date ?? '9999-12-31') > (rec.end_date ?? '9999-12-31') || (rec.position && !d.position);
    if (d.status === 'active' && changed) {
      const problems = await dutyConflicts(app, { id: rec?.id, entity_id: d.entity_id, client_id: d.client_id, staff_member_id: d.staff_member_id, shift: d.shift, start_date: d.start_date, end_date: d.end_date, position: d.position ?? null }, d.replaces_id ? [Number(d.replaces_id)] : []);
      if (problems.length) throw new UserError(problems);
    }
    d.service_type ??= c.service_type;
  },
  afterSave: async (app, id, d, creating) => {
    const s = await app.db.find('staff_members', d.staff_member_id);
    if (d.status === 'active') {
      await app.patch('staff_members', s.id, { status: 'on_duty' }, s);
      const c = await app.db.find('clients', d.client_id);
      if (c.status !== 'active') await app.patch('clients', c.id, { status: 'active' }, c);
    } else if (!(await app.db.value(`SELECT id FROM assignments WHERE staff_member_id = ? AND status = 'active'`, s.id))) {
      await app.patch('staff_members', s.id, { status: 'available' }, s);
    }
    if (creating && d.replaces_id) {
      const old = await app.db.find('assignments', d.replaces_id);
      if (old?.status === 'active') await app.patch('assignments', old.id, { status: 'replaced', end_date: addDays(d.start_date, -1) }, old);
      if (old) await clearAutoAfter(app, old.id, addDays(d.start_date, -1));
    }
    if (d.status === 'active') await autoPresent(app, { assignmentId: id });
    void id;
  },
  actions: (_app, r) => {
    const a: any[] = [];
    if (r.status === 'hold') a.push({ label: 'Verify & activate', href: `#activate`, style: 'p' });
    if (r.status === 'active') {
      const carry = new URLSearchParams({ client_id: String(r.client_id), replaces_id: String(r.id), client_rate: String(r.client_rate), staff_rate: String(r.staff_rate), shift: r.shift, cycle_days: String(r.cycle_days), billing_mode: r.billing_mode, auto_renew: String(r.auto_renew), ...(r.plan_name ? { plan_name: r.plan_name } : {}), ...(r.plan_amount ? { plan_amount: String(r.plan_amount) } : {}) });
      a.push({ label: 'Find replacement', href: `/match?duty_id=${r.id}`, style: 'p' });
      a.push({ label: 'Replace staff', href: `/m/duties/new?${carry}` });
      if (!String(r.stop_reason ?? '').startsWith('Break:')) a.push({ label: 'Family care break…', href: '#pause' });
      if (r.shift !== '24h') a.push({ label: 'Attendance link', href: `/attendance-points/duty/${r.id}` });
      a.push({ label: 'End duty…', href: '#end', style: 'd' });
    }
    a.push({ label: 'Add review', href: `/m/reviews/new?client_id=${r.client_id}&staff_member_id=${r.staff_member_id}&assignment_id=${r.id}` });
    return a;
  },
  panels: async (app, r) => {
    const t = today();
    if (r.status === 'active') await autoPresent(app, { assignmentId: r.id });
    const end = r.end_date && r.end_date < t ? r.end_date : t;
    const [curStart, curEnd] = cycleFor(r, r.start_date > minDate(t, end) ? r.start_date : minDate(t, end));
    // everything the page needs in one round trip (a long duty has many cycles: no query per cycle)
    const [marks, invs, sals, brk, prev, attRows, client] = await Promise.all([
      app.db.all<any>(`SELECT date, status FROM attendances WHERE assignment_id = ? AND status IN ('present','half_day')`, r.id),
      app.db.all<any>(`SELECT * FROM invoices WHERE assignment_id = ? AND status != 'cancelled' ORDER BY id`, r.id),
      app.db.all<any>(`SELECT * FROM salaries WHERE assignment_id = ? AND status != 'cancelled' ORDER BY id`, r.id),
      app.db.first<any>(`SELECT id, duty_code, start_date, status FROM assignments WHERE paused_from_id = ? AND status IN ('hold','active') ORDER BY id DESC LIMIT 1`, r.id),
      r.paused_from_id ? app.db.first<any>('SELECT id, duty_code, end_date, status FROM assignments WHERE id = ?', r.paused_from_id) : Promise.resolve(null),
      app.db.all('SELECT * FROM attendances WHERE assignment_id = ? AND date BETWEEN ? AND ?', r.id, curStart, curEnd),
      app.db.find('clients', r.client_id),
    ]);
    const worked = (from: string, to: string) => marks.reduce((n, m) => n + (m.date >= from && m.date <= to ? (m.status === 'present' ? 1 : 0.5) : 0), 0);
    const invAt = (start: string) => invs.find((x) => x.period_start === start) ?? null;
    const salAt = (start: string) => sals.find((x) => x.period_start === start) ?? null;
    const cycles: any[] = [];
    let cs = r.start_date;
    for (let n = 1; cs <= end && n <= 60; n++) {
      const ce = addDays(cs, r.cycle_days - 1);
      cycles.push({ n, start: cs, end: ce, days: worked(cs, ce), invoice: separateBilling(r) ? null : invAt(cs), salary: salAt(cs) });
      cs = addDays(ce, 1);
    }
    cycles.reverse();
    // client billing cycles on their own date (only when it differs from the staff salary cycle)
    const bcycles: any[] = [];
    if (separateBilling(r)) {
      let bs = billAnchor(r);
      for (let n = 1; bs <= end && n <= 60; n++) {
        const be = addDays(bs, r.cycle_days - 1), from = bs < r.start_date ? r.start_date : bs;
        if (be >= r.start_date) bcycles.push({ n, start: bs, end: r.end_date && r.end_date < be ? r.end_date : be, from, days: worked(from, be), invoice: invAt(bs) });
        bs = addDays(be, 1);
      }
      bcycles.reverse();
    }
    const att = new Map(attRows.map((a: any) => [a.date, a]));
    const money = app.access.sees('money_rates');
    const canPay = money && (app.can('payroll') || app.can('finance'));
    const svcOn = Svc.serviceBasis(r);
    const [est, svc, agrs] = await Promise.all([
      dutyEstimate(app, r, t),
      svcOn && ['active', 'completed'].includes(r.status) ? Svc.status(app, r, t) : Promise.resolve(null),
      app.db.all(`SELECT id, kind, status FROM agreements WHERE assignment_id = ? AND status != 'cancelled' ORDER BY id DESC`, r.id),
    ]);
    const svcInv = svcOn ? [...invs].sort((x, y) => String(y.period_start).localeCompare(String(x.period_start))).slice(0, 24) : [];
    const days: string[] = [];
    for (let d = curStart; d <= curEnd; d = addDays(d, 1)) days.push(d);
    const tone: Record<string, string> = { present: 'bg-emerald-50 border-emerald-200', half_day: 'bg-amber-50 border-amber-200', absent: 'bg-rose-50 border-rose-200', leave: 'bg-slate-100', replacement: 'bg-sky-50' };
    const gen = (what: string, start: string, text: string) => <form method="post" action={`/duties/${r.id}/generate/${what}`}><input type="hidden" name="start" value={start} /><button class="text-sm text-teal-700 underline">{text}</button></form>;
    const endCard = r.status === 'active' ? (
      <div id="end" class="card mb-4 p-4">
        <h2 class="mb-1 font-semibold">{tt('End this duty')}</h2>
        <p class="mb-3 text-xs text-slate-500">{tt('Every day from the start is marked present automatically. Mark single days absent or on leave in the calendar below; use these to end the duty.')}</p>
        <div class="grid gap-3 md:grid-cols-2">
          <form method="post" action={`/duties/${r.id}/end`} class="rounded-xl border border-slate-200 p-3" data-confirm={tt('Stop this duty? No attendance is marked after the last day.')}>
            <input type="hidden" name="kind" value="stop" />
            <div class="mb-2 flex items-center gap-2 font-medium"><i data-lucide="square" class="h-4 w-4 text-slate-500"></i>{tt('Stop duty')}</div>
            <label class="mb-1 block text-xs text-slate-500">{tt('Last day worked')}</label>
            <input type="date" name="last_day" value={t} max={t} min={r.start_date} required class="inp mb-2" />
            <input name="reason" class="inp mb-2" placeholder={tt('Reason (e.g. family stopped the service)')} />
            <button class="btn btn-g w-full">{tt('Stop duty')}</button>
          </form>
          <form method="post" action={`/duties/${r.id}/end`} class="rounded-xl border border-rose-200 bg-rose-50/40 p-3" data-confirm={tt('Record an emergency exit? The duty ends on the last day worked.')} data-danger>
            <input type="hidden" name="kind" value="emergency_exit" />
            <div class="mb-2 flex items-center gap-2 font-medium text-rose-800"><i data-lucide="siren" class="h-4 w-4"></i>{tt('Emergency exit')}</div>
            <label class="mb-1 block text-xs text-slate-500">{tt('Last day worked')}</label>
            <input type="date" name="last_day" value={t} max={t} min={r.start_date} required class="inp mb-2" />
            <input name="reason" required class="inp mb-2" placeholder={tt('What happened? (required)')} />
            <label class="mb-2 flex items-center gap-2 text-sm"><input type="checkbox" name="replace" value="1" checked class="h-4 w-4 accent-teal-600" />{tt('Assign a replacement next')}</label>
            <button class="btn w-full bg-rose-600 text-white hover:bg-rose-700">{tt('Record emergency exit')}</button>
          </form>
        </div>
      </div>
    ) : null;
    const pauseCard = r.status === 'active' && !brk ? (
      <div id="pause" class="card mb-4 border-sky-200 bg-sky-50/40 p-4">
        <h2 class="mb-1 flex items-center gap-2 font-semibold text-sky-900"><i data-lucide="pause-circle" class="h-4 w-4"></i>{tt('Break — family will take care for a while')}</h2>
        <p class="mb-3 text-xs text-slate-600">{tt('The current cycle closes the day before the break and is billed and paid as usual. Nothing is billed or paid during the break. The duty starts again by itself after the break with a new cycle, same staff and rates.')}</p>
        <form method="post" action={`/duties/${r.id}/pause`} class="grid gap-2 md:grid-cols-5 md:items-end" data-confirm={tt('Start a break for this duty? The current cycle closes the day before.')}>
          <label class="text-xs text-slate-500">{tt('Family takes care from')}<input type="date" name="from" value={t} min={r.start_date} required class="inp mt-1" /></label>
          <label class="text-xs text-slate-500">{tt('For how many days')}<input type="number" name="days" value="30" min="1" max="180" required class="inp mt-1" /></label>
          <label class="text-xs text-slate-500 md:col-span-2">{tt('Reason')}<input name="reason" class="inp mt-1" placeholder={tt('e.g. staff on leave, family taking care')} /></label>
          <button class="btn btn-p">{tt('Start break')}</button>
          <label class="flex items-center gap-2 text-sm md:col-span-5"><input type="checkbox" name="staff_leave" value="1" checked class="h-4 w-4 accent-teal-600" />{tt('Staff member is on leave during the break (not offered other duties)')}</label>
        </form>
      </div>) : null;
    const breakNote = brk ? (
      <div class="card mb-4 border-sky-200 bg-sky-50/60 p-4 text-sm text-sky-900"><i data-lucide="pause-circle" class="mr-1 inline h-4 w-4"></i>
        {tt('Break planned')}: {tt('this duty stops after')} <b>{dmy(r.end_date)}</b>; {tt('it continues as')} <a class="font-semibold underline" href={`/m/duties/${brk.id}`}>{brk.duty_code}</a> {tt('from')} <b>{dmy(brk.start_date)}</b> {tt('with a new cycle')}.</div>) : null;
    const holdCard = r.status === 'hold' && r.paused_from_id ? (
      <div id="activate" class="card mb-4 border-sky-300 bg-sky-50/60 p-4">
        <h2 class="font-semibold text-sky-900"><i data-lucide="pause-circle" class="mr-1 inline h-4 w-4"></i>{tt('On a break')}: {String(r.hold_reason ?? '').replace(/^Break: /, '')}</h2>
        <p class="mt-1 text-sm text-sky-900">{tt('Continues')} {prev ? <a class="underline" href={`/m/duties/${prev.id}`}>{prev.duty_code}</a> : null}{prev?.end_date ? <> ({tt('last day')} {dmy(prev.end_date)})</> : null}. {tt('Starts again by itself on')} <b>{dmy(r.start_date)}</b> {tt('with a new billing and salary cycle. Nothing is billed or paid for the break.')}</p>
        <div class="mt-3 flex flex-wrap items-end gap-2">
          <form method="post" action={`/duties/${r.id}/resume-date`} class="flex items-end gap-2">
            <label class="text-xs text-slate-500">{tt('Change restart date')}<input type="date" name="date" value={r.start_date} min={prev?.end_date ? addDays(prev.end_date, 1) : undefined} required class="inp mt-1 !w-auto" /></label>
            <button class="btn btn-g">{tt('Save date')}</button></form>
          {r.start_date > t ? <form method="post" action={`/duties/${r.id}/resume-date`} data-confirm={tt('Start this duty again today with a new cycle?')}><input type="hidden" name="date" value={t} /><button class="btn btn-p">{tt('Family needs the staff back — start today')}</button></form> : null}
          <a href={`/m/duties/${r.id}/edit`} class="btn btn-g">{tt('Change staff or rates')}</a>
          {prev && prev.status === 'active' ? <form method="post" action={`/duties/${r.id}/cancel-pause`} data-confirm={tt('Cancel the break? The duty carries on as before.')}><button class="btn btn-g text-rose-700">{tt('Cancel break')}</button></form> : null}
        </div>
      </div>) : r.status === 'hold' ? (
      <div id="activate" class="card mb-4 border-amber-300 bg-amber-50/60 p-4">
        <h2 class="font-semibold text-amber-900">{tt('On hold')}: {r.hold_reason}</h2>
        <p class="mt-1 text-sm text-amber-900">{tt('No attendance, invoice or salary is made while a duty is on hold. Check the client, the staff member, both start dates and the rates, then activate it.')}</p>
        <form method="post" action={`/duties/${r.id}/activate`} class="mt-3 flex flex-wrap gap-2" data-confirm={tt('Activate this duty? Attendance is marked present from its start date.')}>
          <button class="btn btn-p">{tt('Verified — activate duty')}</button><a href={`/m/duties/${r.id}/edit`} class="btn btn-g">{tt('Edit details first')}</a>
        </form>
      </div>) : null;
    return (
      <>
        {holdCard}
        {r.care_json && r.care_json !== '{}' ? <Card title="Job details for this duty" icon="clipboard-list"><div class="p-4"><NeedsSummary service={r.service_type} answers={parseNeeds(r.care_json)} /></div></Card> : null}
        {breakNote}
        {endCard}
        {pauseCard}
        {r.status === 'active' ? <LeaveRange action={`/duties/${r.id}/leave-range`} min={r.start_date} /> : null}
        <div class="grid gap-4 xl:grid-cols-3">
          <div class="card p-4 xl:col-span-2">
            <div class="mb-3 flex flex-wrap items-center gap-2">
              <h2 class="font-semibold">Current cycle · {dmy(curStart)} – {dmy(curEnd)}</h2>
              <form method="post" action={`/duties/${r.id}/fill-present`} class="ml-auto" data-confirm={tt('Mark every unmarked day in this cycle (up to today) as present?')}>
                <input type="hidden" name="date" value={curStart} /><button class="btn btn-g !py-1 text-xs">Fill unmarked as present</button></form>
            </div>
            <div class="grid grid-cols-7 gap-1.5">
              {days.map((d) => {
                const a = att.get(d);
                return (
                  <div class={`rounded-lg border p-1.5 text-center text-xs ${d > t ? 'opacity-40' : ''} ${a ? tone[a.status] ?? '' : ''} ${a?.geo_flag ? 'ring-2 ring-rose-400' : ''}`}>
                    <div class="font-medium">{dmy(d).slice(0, 5)}</div><div>{a ? label(a.status) : '—'}</div>
                    {a?.check_in_at ? <div class="text-[10px] text-slate-500">{timeIst(a.check_in_at)}{a.check_in_distance != null ? ` · ${a.check_in_distance}m` : ''}</div> : null}
                  </div>
                );
              })}
            </div>
            <form method="post" action={`/duties/${r.id}/attendance`} class="mt-4 flex flex-wrap items-end gap-2 border-t pt-4">
              <div><label class="text-xs text-slate-500">Date</label><input type="date" name="date" value={t} max={t} class="inp" /></div>
              <div><label class="text-xs text-slate-500">Status</label><select name="status" class="inp">{['present', 'half_day', 'absent', 'leave', 'replacement'].map((s) => <option value={s}>{label(s)}</option>)}</select></div>
              <div class="flex-1"><label class="text-xs text-slate-500">Leave reason / note</label><input name="leave_reason" class="inp" placeholder="optional" /></div>
              <button class="btn btn-p">Save day</button>
            </form>
          </div>
          <div class="space-y-4">
          {await PlanCard({ app, r })}
          {svc ? (
            <div class="card border-teal-200 p-4">
              <h2 class="mb-1 flex items-center gap-2 font-semibold"><i data-lucide="calendar-clock" class="h-4 w-4 text-teal-700"></i>{tt('Client cycle — days of service')}</h2>
              <div class="flex items-end gap-3"><div class="text-3xl font-bold text-teal-800">{svc.left}</div><div class="pb-1 text-sm text-slate-600">{tt('service days left')} · {svc.servedSoFar}/{svc.need} {tt('done')}</div></div>
              <div class="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"><div class="h-full bg-teal-600" style={`width:${Math.min(100, Math.round((svc.servedSoFar / svc.need) * 100))}%`}></div></div>
              <ul class="mt-2 space-y-0.5 text-xs text-slate-600">
                <li>{tt('Cycle started')} {dmy(svc.start)}{svc.credit ? ` · ${svc.credit} ${tt('days on the earlier duty')}` : ''}</li>
                {svc.leaveDays ? <li class="text-rose-700">{svc.leaveDays} {tt('leave day(s) — added at the end, the client still gets the full cycle')}</li> : null}
                {svc.end ? <li>{svc.projected ? '≈ ' : ''}{tt('Last service day')} {dmy(svc.end)} · <b>{tt('invoice on')} {dmy(svc.billOn!)}</b></li> : null}
                {svc.dutyLeft !== null && !r.auto_renew ? <li class="text-amber-700">{tt('Duty ends on')} {dmy(r.end_date)} ({svc.dutyLeft} {tt('days left')})</li> : null}
              </ul>
            </div>) : null}
          {money && (canPay || app.can('care')) ? (() => {
            const cr = Number(r.client_rate), sr = Number(r.staff_rate), comm = Math.round((cr - sr) * 100) / 100;
            return <div class="card px-4 py-3 text-xs text-slate-600">{r.start_date <= t ? <div class="mb-1 text-sm text-slate-800">{tt('On duty for')} <b>{monthsDays(diffDays(r.start_date, r.end_date && r.end_date < t ? r.end_date : t) + 1, tt)}</b></div> : null}<b class="text-slate-800">{tt('Per day')}:</b> {tt('client')} {inr(cr)} · {tt('staff')} {inr(sr)} · {tt('company')} {inr(comm)}{cr > 0 ? ` (${Math.round((comm / cr) * 1000) / 10}%)` : ''}{Number(r.incentive_pct) > 0 ? <> · {tt('staff incentive')} {r.incentive_pct}% ≈ {inr(Math.round((cr * Number(r.incentive_pct)) / 100))}</> : null}</div>;
          })() : null}
          <EstimateCard r={r} e={est} canSeeMoney={money && (canPay || app.can('care'))} />
          <div class="card p-4">
            <h2 class="mb-2 font-semibold">{tt('Agreements')}</h2>
            {agrs.length ? agrs.map((x: any) => <a href={`/agreements/${x.id}`} class="flex justify-between py-0.5 text-sm"><span>{x.kind === 'client' ? tt('Client') : tt('Staff')}</span><Badge v={x.status} tone={x.status === 'accepted' ? 'green' : 'amber'} /></a>) : <p class="text-xs text-slate-500">{tt('None sent yet.')}</p>}
            {app.can('care') ? <div class="mt-2 flex gap-2">{['client', 'staff'].map((k) => <form method="post" action={`/duties/${r.id}/agreement`} class="flex-1"><input type="hidden" name="kind" value={k} /><button class="btn btn-g w-full !py-1 text-xs">{k === 'client' ? tt('Send client agreement') : tt('Send staff agreement')}</button></form>)}</div> : null}
            <a href={`/staff/${r.staff_member_id}/biodata`} class="mt-2 block text-sm text-teal-700">{tt('Share staff biodata with the family')} →</a>
          </div>
          {client?.lat ? <a target="_blank" href={`https://www.google.com/maps?q=${client.lat},${client.lng}`} class="inline-block text-sm text-teal-700 underline">Client location</a>
            : <p class="text-xs text-amber-700">Add the client's home location to enable the check-in geofence.</p>}
          </div>
        </div>
        {!money ? null : <><Card title={`Cycles (${r.cycle_days} days · salary on day ${r.cycle_days + 1})`} cls="mt-4 overflow-x-auto">
          <table class="tbl w-full"><thead><tr><th>#</th><th>Period</th><th>Days worked</th><th>Client invoice</th><th>Staff salary</th></tr></thead><tbody>
            {/* a cycle without an invoice or salary yet shows the tentative amount (days × rate) beside the button */}
            {cycles.map((c) => (
              <tr>
                <td>{c.n}</td><td>{dmy(c.start)} – {dmy(c.end)} {c.start <= t && c.end >= t ? <span class="text-xs text-teal-700">(current)</span> : null}</td><td>{c.days}</td>
                <td>{svcOn ? <span class="text-xs text-teal-700">{tt('billed on service days — see below')}</span> : bcycles.length ? <span class="text-xs text-sky-700">{tt('separate billing date — see below')}</span> : c.invoice ? <><a class="text-teal-700" href={`/m/invoices/${c.invoice.id}`}>{c.invoice.invoice_no}</a> {inr(c.invoice.amount)} <Badge v={c.invoice.status} /></> : <><span class="text-slate-500">≈ {inr(r.billing_mode === 'fixed' && Number(r.plan_amount) > 0 ? Number(r.plan_amount) : c.days * Number(r.client_rate))}</span> {canPay ? gen('invoice', c.start, 'Create invoice') : null}</>}</td>
                <td>{c.salary ? <><a class="text-teal-700" href={`/m/salaries/${c.salary.id}`}>{inr(c.salary.net)}</a> <Badge v={c.salary.status} /></> : <><span class="text-slate-500">≈ {inr(c.days * Number(r.staff_rate))}</span> {canPay ? gen('salary', c.start, 'Prepare salary') : null}</>}</td>
              </tr>
            ))}
          </tbody></table>
        </Card>
        {svcOn ? (
          <Card title={`Client invoices — ${r.cycle_days} days of service each`} cls="mt-4 overflow-x-auto">
            <table class="tbl w-full"><thead><tr><th>{tt('Service period')}</th><th>{tt('Service days')}</th><th>{tt('Client invoice')}</th></tr></thead><tbody>
              {svc && r.status === 'active' ? <tr class="bg-teal-50/50"><td>{dmy(svc.start)} – {svc.end ? `${svc.projected ? '≈ ' : ''}${dmy(svc.end)}` : '…'} <span class="text-xs text-teal-700">({tt('open')})</span></td><td>{svc.servedSoFar} / {svc.need}{svc.leaveDays ? <span class="text-xs text-rose-600"> · +{svc.leaveDays} {tt('leave')}</span> : null}</td>
                <td><span class="text-slate-500">≈ {inr(r.billing_mode === 'fixed' && Number(r.plan_amount) > 0 ? Number(r.plan_amount) : svc.need * Number(r.client_rate))}</span> {canPay && svc.servedSoFar > 0 ? gen('invoice', svc.start, svc.left > 0 ? 'Bill days so far' : 'Create invoice') : null}</td></tr> : null}
              {svcInv.map((i: any) => <tr><td>{dmy(i.period_start)} – {dmy(i.period_end)}</td><td>{Number(i.days)}</td><td><a class="text-teal-700" href={`/m/invoices/${i.id}`}>{i.invoice_no}</a> {inr(i.amount)} <Badge v={i.status} /></td></tr>)}
              {!svcInv.length && !(svc && r.status === 'active') ? <tr><td colspan={3} class="text-slate-500">{tt('No invoices yet.')}</td></tr> : null}
            </tbody></table>
          </Card>) : bcycles.length ? (
          <Card title={`Client billing cycles (from ${dmy(billAnchor(r))} · bill due on day ${r.cycle_days + 1})`} cls="mt-4 overflow-x-auto">
            <table class="tbl w-full"><thead><tr><th>#</th><th>Billing period</th><th>Days with this duty</th><th>Client invoice</th></tr></thead><tbody>
              {bcycles.map((c) => {
                const fixed = r.billing_mode === 'fixed' && Number(r.plan_amount) > 0;
                const est = fixed ? Number(r.plan_amount) * Math.min(1, (diffDays(c.from, c.end) + 1) / r.cycle_days) : c.days * Number(r.client_rate);
                return <tr><td>{c.n}</td><td>{dmy(c.start)} – {dmy(c.end)}{c.from !== c.start ? <div class="text-[11px] text-slate-500">{tt('billed here from')} {dmy(c.from)}</div> : null} {c.start <= t && c.end >= t ? <span class="text-xs text-teal-700">(current)</span> : null}</td><td>{c.days}</td>
                  <td>{c.invoice ? <><a class="text-teal-700" href={`/m/invoices/${c.invoice.id}`}>{c.invoice.invoice_no}</a> {inr(c.invoice.amount)} <Badge v={c.invoice.status} /></> : <><span class="text-slate-500">≈ {inr(Math.round(est))}</span> {canPay ? gen('invoice', c.start, 'Create invoice') : null}</>}</td></tr>;
              })}
            </tbody></table>
          </Card>) : null}</>}
      </>
    );
  },
});
void maxDate;

/** Tentative attendance and money for the current cycle (duty page) */
function EstimateCard({ r, e, canSeeMoney }: { r: any; e: Awaited<ReturnType<typeof dutyEstimate>>; canSeeMoney: boolean }) {
  const Row = ({ l, a, b, strong }: { l: string; a: string; b: string; strong?: boolean }) => (
    <tr class={strong ? 'border-t font-semibold' : ''}><td class="py-0.5 text-slate-500">{l}</td><td class="py-0.5 text-right">{a}</td><td class="py-0.5 text-right">{b}</td></tr>);
  return (
    <div class="card p-4">
      <div class="flex items-start justify-between gap-2">
        <h2 class="font-semibold">{tt('Tentative — this cycle')}</h2>
        <span class="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700">{tt('estimate')}</span>
      </div>
      <div class="text-xs text-slate-500">{e.separate ? tt('Staff salary cycle') + ': ' : ''}{dmy(e.start)} – {dmy(e.end)} · {e.covered} {tt('days')}</div>
      {e.separate ? <div class="text-xs text-sky-700">{tt('Client billing cycle')}: {dmy(e.billStart)} – {dmy(e.billEnd)} · {e.clientDays} {tt('days with this duty so far')}</div> : null}
      <div class="mt-3 grid grid-cols-4 gap-1 text-center">
        {[['Present', e.present, 'text-emerald-700'], ['Half day', e.half, 'text-amber-700'], ['Leave', e.leave, 'text-slate-600'], ['Absent', e.absent, 'text-rose-600']].map(([l, v, c]) =>
          <div class="rounded-lg bg-slate-50 py-1.5"><div class={`text-lg font-bold ${c}`}>{v}</div><div class="text-[10px] text-slate-500">{tt(l as string)}</div></div>)}
      </div>
      <div class="mt-2 text-sm">{tt('Days worked so far')}: <b>{e.worked}</b>{e.remaining ? <> · {tt('expected by cycle end')}: <b>{e.projected}</b> <span class="text-xs text-slate-500">({e.remaining} {tt('days left, counted as present')})</span></> : null}</div>
      {canSeeMoney ? (
        <table class="mt-3 w-full text-sm">
          <thead><tr class="text-[11px] uppercase text-slate-400"><th></th><th class="text-right font-medium">{tt('So far')}</th><th class="text-right font-medium">{tt('Full cycle')}</th></tr></thead>
          <tbody>
            <Row l={e.fixed ? tt('From client (fixed plan)') : `${tt('From client')} · ${inr(r.client_rate)}/${tt('day')}`} a={inr(e.client.soFar)} b={inr(e.client.cycle)} />
            <Row l={`${tt('Staff pay')} · ${inr(r.staff_rate)}/${tt('day')}`} a={inr(e.staff.soFar)} b={inr(e.staff.cycle)} />
            {e.staff.advRecover > 0 ? <Row l={tt('Less advance to recover')} a="" b={`− ${inr(e.staff.advRecover)}`} /> : null}
            {e.staff.advRecover > 0 ? <Row l={tt('Staff take-home')} a="" b={inr(e.staff.net)} /> : null}
            <Row l={tt('Margin')} a={inr(e.client.soFar - e.staff.soFar)} b={inr(e.margin)} strong />
          </tbody>
        </table>) : null}
      {canSeeMoney ? (
        <dl class="mt-3 grid grid-cols-2 gap-x-3 gap-y-0.5 border-t pt-2 text-xs">
          <dt class="text-slate-500">{tt('Billed to client (all cycles)')}</dt><dd class="text-right">{inr(e.totals.billed)}</dd>
          <dt class="text-slate-500">{tt('Received from client')}</dt><dd class="text-right text-emerald-700">{inr(e.totals.received)}</dd>
          <dt class="text-slate-500">{tt('Client balance due')}</dt><dd class={`text-right ${e.totals.due > 0 ? 'font-semibold text-rose-600' : ''}`}>{inr(e.totals.due)}</dd>
          <dt class="text-slate-500">{tt('Staff salary made / paid')}</dt><dd class="text-right">{inr(e.totals.salaries)} / {inr(e.totals.salaryPaid)}</dd>
        </dl>) : null}
      <p class="mt-2 text-[11px] text-slate-400">{tt('Tentative: changes as attendance is marked. The real amounts are fixed when the invoice and salary are made at cycle end.')}</p>
    </div>
  );
}

/** Plan status on the duty page: repeats automatically, or stops on a date; stop / resume buttons */
async function PlanCard({ app, r }: { app: any; r: any }) {
  const td = today();
  const active = r.status === 'active';
  const [, curEnd, n] = cycleFor(r, r.start_date > td ? r.start_date : td);
  const stopper = r.stopped_by ? await app.db.value('SELECT name FROM users WHERE id = ?', r.stopped_by) : null;
  const canStop = active && app.can('care');
  return (
    <div class={`card p-4 ${active && r.auto_renew ? 'ring-1 ring-teal-200' : ''}`}>
      <div class="mb-2 flex items-center gap-2"><i data-lucide={r.auto_renew ? 'repeat' : 'calendar-x'} class="h-4 w-4 text-teal-700"></i><h2 class="font-semibold">{r.plan_name || 'Care plan'}</h2>
        {active ? <Badge v={r.auto_renew ? 'repeats monthly' : r.end_date ? 'stopping' : 'no auto-renew'} tone={r.auto_renew ? 'green' : 'amber'} /> : <Badge v={r.status} />}</div>
      <dl class="space-y-1 text-sm">
        {app.access.sees('money_rates') ? <div class="flex justify-between"><dt class="text-slate-500">Billing</dt><dd>{r.billing_mode === 'fixed' ? t('{amount} per {n} days', { amount: inr(r.plan_amount), n: r.cycle_days }) : t('{amount} per day worked', { amount: inr(r.client_rate) })}</dd></div> : null}
        {active ? <div class="flex justify-between"><dt class="text-slate-500">Current cycle</dt><dd>#{n} · {t('ends {d}', { d: dmy(curEnd) })}</dd></div> : null}
        {active ? <div class="flex justify-between"><dt class="text-slate-500">{r.auto_renew ? 'Next cycle' : 'Plan ends'}</dt><dd class="font-medium">{r.auto_renew ? t('starts {d} automatically', { d: dmy(addDays(curEnd, 1)) }) : r.end_date ? dmy(r.end_date) : 'open-ended'}</dd></div> : null}
        {!r.auto_renew && r.stop_reason ? <div class="text-xs text-slate-500">{t('Stopped by {name}', { name: stopper ?? '—' })}: {r.stop_reason}</div> : null}
      </dl>
      {canStop ? (r.auto_renew ? (
        <details class="mt-3 border-t pt-3"><summary class="cursor-pointer text-sm font-medium text-rose-700">Stop this plan</summary>
          <form method="post" action={`/duties/${r.id}/plan`} class="mt-2 space-y-2">
            <input name="reason" class="inp" placeholder="Reason (e.g. family moving, patient recovered)" required />
            <div class="flex flex-wrap gap-2">
              <button name="action" value="stop_cycle_end" class="btn btn-g">{t('Stop after this cycle ({d})', { d: dmy(curEnd) })}</button>
              <button name="action" value="stop_now" class="btn btn-d" data-confirm={t('Stop the plan today?')}>Stop today</button>
            </div>
          </form></details>
      ) : (
        <form method="post" action={`/duties/${r.id}/plan`} class="mt-3 border-t pt-3"><button name="action" value="resume" class="btn btn-p w-full"><i data-lucide="repeat"></i>Resume — repeat every cycle</button></form>
      )) : null}
    </div>
  );
}

/* ============================ INVOICES ============================ */
const serviceNames = (json: string | null) => { try { return (JSON.parse(json ?? '[]') as any[]).map((x) => `${x.name}${Number(x.qty) !== 1 ? ` × ${x.qty}` : ''}`).join(', ') || '—'; } catch { return '—'; } };
export const invoices = resource({
  slug: 'invoices', table: 'invoices', title: 'Client invoices', singular: 'Invoice', module: 'finance', alsoModules: ['care'], writeModule: 'finance',
  search: ['t.invoice_no', 'c.name', 'c.phone', 'c.client_code', 'c.patient_name', 's.name', 's.staff_code'], codeField: 'invoice_no', codeType: 'INV',
  select: `, c.name AS client_name, c.kind AS client_kind, c.client_code, c.phone AS client_phone, c.patient_name, c.location AS client_location,
    s.name AS staff_name, s.staff_code, s.legacy_id AS staff_old, s.phone AS staff_phone, d.duty_code, d.service_type AS duty_service`,
  joins: 'JOIN clients c ON c.id = t.client_id LEFT JOIN assignments d ON d.id = t.assignment_id LEFT JOIN staff_members s ON s.id = COALESCE(t.staff_member_id, d.staff_member_id)',
  fields: () => [
    F.select('client_id', 'Client', Opt.clients, { required: true }),
    F.date('period_start', 'Period from'),
    F.date('period_end', 'Period to'),
    F.number('days', 'Days'),
    F.number('rate', 'Rate per day (₹)'),
    F.number('amount', 'Amount (₹)', { required: true }),
    F.date('due_on', 'Due on'),
    F.select('status', 'Status', enumOptions(['draft', 'issued', 'partly_paid', 'paid', 'cancelled']), { required: true, default: 'issued' }),
    F.textarea('notes', 'Notes'),
  ],
  columns: [
    { key: 'invoice_no', label: 'Invoice', render: (r) => <><span class="whitespace-nowrap font-mono">{r.invoice_no}</span><div class="text-xs text-slate-500">{dmy(r.invoice_date ?? String(r.created_at).slice(0, 10))}</div></> },
    { key: 'client_name', label: 'Client details', render: (r) => <>{r.client_name}<div class="text-xs text-slate-500">{[r.client_code, r.client_phone].filter(Boolean).join(' · ')}</div>
      <div class="text-xs text-slate-500">{[r.patient_name ? `${tt('Patient')}: ${r.patient_name}` : null, r.client_location].filter(Boolean).join(' · ')}</div></> },
    { key: 'staff_name', label: 'Staff details', render: (r) => (r.staff_name ? <>{r.staff_name}<div class="text-xs text-slate-500">{[r.staff_code, r.staff_old ? `Old #${r.staff_old}` : null, r.staff_phone].filter(Boolean).join(' · ')}</div></> : '—') },
    { key: 'work', label: 'Work', render: (r) => (r.kind === 'service' ? <>{serviceNames(r.items_json)}</> : <>{tt(SERVICE_TYPES[r.duty_service] ?? 'Care service')}<div class="text-xs text-slate-500">{r.duty_code ?? ''}</div></>) },
    { key: 'period', label: 'Period of work', render: (r) => r.period_start ? <>{dmy(r.period_start)} – {dmy(r.period_end)}<div class="text-[11px] text-slate-500">{monthsDays(diffDays(r.period_start, r.period_end) + 1, tt)}</div></> : '—' },
    { key: 'amount', label: 'Amount', render: (r) => inr(r.amount) },
    { key: 'paid_amount', label: 'Paid', render: (r) => inr(r.paid_amount) },
    { key: 'balance', label: 'Balance', render: (r) => <span class={r.amount - r.paid_amount > 0 ? 'font-medium text-rose-600' : ''}>{inr(r.amount - r.paid_amount)}</span> },
    { key: 'due_on', label: 'Due', render: (r) => dmy(r.due_on) },
    { key: 'status', label: 'Status', render: (r) => <Badge v={r.status} /> },
  ],
  filters: { status: ['Status', enumOptions(['draft', 'issued', 'partly_paid', 'paid', 'cancelled'])] },
  where: (_a, q) => q.get('outstanding') ? { sql: `t.status IN ('issued','partly_paid')`, params: [] } : null,
  display: (r) => `${r.invoice_no}${r.client_name ? ' · ' + r.client_name : ''}`,
  actions: (_a, r) => [{ label: 'Invoice (print / PDF)', href: `/invoices/${r.id}/print`, blank: true }, ...(r.status !== 'draft' ? [{ label: 'Share / WhatsApp', href: '#share' }] : []),
    ...(r.kind === 'service' && !(Number(r.paid_amount) > 0) && r.status !== 'cancelled' ? [{ label: 'Edit services & rates', href: `/invoices/${r.id}/edit-service` }] : [])],
  panels: async (app, r) => {
    const payments = await app.db.all(`SELECT * FROM transactions WHERE link_type = 'invoice' AND link_id = ? ORDER BY date DESC`, r.id);
    const accounts = await Opt.accounts(app);
    const bal = r.amount - r.paid_amount;
    const cl = await app.db.find('clients', r.client_id);
    const ent = await app.db.find('entities', r.entity_id);
    const link = r.status !== 'draft' ? await invoiceLink(app, r, new URL(app.c!.req.url).origin) : null;
    return (
      <div class="grid gap-4 lg:grid-cols-2">
        {r.kind === 'service' && r.items_json ? (
          <Card title="Services" cls="overflow-x-auto lg:col-span-2">
            <table class="tbl w-full"><thead><tr><th>Service</th><th class="text-right">Qty</th><th class="text-right">Rate</th><th class="text-right">Amount</th></tr></thead><tbody>
              {(JSON.parse(r.items_json) as any[]).map((x) => <tr><td>{x.name}</td><td class="text-right">{x.qty}</td><td class="text-right">{inr(x.rate)}</td><td class="text-right">{inr(x.amount)}</td></tr>)}
              {Number(r.discount) > 0 ? <tr><td colspan={3} class="text-right">Discount</td><td class="text-right">− {inr(r.discount)}</td></tr> : null}
              <tr><td colspan={3} class="text-right font-semibold">Total</td><td class="text-right font-bold">{inr(r.amount)}</td></tr>
            </tbody></table>
          </Card>) : null}
        {link ? <div id="share" class="lg:col-span-2"><ShareBox url={link} wa={waNumber(cl?.phone)} email={cl?.email} title={`${ent.name} — Invoice ${r.invoice_no}`}
          text={`${ent.name} — Invoice ${r.invoice_no} for ${cl?.name ?? ''}${r.period_start ? ` (${dmy(r.period_start)} to ${dmy(r.period_end)})` : ''}: ${inr(r.amount)}${bal > 0 ? `, balance due ${inr(bal)}` : ' — paid'}. View / pay:`} /></div> : null}
        {bal > 0 && !['cancelled', 'draft'].includes(r.status) && (app.can('finance') || app.can('finance.entry')) ? (
          <form method="post" action={`/invoices/${r.id}/receive`} class="card space-y-3 p-4">
            <h2 class="font-semibold">Record payment received</h2>
            <div><label class="text-xs text-slate-500">Date</label><input type="date" name="date" value={today()} class="inp !w-auto" required /></div>
            <PayParts accounts={accounts} amount={bal} />
            <label class="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" name="allow_duplicate" value="1" /> Not a duplicate (override check)</label>
            <button class="btn btn-p">Save receipt (draft for approval)</button>
          </form>
        ) : null}
        <Card title="Payments against this invoice" cls="overflow-x-auto">
          <table class="tbl w-full"><tbody>
            {payments.length ? payments.map((p) => <tr><td><a class="text-teal-700" href={`/m/transactions/${p.id}`}>{p.voucher_no}</a></td><td>{dmy(p.date)}</td><td>{inr(p.amount)}</td><td><Badge v={p.status} /></td></tr>) : <Empty text="No payments recorded." />}
          </tbody></table>
        </Card>
      </div>
    );
  },
});

/* ============================ REVIEWS ============================ */
export const reviews = resource({
  slug: 'reviews', table: 'client_reviews', title: 'Reviews & complaints', singular: 'Review', module: 'care', orderBy: 't.reviewed_on DESC', hasCreatedBy: true,
  search: ['c.name', 'c.phone', 'c.patient_name', 's.name', 's.phone', 't.comments'],
  select: ', c.name AS client_name, s.name AS staff_name', joins: 'JOIN clients c ON c.id = t.client_id LEFT JOIN staff_members s ON s.id = t.staff_member_id',
  fields: () => [
    F.select('client_id', 'Client', Opt.clients, { required: true }),
    F.select('staff_member_id', 'Staff reviewed', Opt.allStaff),
    F.select('assignment_id', 'Duty', Opt.duties),
    F.select('review_type', 'Type', { monthly: 'Monthly review', six_month: 'Six-month assessment', exit: 'Final review after exit', complaint: 'Complaint' }, { required: true, default: 'monthly' }),
    F.date('reviewed_on', 'Date', { required: true, default: today() }),
    F.number('client_score', 'Client score (out of 80)', { integer: true, max: 80 }),
    F.number('office_score', 'Office score (out of 20)', { integer: true, max: 20 }),
    F.select('status', 'Status', { closed: 'Closed', open: 'Open — action needed' }, { required: true, default: 'closed' }),
    F.textarea('comments', 'Comments / complaint details'),
    F.number('care_score', 'Patient care (1–5 ★)', { integer: true, min: 1, max: 5 }),
    F.number('punctuality_score', 'Punctuality (1–5 ★)', { integer: true, min: 1, max: 5 }),
    F.number('behaviour_score', 'Behaviour (1–5 ★)', { integer: true, min: 1, max: 5 }),
    F.number('hygiene_score', 'Hygiene (1–5 ★)', { integer: true, min: 1, max: 5 }),
    F.number('communication_score', 'Communication (1–5 ★)', { integer: true, min: 1, max: 5 }),
    F.textarea('suggestions', 'Suggestions'),
  ],
  panels: async (app, r) => {
    const by = r.resolved_by ? await app.db.value<string>('SELECT name FROM users WHERE id = ?', r.resolved_by) : null;
    return (
      <Card title="Follow-up / resolution" icon="check-check">
        <div class="space-y-2 p-4 text-sm">
          {r.source === 'feedback_link' ? <div class="text-slate-500">Given by the client through the monthly feedback link.</div> : null}
          {r.resolution ? <div class="rounded-lg bg-emerald-50 p-3 text-emerald-800">✓ {r.resolution}<div class="text-xs">{by} · {dmy(r.resolved_at, true)}</div></div> : null}
          {r.status === 'open' ? <form method="post" action={`/reviews/${r.id}/resolve`} class="space-y-2"><textarea name="resolution" rows={3} required maxlength={1000} class="inp" placeholder="What was done — talked to the nurse, supervisor visit, staff replaced…"></textarea><button class="btn btn-p">Mark resolved</button></form> : null}
          {r.staff_member_id && r.status === 'open' && r.assignment_id ? <a class="text-teal-700" href={`/m/duties/${r.assignment_id}`}>Open the duty to replace the staff →</a> : null}
        </div>
      </Card>
    );
  },
  columns: [
    { key: 'reviewed_on', label: 'Date', render: (r) => dmy(r.reviewed_on) },
    { key: 'review_type', label: 'Type', render: (r) => label(r.review_type) },
    { key: 'client_name', label: 'Client' },
    { key: 'staff_name', label: 'Staff' },
    { key: 'total', label: 'Score /100', render: (r) => { if (r.client_score == null) return '—'; const t = Number(r.client_score) + Number(r.office_score ?? 0); return <b class={t < 60 ? 'text-rose-600' : 'text-emerald-700'}>{t}</b>; } },
    { key: 'status', label: 'Status', render: (r) => <Badge v={r.status} /> },
  ],
  filters: { review_type: ['Type', enumOptions(['monthly', 'six_month', 'exit', 'complaint'])], status: ['Status', enumOptions(['open', 'closed'])] },
  display: (r) => `${label(r.review_type)}${r.client_name ? ' · ' + r.client_name : ''}`,
});
