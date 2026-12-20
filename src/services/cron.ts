import { autoPresent } from './autopresent';
// Daily jobs run by Cloudflare Cron Triggers (see wrangler.toml [triggers]).
import type { App } from '../lib/app';
import { SALARY_REMINDER_DAYS, TRACKING } from '../lib/config';
import { addDays, diffDays, dmy, inr, nowUtc, today } from '../lib/util';
import { cycleFor } from './payroll';
import { runPlans } from './plans';
import { resumeDue } from './pause';
import { collectReminders } from './collect';
import { documentAlerts } from './documents';
import { peopleDaily } from './people';
import { runBackup, syncFiles } from './backup';

/** 07:30 IST — salary-cycle, review, follow-up and fee reminders */
export async function reminders(app: App) {
  const t = today();
  let n = 0;
  const duties = await app.db.all(
    `SELECT a.*, s.name AS staff_name, c.name AS client_name FROM assignments a JOIN staff_members s ON s.id = a.staff_member_id JOIN clients c ON c.id = a.client_id WHERE a.status = 'active'`,
  );
  for (const a of duties) {
    const [, end, cycle] = cycleFor(a, t);
    const left = diffDays(t, end);
    if (SALARY_REMINDER_DAYS.includes(left)) {
      n += +(await app.alert('cycle_due', `Cycle ${cycle} of ${a.duty_code} ends in ${left} days — ${a.staff_name} at ${a.client_name}`, {
        level: left <= 3 ? 'warning' : 'info', entity_id: a.entity_id, branch_id: a.branch_id, url: `/m/duties/${a.id}`,
        body: `Collect the client payment and prepare the salary for ${dmy(addDays(end, 1))}.`, dedupe_key: `cycle-${a.id}-${cycle}-${left}`,
      }));
    }
    const days = diffDays(a.start_date, t);
    if (days > 0 && days % 30 === 0) {
      const six = days % 180 === 0;
      n += +(await app.alert('review_due', `${six ? 'Six-month assessment' : 'Monthly review'} due: ${a.client_name}`, {
        entity_id: a.entity_id, branch_id: a.branch_id, dedupe_key: `review-${a.id}-${days}`,
        url: `/m/reviews/new?client_id=${a.client_id}&staff_member_id=${a.staff_member_id}&assignment_id=${a.id}&review_type=${six ? 'six_month' : 'monthly'}`,
      }));
    }
  }
  for (const e of await app.db.all(`SELECT * FROM enquiries WHERE is_test = 0 AND follow_up_on = ? AND status NOT IN ('converted','lost')`, t)) {
    n += +(await app.alert('follow_up', `Follow up ${e.name} (${e.phone}) today`, { user_id: e.assigned_to, entity_id: e.entity_id, branch_id: e.branch_id, url: `/m/enquiries/${e.id}`, dedupe_key: `fu-${e.id}-${t}` }));
  }
  const fees = await app.db.all(
    `SELECT i.*, a.entity_id, a.branch_id, a.id AS adm_id, s.name AS student_name FROM fee_installments i JOIN admissions a ON a.id = i.admission_id JOIN students s ON s.id = a.student_id
     WHERE i.status IN ('due','partly_paid') AND i.source = 'direct' AND i.due_on <= ?`, addDays(t, 3),
  );
  for (const i of fees) {
    const over = i.due_on < t;
    n += +(await app.alert('fee_due', `${over ? 'Overdue fee' : 'Fee due soon'}: ${i.student_name} · ${inr(i.amount - i.paid)}`, {
      level: over ? 'warning' : 'info', entity_id: i.entity_id, branch_id: i.branch_id, url: `/m/admissions/${i.adm_id}`,
      dedupe_key: `fee-${i.id}-${over ? 'over-' + t.slice(0, 7) : 'soon'}`,
    }));
  }
  return `${n} alert(s) raised`;
}

/** 10:30 IST — day-shift staff who have not checked in */
export async function missedCheckins(app: App) {
  const t = today();
  const rows = await app.db.all(
    `SELECT a.*, s.name AS staff_name FROM assignments a JOIN staff_members s ON s.id = a.staff_member_id
     WHERE a.status = 'active' AND a.shift IN ('day_12h','hourly') AND a.start_date <= ? AND NOT EXISTS (SELECT 1 FROM attendances x WHERE x.assignment_id = a.id AND x.date = ?)`, t, t,
  );
  for (const a of rows) {
    await app.alert('no_checkin', `${a.staff_name} has not checked in for ${a.duty_code}`, { level: 'warning', entity_id: a.entity_id, branch_id: a.branch_id, url: `/m/duties/${a.id}`, dedupe_key: `nci-${a.id}-${t}` });
  }
  return `${rows.length} missing check-in(s)`;
}

/** 08:00 IST — owner's daily summary */
export async function dailySummary(app: App) {
  // one summary per business: Tata, DearCare Services and DearCare Academy keep separate books
  const y = addDays(today(), -1);
  const out: string[] = [];
  const owners = await app.db.all(`SELECT id FROM users WHERE role = 'owner' AND is_active = 1`);
  for (const e of await app.db.all(`SELECT * FROM entities ORDER BY id`)) {
    const money = await app.db.first<{ i: number; o: number }>(
      `SELECT COALESCE(SUM(CASE WHEN direction='in' THEN amount END),0) AS i, COALESCE(SUM(CASE WHEN direction='out' THEN amount END),0) AS o FROM transactions WHERE entity_id = ? AND status='approved' AND date = ?`, e.id, y,
    );
    const ops = e.kind === 'academy'
      ? `Students in training: ${await app.db.value(`SELECT COUNT(*) FROM admissions WHERE entity_id = ? AND status = 'active'`, e.id)}`
      : `Active duties: ${await app.db.value(`SELECT COUNT(*) FROM assignments WHERE entity_id = ? AND status = 'active'`, e.id)}`;
    const body = [
      `Enquiries: ${await app.db.value(`SELECT COUNT(*) FROM enquiries WHERE entity_id = ? AND is_test = 0 AND date(created_at) = ?`, e.id, y)}`, ops,
      `Received: ${inr(money?.i)}`, `Paid: ${inr(money?.o)}`,
      `Drafts waiting approval: ${await app.db.value(`SELECT COUNT(*) FROM transactions WHERE entity_id = ? AND status = 'draft'`, e.id)}`,
      `Salaries due this week: ${inr(await app.db.value(`SELECT COALESCE(SUM(net),0) FROM salaries WHERE entity_id = ? AND status IN ('draft','approved') AND due_on <= ?`, e.id, addDays(today(), 7)))}`,
    ].join(' · ');
    for (const o of owners) {
      await app.alert('daily_summary', `${e.name} — daily summary for ${dmy(y)}`, { user_id: o.id, entity_id: e.id, body, url: '/', dedupe_key: `sum-${o.id}-${e.id}-${y}` });
    }
    out.push(`${e.code}: ${body}`);
  }
  return out.join(' | ');
}

/** 02:15 IST — clean-up */
export async function prune(app: App) {
  const cutoff = nowUtc(new Date(Date.now() - TRACKING.keepDays * 86400_000));
  const r = await app.db.run('DELETE FROM location_pings WHERE recorded_at < ?', cutoff);
  await app.db.run('UPDATE users SET sharing_location = 0 WHERE sharing_location = 1 AND last_seen_at < ?', nowUtc(new Date(Date.now() - 2 * 3600_000)));
  await app.db.run('DELETE FROM alerts WHERE read_at IS NOT NULL AND created_at < ?', nowUtc(new Date(Date.now() - 120 * 86400_000)));
  await app.db.run('DELETE FROM sessions WHERE expires_at < ?', nowUtc());
  // uploads of imports that were never finished (kept 2 days so they can be resumed)
  const old = Date.now() - 2 * 86400_000;
  let cursor: string | undefined;
  do {
    const l = await app.env.FILES.list({ prefix: 'imports/', cursor });
    for (const o of l.objects) if (o.uploaded.getTime() < old) await app.env.FILES.delete(o.key);
    cursor = l.truncated ? l.cursor : undefined;
  } while (cursor);
  return `pruned ${r.meta.changes ?? 0} old location point(s)`;
}

export async function runCron(app: App, cron: string) {
  switch (cron) {
    case '0 2 * * *': return [`${await autoPresent(app, { force: true })} day(s) auto-marked present`, await runPlans(app), await resumeDue(app), await collectReminders(app), await reminders(app), await documentAlerts(app), await peopleDaily(app)].join(' · ');
    case '15 21 * * *': return [await runBackup(app, 'nightly'), await syncFiles(app)].join(' · ');
    case '30 2 * * *': return dailySummary(app);
    case '0 5 * * *': return missedCheckins(app);
    case '45 20 * * *': return prune(app);
    default: return `unknown cron ${cron}`;
  }
}
