// Checklist part 2: message outbox, client statement, monthly client feedback, recruitment pipeline,
// referral incentives, performance bonus, skills assessments, and the daily job that drives the reminders.
import { t } from '../i18n';
import type { App } from '../lib/app';
import { UserError } from '../lib/app';
import { addDays, dmy, inr, phone10, randomToken, round2, today } from '../lib/util';

export const REFERRAL_AMOUNT = 1000;      // ₹ per referred nurse who qualifies
export const REFERRAL_DAYS = 90;          // the referred nurse must have this many present days
export const BONUS_DAYS = 90;             // performance bonus: present days in the last three months
export const FEEDBACK_REMIND_DAYS = 5;    // remind a client this many days after the request
export const LOW_RATING = 3;              // average below this (or any score of 1–2) alerts the supervisor and management
export const SKILLS_EVERY_MONTHS = 6;

// Message links are stored relative (/f/…); the outbox page adds the site address.

/* ============================ message outbox ============================ */
export async function queueMessage(app: App, m: { entity_id: number | null; branch_id?: number | null; kind: string; to_name?: string | null; to_phone?: string | null; to_email?: string | null; body: string; link?: string | null; ref_type?: string; ref_id?: number; dedupe_key: string }) {
  if (!phone10(m.to_phone) && !m.to_email) return false;
  await app.db.run(`INSERT OR IGNORE INTO messages (entity_id, branch_id, kind, to_name, to_phone, to_email, body, link, ref_type, ref_id, dedupe_key) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    m.entity_id, m.branch_id ?? null, m.kind, m.to_name ?? null, phone10(m.to_phone) || null, m.to_email ?? null, m.body, m.link ?? null, m.ref_type ?? null, m.ref_id ?? null, m.dedupe_key);
  return true;
}

/* ============================ client statement ============================ */
export async function clientStatement(app: App, clientId: number) {
  const [inv, rec, adv] = await Promise.all([
    app.db.all<any>(`SELECT * FROM invoices WHERE client_id = ? AND status NOT IN ('draft','cancelled') ORDER BY COALESCE(invoice_date, created_at) DESC`, clientId),
    app.db.all<any>(`SELECT * FROM transactions WHERE party_type = 'client' AND party_id = ? AND direction = 'in' AND status IN ('draft','approved') ORDER BY date DESC, id DESC`, clientId),
    app.db.value<number>(`SELECT COALESCE(SUM(amount), 0) FROM transactions WHERE party_type = 'client' AND party_id = ? AND direction = 'in' AND status = 'approved' AND (link_type IS NULL OR link_type = '')`, clientId),
  ]);
  const total = round2(inv.reduce((a, x) => a + Number(x.amount), 0));
  const received = round2(inv.reduce((a, x) => a + Number(x.paid_amount), 0));
  const advance = round2(Number(adv ?? 0));
  const outstanding = round2(Math.max(0, total - received - advance));
  const pending = round2(rec.filter((x) => x.status === 'draft').reduce((a, x) => a + Number(x.amount), 0));
  return { invoices: inv, receipts: rec, total, received, advance, outstanding, pending };
}

export async function statementLink(app: App, client: any, origin: string) {
  let tk = client.statement_token;
  if (!tk) { tk = randomToken(18); await app.db.run('UPDATE clients SET statement_token = ? WHERE id = ? AND statement_token IS NULL', tk, client.id); tk = await app.db.value('SELECT statement_token FROM clients WHERE id = ?', client.id); }
  return `${origin}/s/${tk}`;
}

/* ============================ monthly client feedback ============================ */
export const CRITERIA: [string, string, string][] = [
  ['care_score', 'Patient care', 'രോഗീപരിചരണം'], ['punctuality_score', 'Punctuality', 'സമയനിഷ്ഠ'], ['behaviour_score', 'Behaviour', 'പെരുമാറ്റം'],
  ['hygiene_score', 'Hygiene', 'ശുചിത്വം'], ['communication_score', 'Communication', 'ആശയവിനിമയം'],
];

/** One request per running duty per month (duty running at least 14 days). Queued as a WhatsApp/email message. */
export async function monthlyFeedback(app: App, period = today().slice(0, 7)) {
  const duties = await app.db.all<any>(`SELECT a.*, c.name AS client_name, c.phone, c.email, s.name AS staff_name FROM assignments a JOIN clients c ON c.id = a.client_id JOIN staff_members s ON s.id = a.staff_member_id
    WHERE a.status = 'active' AND a.start_date <= ? AND NOT EXISTS (SELECT 1 FROM feedback_requests f WHERE f.assignment_id = a.id AND f.period = ?)`, addDays(today(), -14), period);
  let n = 0;
  for (const d of duties) {
    const token = randomToken(18);
    const id = await app.insert('feedback_requests', { entity_id: d.entity_id, branch_id: d.branch_id, client_id: d.client_id, assignment_id: d.id, staff_member_id: d.staff_member_id, period, token });
    const ent = await app.db.find('entities', d.entity_id);
    await queueMessage(app, { entity_id: d.entity_id, branch_id: d.branch_id, kind: 'feedback', to_name: d.client_name, to_phone: d.phone, to_email: d.email, ref_type: 'feedback', ref_id: id, dedupe_key: `fb-${id}`,
      body: `Dear ${d.client_name}, ${ent.name} would like your feedback on ${d.staff_name}'s care this month. It takes one minute:`, link: `/f/${token}` });
    n++;
  }
  return n;
}

export async function feedbackReminders(app: App) {
  const due = await app.db.all<any>(`SELECT f.*, c.name AS client_name, c.phone, c.email, s.name AS staff_name FROM feedback_requests f JOIN clients c ON c.id = f.client_id JOIN staff_members s ON s.id = f.staff_member_id
    WHERE f.status = 'pending' AND f.reminded_at IS NULL AND f.created_at <= ?`, addDays(today(), -FEEDBACK_REMIND_DAYS));
  for (const f of due) {
    await queueMessage(app, { entity_id: f.entity_id, branch_id: f.branch_id, kind: 'feedback_reminder', to_name: f.client_name, to_phone: f.phone, to_email: f.email, ref_type: 'feedback', ref_id: f.id, dedupe_key: `fbr-${f.id}`,
      body: `Reminder: we would value your feedback on ${f.staff_name}'s care.`, link: `/f/${f.token}` });
    await app.db.run('UPDATE feedback_requests SET reminded_at = ? WHERE id = ?', app.now(), f.id);
  }
  // requests older than 45 days expire
  await app.db.run(`UPDATE feedback_requests SET status = 'expired' WHERE status = 'pending' AND created_at < ?`, addDays(today(), -45));
  return due.length;
}

export async function submitFeedback(app: App, req: any, f: FormData) {
  if (req.status !== 'pending') throw new UserError('This feedback has already been sent. Thank you.');
  const scores: Record<string, number> = {};
  for (const [k, l] of CRITERIA) {
    const v = Number(f.get(k));
    if (!Number.isInteger(v) || v < 1 || v > 5) throw new UserError(t('Please give stars for {what}.', { what: t(l) }));
    scores[k] = v;
  }
  const avg = round2(Object.values(scores).reduce((a, b) => a + b, 0) / CRITERIA.length);
  const complaint = String(f.get('complaint') ?? '').trim().slice(0, 1500) || null;
  const suggestions = String(f.get('suggestions') ?? '').trim().slice(0, 1500) || null;
  const low = avg < LOW_RATING || Object.values(scores).some((v) => v <= 2);
  // claim the request first, so a double tap or two open tabs can never save two reviews
  const claim = await app.db.run(`UPDATE feedback_requests SET status = 'answered', answered_at = ? WHERE id = ? AND status = 'pending'`, app.now(), req.id);
  if (!claim.meta?.changes) throw new UserError('This feedback has already been sent. Thank you.');
  const rid = await app.insert('client_reviews', {
    entity_id: req.entity_id, branch_id: req.branch_id, assignment_id: req.assignment_id, client_id: req.client_id, staff_member_id: req.staff_member_id,
    review_type: complaint ? 'complaint' : 'monthly', client_score: Math.round(avg * 16), /* office scale: client /80 + office /20 */ comments: complaint, suggestions, source: 'feedback_link',
    status: complaint || low ? 'open' : 'closed', reviewed_on: today(), ...scores,
  });
  await app.db.run(`UPDATE feedback_requests SET review_id = ? WHERE id = ?`, rid, req.id);
  if (low || complaint) {
    const s = await app.db.find('staff_members', req.staff_member_id), c = await app.db.find('clients', req.client_id);
    await app.alert('low_rating', `${low ? `Low rating ${avg}/5` : 'Complaint'} from ${c?.name} about ${s?.name}`, { level: 'critical', entity_id: req.entity_id, branch_id: req.branch_id, url: `/m/reviews/${rid}`, dedupe_key: `lowr-${rid}` });
  }
  return { avg, rid };
}

/* ============================ recruitment ============================ */
export const STAGES: Record<string, string> = {
  applied: 'Applied', screening: 'Screening', interview: 'Interview', verification: 'Verification', hold: 'On hold', training: 'Training required', approved: 'Approved', rejected: 'Rejected',
};
export const SCREENING: [string, string, string[]][] = [
  ['qualification', 'Highest nursing / care qualification', ['GNM', 'ANM', 'BSc Nursing', 'GDA / Care giver course', 'No formal course']],
  ['experience', 'Home-care experience', ['None', 'Less than 1 year', '1–3 years', 'More than 3 years']],
  ['live_in', 'Can you do 24-hour live-in duty?', ['Yes', 'No', 'Sometimes']],
  ['tasks', 'Comfortable with injections, Ryles tube or catheter care?', ['Yes', 'Some of them', 'No']],
  ['start', 'When can you start?', ['Immediately', 'Within a week', 'Within a month']],
  ['travel', 'Can you work outside your district?', ['Yes', 'No']],
];

export async function setStage(app: App, st: any, stage: string, note?: string | null) {
  if (!(stage in STAGES)) throw new UserError('Unknown stage.');
  const upd: Record<string, any> = { recruit_stage: stage };
  if (stage === 'approved') {
    if (st.approval !== 'approved') Object.assign(upd, { approval: 'approved', status: 'available', approved_by: app.user!.id, approved_at: app.now() });
  } else if (stage === 'rejected') {
    Object.assign(upd, { approval: 'rejected', status: 'inactive' });
    if (st.user_id) { await app.db.run('UPDATE users SET is_active = 0 WHERE id = ?', st.user_id); await app.db.run('DELETE FROM sessions WHERE user_id = ?', st.user_id); }
  } else if (st.approval !== 'approved') upd.approval = 'pending';
  if (note) upd.notes = [st.notes, `${STAGES[stage]}: ${note}`].filter(Boolean).join('\n');
  await app.patch('staff_members', st.id, upd, st);
  if (stage === 'training') await referToAcademy(app, st);
  const msg: Record<string, string> = {
    approved: 'Your registration is approved. Please read and accept the staff agreement in the app to start taking duties.',
    hold: 'Your application is on hold for now. The office will contact you.', training: 'The office recommends a short training course at DearCare Academy before duties. They will contact you.',
    rejected: 'Your application was not accepted this time.', interview: 'Your interview is being arranged. Check the app for the date and time.',
  };
  if (st.user_id && msg[stage]) await app.alert('recruitment', msg[stage], { user_id: st.user_id, entity_id: st.entity_id, url: stage === 'approved' ? '/me/agreement' : '/field', level: 'info' });
}

async function referToAcademy(app: App, st: any) {
  const dca = await app.db.first<any>(`SELECT e.id, (SELECT id FROM branches b WHERE b.entity_id = e.id ORDER BY id LIMIT 1) AS branch_id FROM entities e WHERE e.kind = 'academy' AND e.active = 1 ORDER BY e.id LIMIT 1`);
  if (!dca || await app.db.value(`SELECT id FROM enquiries WHERE entity_id = ? AND phone = ? AND interest = 'academy_course'`, dca.id, st.phone)) return;
  await app.insert('enquiries', { entity_id: dca.id, branch_id: dca.branch_id, enquiry_code: await app.nextCode(dca.id, 'EQ'), name: st.name, phone: st.phone, location: st.home_area ?? null,
    interest: 'academy_course', source: 'staff_referral', status: 'new', follow_up_on: today(), notes: `Referred from staff recruitment (${st.staff_code}): training required before duties.`, created_by: app.user!.id });
  await app.alert('academy_referral', `Recruitment referred ${st.name} for training`, { entity_id: dca.id, url: '/m/enquiries?status=new', dedupe_key: `acr-${st.id}` });
}

export async function scheduleInterview(app: App, st: any, at: string, mode: string, link: string | null) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(at)) throw new UserError('Choose the interview date and time.');
  if (!['phone', 'video', 'office'].includes(mode)) throw new UserError('Choose phone, video or office.');
  if (mode === 'video' && !link) throw new UserError('Paste the video call link (Google Meet / WhatsApp video).');
  await app.patch('staff_members', st.id, { interview_at: at.replace('T', ' '), interview_mode: mode, interview_link: link, recruit_stage: 'interview' }, st);
  const when = `${dmy(at.slice(0, 10))} at ${at.slice(11, 16)}`;
  const text = `Interview ${mode === 'phone' ? 'by phone' : mode === 'video' ? 'by video call' : 'at the office'} on ${when}.${link ? ` Link: ${link}` : ''}`;
  if (st.user_id) await app.alert('recruitment', text, { user_id: st.user_id, entity_id: st.entity_id, url: '/field', level: 'info' });
  await queueMessage(app, { entity_id: st.entity_id, branch_id: st.branch_id, kind: 'interview', to_name: st.name, to_phone: st.phone, body: `Hello ${st.name}, ${text}`, link, ref_type: 'staff', ref_id: st.id, dedupe_key: `int-${st.id}-${at}` });
}

/* ============================ referral & performance ============================ */
/** Daily: referral becomes eligible when the referred nurse has REFERRAL_DAYS present days */
export async function referralCheck(app: App) {
  const rows = await app.db.all<any>(`SELECT i.*, (SELECT COUNT(*) FROM attendances t WHERE t.staff_member_id = i.referred_staff_id AND t.status IN ('present','half_day')) AS days
    FROM incentives i WHERE i.kind = 'referral' AND i.status = 'tracking'`);
  for (const r of rows) if (Number(r.days) >= REFERRAL_DAYS) {
    await app.db.run(`UPDATE incentives SET status = 'eligible', eligible_on = ?, updated_at = ? WHERE id = ?`, today(), app.now(), r.id);
    await app.alert('incentive', `Referral incentive ${inr(r.amount)} is now eligible — approve in Performance`, { entity_id: r.entity_id, branch_id: r.branch_id, url: '/performance', dedupe_key: `refel-${r.id}` });
  }
}

/** Link a new nurse to the staff member who referred them (by mobile number) */
export async function trackReferral(app: App, newStaff: any, referrerPhone: string | null) {
  const ph = phone10(referrerPhone);
  if (!ph) return;
  const ref = await app.db.first<any>(`SELECT * FROM staff_members WHERE phone = ? AND entity_id = ? AND id != ? AND approval = 'approved'`, ph, newStaff.entity_id, newStaff.id);
  if (!ref) return;
  await app.db.run(`UPDATE staff_members SET referred_by_staff_id = ?, source = CASE WHEN source IS NULL OR source = 'website' THEN 'referral' ELSE source END WHERE id = ?`, ref.id, newStaff.id);
  await app.db.run(`INSERT OR IGNORE INTO incentives (entity_id, branch_id, staff_member_id, kind, referred_staff_id, amount, status, notes) VALUES (?,?,?,?,?,?,?,?)`,
    newStaff.entity_id, ref.branch_id, ref.id, 'referral', newStaff.id, REFERRAL_AMOUNT, 'tracking', `Referred ${newStaff.name}; eligible after ${REFERRAL_DAYS} present days`);
}

/** Staff who qualify for the three-month performance bonus (present days, rating, no open complaints) */
export async function bonusCandidates(app: App) {
  const s = app.access.scope('s');
  const from = addDays(today(), -91);
  return app.db.all<any>(`SELECT s.id, s.name, s.staff_code, s.branch_id, s.entity_id,
      (SELECT COUNT(*) FROM attendances t WHERE t.staff_member_id = s.id AND t.date >= ? AND t.status IN ('present','half_day')) AS days,
      (SELECT ROUND(AVG(client_score) / 16.0, 1) FROM client_reviews r WHERE r.staff_member_id = s.id AND r.reviewed_on >= ? AND r.client_score IS NOT NULL) AS rating,
      (SELECT COUNT(*) FROM client_reviews r WHERE r.staff_member_id = s.id AND r.review_type = 'complaint' AND r.reviewed_on >= ?) AS complaints,
      (SELECT id FROM incentives i WHERE i.staff_member_id = s.id AND i.kind = 'performance_bonus' AND i.period = ?) AS awarded
    FROM staff_members s WHERE s.approval = 'approved' AND s.staff_type = 'nurse' AND ${s.sql} ORDER BY s.name`, from, from, from, quarter(), ...s.params)
    .then((rows) => rows.filter((r) => Number(r.days) >= BONUS_DAYS - 10));
}
export const quarter = (d = today()) => `${d.slice(0, 4)}-Q${Math.floor((Number(d.slice(5, 7)) - 1) / 3) + 1}`;

/* ============================ daily job ============================ */
export async function peopleDaily(app: App) {
  const out: string[] = [];
  if (today().slice(8) === '01') out.push(`${await monthlyFeedback(app)} feedback requests`);
  out.push(`${await feedbackReminders(app)} feedback reminders`);
  // client payment reminders: invoices due tomorrow, or overdue by 3 / 10 days
  const inv = await app.db.all<any>(`SELECT i.*, c.name AS client_name, c.phone, c.email FROM invoices i JOIN clients c ON c.id = i.client_id
    WHERE i.status IN ('issued','partly_paid') AND i.amount > i.paid_amount AND i.due_on IN (?, ?, ?)`, addDays(today(), 1), addDays(today(), -3), addDays(today(), -10));
  for (const i of inv) {
    const ent = await app.db.find('entities', i.entity_id);
    let tk = i.share_token; if (!tk) { tk = randomToken(18); await app.db.run('UPDATE invoices SET share_token = ? WHERE id = ?', tk, i.id); }
    await queueMessage(app, { entity_id: i.entity_id, branch_id: i.branch_id, kind: 'payment_reminder', to_name: i.client_name, to_phone: i.phone, to_email: i.email, ref_type: 'invoice', ref_id: i.id, dedupe_key: `pay-${i.id}-${i.due_on}-${today()}`,
      body: `Dear ${i.client_name}, ${ent.name} invoice ${i.invoice_no}: balance ${inr(Number(i.amount) - Number(i.paid_amount))} ${i.due_on > today() ? `is due on ${dmy(i.due_on)}` : `was due on ${dmy(i.due_on)}`}. View / pay:`, link: `/i/${tk}` });
  }
  out.push(`${inv.length} payment reminders`);
  // interviews tomorrow
  const ints = await app.db.all<any>(`SELECT * FROM staff_members WHERE recruit_stage = 'interview' AND substr(interview_at, 1, 10) = ?`, addDays(today(), 1));
  for (const s of ints) await queueMessage(app, { entity_id: s.entity_id, branch_id: s.branch_id, kind: 'interview', to_name: s.name, to_phone: s.phone, ref_type: 'staff', ref_id: s.id, dedupe_key: `intr-${s.id}-${s.interview_at}`,
    body: `Reminder: your interview is tomorrow at ${String(s.interview_at).slice(11, 16)} (${s.interview_mode}).`, link: s.interview_link });
  // approved but agreement not accepted for 3+ days → joining reminder
  const join = await app.db.all<any>(`SELECT * FROM staff_members WHERE recruit_stage = 'approved' AND agreement_accepted_at IS NULL AND approved_at <= ?`, addDays(today(), -3));
  for (const s of join) await queueMessage(app, { entity_id: s.entity_id, branch_id: s.branch_id, kind: 'joining', to_name: s.name, to_phone: s.phone, ref_type: 'staff', ref_id: s.id, dedupe_key: `join-${s.id}`,
    body: `Hello ${s.name}, your registration is approved. Open the app and accept the staff agreement to confirm joining:`, link: `/me/agreement` });
  // documents expiring in 30 days: tell the staff member too
  const docs = await app.db.all<any>(`SELECT d.*, s.user_id, s.name, s.phone FROM staff_documents d JOIN staff_members s ON s.id = d.staff_member_id WHERE d.expires_on = ? AND d.status = 'valid'`, addDays(today(), 30));
  for (const d of docs) if (d.user_id) await app.alert('document', `Your ${String(d.doc_type).replace(/_/g, ' ')} expires on ${dmy(d.expires_on)}. Upload the renewed one in My profile.`, { user_id: d.user_id, entity_id: d.entity_id, url: '/me', dedupe_key: `sdocx-${d.id}` });
  // salary reminders: staff told in the app (and a message queued) the day before their salary is due
  const sal = await app.db.all<any>(`SELECT x.*, s.user_id, s.phone FROM salaries x JOIN staff_members s ON s.id = x.payee_id WHERE x.payee_type = 'staff' AND x.status IN ('draft','approved') AND x.due_on = ?`, addDays(today(), 1));
  for (const x of sal) {
    if (x.user_id) await app.alert('salary', `Your salary of ${inr(x.net)} for ${dmy(x.period_start)} – ${dmy(x.period_end)} is due tomorrow.`, { user_id: x.user_id, entity_id: x.entity_id, url: '/me/pay', dedupe_key: `salrem-${x.id}` });
    await queueMessage(app, { entity_id: x.entity_id, branch_id: x.branch_id, kind: 'salary', to_name: x.payee_name, to_phone: x.phone, ref_type: 'salary', ref_id: x.id, dedupe_key: `salmsg-${x.id}`,
      body: `Hello ${x.payee_name}, your salary of ${inr(x.net)} (${dmy(x.period_start)} – ${dmy(x.period_end)}) is due on ${dmy(x.due_on)}. Details in the app:`, link: '/me/pay' });
  }
  // six-monthly skills assessment due
  const dueSk = await app.db.all<any>(`SELECT s.id, s.name, s.entity_id, s.branch_id FROM staff_members s WHERE s.approval = 'approved' AND s.status != 'inactive'
    AND COALESCE((SELECT MAX(next_due) FROM staff_assessments a WHERE a.staff_member_id = s.id AND a.kind = 'skills'), date(COALESCE(s.approved_at, s.created_at), '+6 months')) = ?`, today());
  for (const s of dueSk) await app.alert('assessment', `Six-monthly skills assessment due: ${s.name}`, { entity_id: s.entity_id, branch_id: s.branch_id, url: `/performance/assess/${s.id}`, dedupe_key: `skill-${s.id}-${today()}` });
  await referralCheck(app);
  return out.join(' · ');
}
