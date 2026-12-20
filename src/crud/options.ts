// Access-scoped option lists for select boxes.
import type { App } from '../lib/app';
import { ROLES } from '../lib/config';
import { label } from '../lib/util';
import type { Options } from './types';

async function scopedList(app: App, table: string, cols: string, where: string, order: string, fmt: (r: any) => string, opts: { hasBranch?: boolean; headOffice?: boolean } = {}): Promise<Options> {
  const s = app.access.scope('t', opts);
  const rows = await app.db.all(`SELECT t.id, ${cols} FROM ${table} t WHERE ${where} AND ${s.sql} ORDER BY ${order} LIMIT 3000`, ...s.params);
  return Object.fromEntries(rows.map((r) => [String(r.id), fmt(r)]));
}

/** Staff of the open business plus staff of another business linked to work here too (staff_entities). */
async function staffWithLinked(app: App): Promise<Options> {
  const s = app.access.scope('t');
  const e = app.access.entityIds(), b = app.access.branchIds();
  const linked = `t.id IN (SELECT x.staff_member_id FROM staff_entities x WHERE x.entity_id IN (${e.map(() => '?').join(',') || 'NULL'})${b ? ` AND (x.branch_id IS NULL OR x.branch_id IN (${b.map(() => '?').join(',') || 'NULL'}))` : ''})`;
  const rows = await app.db.all<any>(`SELECT t.id, t.name, t.staff_code, t.status, t.entity_id, (SELECT code FROM entities en WHERE en.id = t.entity_id) AS ec FROM staff_members t
    WHERE t.status != 'inactive' AND ((${s.sql}) OR ${linked}) ORDER BY t.name LIMIT 3000`, ...s.params, ...e, ...(b ?? []));
  return Object.fromEntries(rows.map((r) => [String(r.id), `${r.name} · ${r.staff_code} · ${label(r.status)}${e.includes(r.entity_id) ? '' : ` · ${r.ec}`}`]));
}

export const Opt = {
  clients: (app: App) => scopedList(app, 'clients', 't.name, t.client_code, t.phone', `t.status IN ('active','prospect','paused')`, 't.name', (r) => `${r.name} · ${r.client_code}${r.phone ? ' · ' + r.phone : ''}`),
  staff: (app: App) => staffWithLinked(app),
  allStaff: (app: App) => scopedList(app, 'staff_members', 't.name, t.staff_code', '1=1', 't.name', (r) => `${r.name} · ${r.staff_code}`),
  duties: (app: App) => scopedList(app, 'assignments', 't.duty_code', '1=1', 't.id DESC', (r) => r.duty_code),
  enquiries: (app: App) => scopedList(app, 'enquiries', 't.enquiry_code, t.name', '1=1', 't.id DESC', (r) => `${r.enquiry_code} · ${r.name}`),
  accounts: (app: App) => scopedList(app, 'accounts', 't.name, (SELECT code FROM entities e WHERE e.id = t.entity_id) AS ec', 't.active = 1', 't.entity_id, t.name', (r) => `${r.ec} · ${r.name}`, { hasBranch: false }),
  courses: (app: App) => scopedList(app, 'courses', 't.name, t.code', 't.active = 1', 't.name', (r) => `${r.name} (${r.code})`, { hasBranch: false }),
  batches: (app: App) => scopedList(app, 'batches', 't.batch_code, (SELECT name FROM courses c WHERE c.id = t.course_id) AS cn', '1=1', 't.start_date DESC', (r) => `${r.batch_code} · ${r.cn}`),
  faculty: (app: App) => scopedList(app, 'faculties', 't.name', `t.status = 'active'`, 't.name', (r) => r.name),
  students: (app: App) => scopedList(app, 'students', 't.name, t.student_code', '1=1', 't.name', (r) => `${r.name} · ${r.student_code}`),
  admissions: (app: App) => scopedList(app, 'admissions', 't.admission_no, (SELECT name FROM students s WHERE s.id = t.student_id) AS sn, (SELECT batch_code FROM batches b WHERE b.id = t.batch_id) AS bc', '1=1', 't.id DESC', (r) => `${r.admission_no} · ${r.sn} · ${r.bc}`),

  async users(app: App, roles?: string[]): Promise<Options> {
    const bIds = app.access.branches.map((b) => b.id);
    const parts: string[] = ['is_active = 1'];
    const params: any[] = [];
    if (roles) { parts.push(`role IN (${roles.map(() => '?').join(',')})`); params.push(...roles); }
    if (!app.access.isOwner) { parts.push(`(branch_id IN (${bIds.map(() => '?').join(',') || 'NULL'}) OR role = 'owner')`); params.push(...bIds); }
    const rows = await app.db.all(`SELECT id, name, role FROM users WHERE ${parts.join(' AND ')} ORDER BY name`, ...params);
    return Object.fromEntries(rows.map((r) => [String(r.id), `${r.name} · ${ROLES[r.role] ?? r.role}`]));
  },

  async shifts(app: App): Promise<Options> {
    const ids = app.access.branches.map((b) => b.id);
    if (!ids.length) return {};
    const rows = await app.db.all(`SELECT s.id, s.name, b.name AS bn FROM shifts s JOIN branches b ON b.id = s.branch_id WHERE s.branch_id IN (${ids.map(() => '?').join(',')})`, ...ids);
    return Object.fromEntries(rows.map((r) => [String(r.id), `${r.bn} · ${r.name}`]));
  },

  branches: async (app: App): Promise<Options> => Object.fromEntries(app.access.openBranches.map((b) => [String(b.id), `${b.entity_code} · ${b.name}`])),
  entities: async (app: App): Promise<Options> => Object.fromEntries(app.access.entities.map((e) => [String(e.id), e.name])),
  /** Every branch of every entity this person reaches (user access across entities) */
  allBranches: async (app: App): Promise<Options> => Object.fromEntries((app.access.allBranches.length ? app.access.allBranches : app.access.branches).filter((b) => b.active !== 0).map((b) => [String(b.id), `${b.entity_code} · ${b.name}`])),
};
