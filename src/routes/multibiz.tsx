// One person in several businesses: extra roles for a login (user_roles) and a staff profile that also works for
// another business (staff_entities). Cards are shown on the user page and the staff page.
import { router, auth, role, form, notFound } from './_shared';
import { UserError } from '../lib/app';
import { ROLES } from '../lib/config';
import { Card } from '../views/ui';
import { t } from '../i18n';

const r = router();
const NOT_EXTRA = ['owner', 'student', 'client'];

/* ---------- logins: role per business (owner) ---------- */
export async function UserRolesCard({ app, user }: { app: any; user: any }) {
  const rows = await app.db.all(`SELECT r.*, e.name AS entity_name, b.name AS branch_name FROM user_roles r JOIN entities e ON e.id = r.entity_id LEFT JOIN branches b ON b.id = r.branch_id WHERE r.user_id = ? ORDER BY e.id`, user.id);
  const ents = (await app.db.all('SELECT id, name FROM entities ORDER BY id')).filter((e: any) => e.id !== user.entity_id);
  const branches = await app.db.all('SELECT id, entity_id, name FROM branches WHERE active = 1 ORDER BY entity_id, name');
  const main = await app.db.first('SELECT name FROM entities WHERE id = ?', user.entity_id);
  return (
    <Card title="Works in other businesses" icon="building-2">
      <div class="space-y-3 p-4 text-sm">
        <p class="text-slate-600">{t('Main role')}: <b>{t(ROLES[user.role] ?? user.role)}</b>{main ? ` · ${main.name}` : ''}. {t('Add a role in another business: the same login then switches between businesses, with the menus of that role.')}</p>
        {rows.length ? <table class="tbl w-full"><tbody>{rows.map((x: any) => <tr><td>{x.entity_name}</td><td>{t(ROLES[x.role] ?? x.role)}</td><td class="text-xs">{x.branch_name ?? t('All branches')}</td>
          <td class="text-right">{app.access.isOwner ? <form method="post" action={`/users/${user.id}/roles/${x.id}/remove`} data-confirm={t('Remove this role?')}><button class="text-xs text-rose-700">{t('Remove')}</button></form> : null}</td></tr>)}</tbody></table> : null}
        {app.access.isOwner && ents.length && !['owner'].includes(user.role) ? (
          <form method="post" action={`/users/${user.id}/roles`} class="grid gap-2 sm:grid-cols-4 sm:items-end" x-data="{e:''}">
            <label class="text-xs text-slate-500">{t('Business')}<select name="entity_id" class="inp mt-1" required x-model="e"><option value="">—</option>{ents.map((e: any) => <option value={e.id}>{e.name}</option>)}</select></label>
            <label class="text-xs text-slate-500">{t('Role there')}<select name="role" class="inp mt-1" required>{Object.entries(ROLES).filter(([k]) => !NOT_EXTRA.includes(k)).map(([k, l]) => <option value={k}>{t(l)}</option>)}</select></label>
            <label class="text-xs text-slate-500">{t('Branch')}<select name="branch_id" class="inp mt-1"><option value="">{t('All branches')}</option>{branches.map((b: any) => <option value={b.id} x-show={`e == '${b.entity_id}'`}>{b.name}</option>)}</select></label>
            <button class="btn btn-p">{t('Add role')}</button>
          </form>) : null}
      </div>
    </Card>
  );
}

r.post('/users/:id{[0-9]+}/roles', role('owner'), async (c) => {
  const app = c.get('app');
  const u = await app.db.find('users', Number(c.req.param('id')));
  if (!u) throw notFound();
  const f = await form(c);
  const entity = Number(f.get('entity_id')), rl = String(f.get('role') ?? ''), branch = Number(f.get('branch_id')) || null;
  if (!(rl in ROLES) || NOT_EXTRA.includes(rl)) throw new UserError('Choose a role.');
  if (!(await app.db.find('entities', entity)) || entity === u.entity_id) throw new UserError('Choose another business than the main one.');
  if (branch && !(await app.db.value('SELECT id FROM branches WHERE id = ? AND entity_id = ?', branch, entity))) throw new UserError('That branch belongs to another business.');
  await app.db.run(`INSERT INTO user_roles (user_id, entity_id, role, branch_id, created_by) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(user_id, entity_id) DO UPDATE SET role = excluded.role, branch_id = excluded.branch_id, active = 1, updated_at = CURRENT_TIMESTAMP`, u.id, entity, rl, branch, app.user!.id);
  await app.audit('role_added', 'users', u.id, null, { entity_id: entity, role: rl, branch_id: branch }, entity);
  return app.back({ ok: 'Role added. The login now switches between businesses from the top bar.' }, `/m/users/${u.id}`);
});
r.post('/users/:id{[0-9]+}/roles/:rid{[0-9]+}/remove', role('owner'), async (c) => {
  const app = c.get('app');
  const x = await app.db.first<any>('SELECT * FROM user_roles WHERE id = ? AND user_id = ?', Number(c.req.param('rid')), Number(c.req.param('id')));
  if (!x) throw notFound();
  await app.db.run('DELETE FROM user_roles WHERE id = ?', x.id);
  await app.audit('role_removed', 'users', x.user_id, x, null, x.entity_id);
  return app.back({ ok: 'Role removed.' }, `/m/users/${x.user_id}`);
});

/* ---------- staff profile working for another business ---------- */
export async function StaffBusinessesCard({ app, staff }: { app: any; staff: any }) {
  const rows = await app.db.all(`SELECT x.*, e.name AS entity_name, b.name AS branch_name FROM staff_entities x JOIN entities e ON e.id = x.entity_id LEFT JOIN branches b ON b.id = x.branch_id WHERE x.staff_member_id = ?`, staff.id);
  const reach = app.access.allEntities.filter((e: any) => e.id !== staff.entity_id);
  const branches = app.access.allBranches.filter((b: any) => b.entity_id !== staff.entity_id);
  const mayAdd = reach.length && (app.access.isOwner || ['entity_admin', 'branch_manager'].includes(app.user?.role));
  if (!rows.length && !mayAdd) return null;
  const home = app.access.allEntities.find((e: any) => e.id === staff.entity_id);
  return (
    <Card title="Also works for" icon="building-2">
      <div class="space-y-3 p-4 text-sm">
        <p class="text-slate-600">{t('Same profile, documents and pay history; duties can be given in these businesses too. Each business pays its own duties.')}{home ? ` ${t('Main business')}: ${home.name}.` : ''}</p>
        {rows.length ? <ul class="space-y-1">{rows.map((x: any) => <li class="flex items-center gap-2"><b>{x.entity_name}</b><span class="text-xs text-slate-500">{x.branch_name ?? t('All branches')}</span>
          {mayAdd ? <form method="post" action={`/staff/${staff.id}/businesses/${x.id}/remove`} class="ml-auto" data-confirm={t('Remove this business?')}><button class="text-xs text-rose-700">{t('Remove')}</button></form> : null}</li>)}</ul> : null}
        {mayAdd ? (
          <form method="post" action={`/staff/${staff.id}/businesses`} class="grid gap-2 sm:grid-cols-3 sm:items-end" x-data="{e:''}">
            <label class="text-xs text-slate-500">{t('Business')}<select name="entity_id" class="inp mt-1" required x-model="e"><option value="">—</option>{reach.map((e: any) => <option value={e.id}>{e.name}</option>)}</select></label>
            <label class="text-xs text-slate-500">{t('Branch')}<select name="branch_id" class="inp mt-1"><option value="">{t('All branches')}</option>{branches.map((b: any) => <option value={b.id} x-show={`e == '${b.entity_id}'`}>{b.name}</option>)}</select></label>
            <button class="btn btn-g">{t('Add business')}</button>
          </form>) : null}
      </div>
    </Card>
  );
}

r.post('/staff/:id{[0-9]+}/businesses', auth, async (c) => {
  const app = c.get('app');
  if (!(app.access.isOwner || ['entity_admin', 'branch_manager'].includes(app.user!.role))) throw new UserError('Only an admin or manager can do this.');
  const s = app.access.scope('t');
  const st = await app.db.first<any>(`SELECT t.* FROM staff_members t WHERE ${s.sql} AND t.id = ?`, ...s.params, Number(c.req.param('id')));
  if (!st) throw notFound();
  const f = await form(c);
  const entity = Number(f.get('entity_id')), branch = Number(f.get('branch_id')) || null;
  if (entity === st.entity_id || !app.access.allEntities.some((e: any) => e.id === entity)) throw new UserError('Choose another business you work with.');
  if (branch && !app.access.allBranches.some((b: any) => b.id === branch && b.entity_id === entity)) throw new UserError('That branch belongs to another business.');
  await app.db.run(`INSERT INTO staff_entities (staff_member_id, entity_id, branch_id, created_by) VALUES (?, ?, ?, ?)
    ON CONFLICT(staff_member_id, entity_id) DO UPDATE SET branch_id = excluded.branch_id, updated_at = CURRENT_TIMESTAMP`, st.id, entity, branch, app.user!.id);
  // their app login gets the same role in that business, so their phone app can switch to it
  if (st.user_id) {
    const u = await app.db.find('users', st.user_id);
    if (u && u.entity_id !== entity) await app.db.run(`INSERT OR IGNORE INTO user_roles (user_id, entity_id, role, branch_id, created_by) VALUES (?, ?, ?, ?, ?)`, u.id, entity, u.role, branch, app.user!.id);
  }
  await app.audit('staff_business_added', 'staff_members', st.id, null, { entity_id: entity, branch_id: branch }, entity);
  return app.back({ ok: 'Added. This staff member can now be given duties in that business.' }, `/m/staff/${st.id}`);
});
r.post('/staff/:id{[0-9]+}/businesses/:xid{[0-9]+}/remove', auth, async (c) => {
  const app = c.get('app');
  if (!(app.access.isOwner || ['entity_admin', 'branch_manager'].includes(app.user!.role))) throw new UserError('Only an admin or manager can do this.');
  const s = app.access.scope('t');
  const st = await app.db.first<any>(`SELECT t.* FROM staff_members t WHERE ${s.sql} AND t.id = ?`, ...s.params, Number(c.req.param('id')));
  const x = st ? await app.db.first<any>('SELECT * FROM staff_entities WHERE id = ? AND staff_member_id = ?', Number(c.req.param('xid')), st.id) : null;
  if (!x) throw notFound();
  if (await app.db.value(`SELECT id FROM assignments WHERE staff_member_id = ? AND entity_id = ? AND status IN ('active','hold') LIMIT 1`, st.id, x.entity_id)) throw new UserError('End the running duties in that business first.');
  await app.db.run('DELETE FROM staff_entities WHERE id = ?', x.id);
  await app.audit('staff_business_removed', 'staff_members', st.id, x, null, x.entity_id);
  return app.back({ ok: 'Removed.' }, `/m/staff/${st.id}`);
});

export default r;
