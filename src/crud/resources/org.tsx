// Organisation: entities, branches & zones, users & roles, office shifts.
import { attendanceCard } from '../../views/attcard';
import { isOfficeRole } from '../../services/attreport';
import { UserRolesCard } from '../../routes/multibiz';
import { F } from '../fields';
import { Opt } from '../options';
import { resource } from '../types';
import { UserError } from '../../lib/app';
import { ROLES } from '../../lib/config';
import { hashPassword } from '../../lib/auth';
import { dmy, label, phone10 } from '../../lib/util';
import { Badge } from '../../views/ui';

export const entities = resource({
  slug: 'entities', table: 'entities', title: 'Entities', singular: 'Entity', module: 'entities', hasEntity: false, hasBranch: false, orderBy: 't.id',
  select: ', (SELECT COUNT(*) FROM branches b WHERE b.entity_id = t.id) AS branch_count',
  fields: () => [
    F.text('code', 'Short code', { required: true, maxLength: 10, unique: true, help: 'Prefix for all numbers, e.g. TATA, DCS, DCA' }),
    F.text('name', 'Display name', { required: true }),
    F.text('legal_name', 'Legal name'),
    F.select('kind', 'Business type', { home_nursing: 'Home nursing', services: 'Healthcare services (institutions)', academy: 'Academy / training' }, { required: true }),
    F.text('gstin', 'GSTIN', { maxLength: 20 }),
    F.number('gst_rate', 'GST rate % (0 = exempt / nil)', { max: 28, default: 0, help: 'Used by the GST sales register. Ask your accountant.' }),
    F.text('sac_code', 'SAC code', { maxLength: 10, placeholder: 'e.g. 999319 / 999293' }),
    F.text('phone', 'Phone numbers (as printed on invoices and receipts)', { maxLength: 80, placeholder: 'e.g. 0495 2351412, 9142 113 114' }),
    F.email('email', 'Email'),
    F.text('website', 'Website', { maxLength: 80, placeholder: 'www.example.in' }),
    F.textarea('address', 'Registered address (printed on invoices and receipts)'),
    F.text('color', 'Brand colour', { default: '#0f766e', maxLength: 10 }),
    F.bool('active', 'Active', { default: 1 }),
  ],
  columns: [
    { key: 'code', label: 'Code' }, { key: 'name', label: 'Name' }, { key: 'kind', label: 'Type', render: (r) => label(r.kind) },
    { key: 'branch_count', label: 'Branches' }, { key: 'gstin', label: 'GSTIN' },
    { key: 'active', label: 'Active', render: (r) => <Badge v={r.active ? 'active' : 'inactive'} /> },
  ],
  beforeSave: async (_a, d) => { d.code = String(d.code).toUpperCase(); },
  actions: (_a, r) => [{ label: 'Menu tabs', href: `/entities/${r.id}/menu`, style: 'p' }, { label: 'Open workspace', href: `/workspace/${r.id}?to=/` }, { label: 'Add branch', href: `/m/branches/new?entity_id=${r.id}` }, { label: 'Start fresh…', href: `/entities/${r.id}/reset` }],
  display: (r) => r.name,
});

export const branches = resource({
  slug: 'branches', table: 'branches', title: 'Branches & zones', singular: 'Branch', module: 'entities', hasBranch: false, orderBy: 't.entity_id, t.name',
  search: ['t.name', 't.code', 't.district', 't.zone'], select: ', e.code AS entity_code, u.name AS manager_name', joins: 'JOIN entities e ON e.id = t.entity_id LEFT JOIN users u ON u.id = t.manager_id',
  scopeSql: (app) => ({ sql: app.access.isOwner ? '1=1' : '1=0', params: [] }),
  fields: () => [
    F.text('code', 'Branch code', { required: true, maxLength: 20, placeholder: 'KKD' }),
    F.text('name', 'Branch name', { required: true }),
    F.text('zone', 'Zone / region', { placeholder: 'North Kerala' }),
    F.text('district', 'District'),
    F.text('state', 'State', { default: 'Kerala' }),
    F.textarea('address', 'Address'),
    F.tel('phone', 'Phone', { maxLength: 30 }),
    F.coords('lat', 'lng', 'Location (latitude, longitude)'),
    F.select('manager_id', 'Branch manager', (app) => Opt.users(app, ['branch_manager', 'entity_admin'])),
    F.bool('active', 'Active', { default: 1 }),
  ],
  columns: [
    { key: 'entity_code', label: 'Entity' }, { key: 'code', label: 'Code' }, { key: 'name', label: 'Branch' }, { key: 'zone', label: 'Zone' },
    { key: 'district', label: 'District' }, { key: 'manager_name', label: 'Manager' },
    { key: 'active', label: 'Active', render: (r) => <Badge v={r.active ? 'active' : 'inactive'} /> },
  ],
  filters: { entity_id: ['Entity', Opt.entities] },
  beforeSave: async (app, d, rec) => {
    d.code = String(d.code).toUpperCase();
    if (await app.db.value('SELECT id FROM branches WHERE entity_id = ? AND code = ? AND id != ?', d.entity_id, d.code, rec?.id ?? 0)) throw new UserError('This code is already used in the entity.');
  },
  display: (r) => `${r.entity_code ?? ''} · ${r.name}`,
});

const userScope = (app: any) => {
  if (app.access.isOwner) return { sql: 't.removed_at IS NULL', params: [] };
  const ids = app.access.branches.map((b: any) => b.id);
  return { sql: `t.removed_at IS NULL AND t.role != 'owner' AND t.branch_id IN (${ids.map(() => '?').join(',') || 'NULL'})`, params: ids };
};

export const users = resource({
  slug: 'users', table: 'users', title: 'Users & roles', singular: 'User', module: 'users', hasEntity: false, hasBranch: false, orderBy: 't.name',
  search: ['t.name', 't.email', 't.phone'], scopeSql: userScope,
  select: `, e.code AS entity_code, b.name AS branch_name, (SELECT GROUP_CONCAT(x.name, ', ') FROM branch_user bu JOIN branches x ON x.id = bu.branch_id WHERE bu.user_id = t.id) AS extra_branches_list`,
  joins: 'LEFT JOIN entities e ON e.id = t.entity_id LEFT JOIN branches b ON b.id = t.branch_id',
  fields: (app, rec) => {
    const roles = { ...ROLES };
    if (!app.access.isOwner) { delete (roles as any).owner; delete (roles as any).entity_admin; }
    return [
      F.text('name', 'Name', { required: true }),
      F.email('email', 'Email (login)', { unique: true }),
      F.tel('phone', 'Mobile (login)', { unique: true }),
      F.text('password', rec ? 'New password (leave blank to keep)' : 'Password', { required: !rec, virtual: true, maxLength: 100 }),
      F.select('role', 'Role', roles, { required: true }),
      F.select('entity_id', 'Entity', Opt.entities, { help: 'Required for entity admins.' }),
      F.select('branch_id', 'Home branch', Opt.branches),
      F.multiselect('extra_branches', 'Also manages / works in branches', Opt.allBranches, {
        selected: async (a, r) => (await a.db.all('SELECT branch_id FROM branch_user WHERE user_id = ?', r.id)).map((x: any) => String(x.branch_id)),
      }),
      F.bool('is_active', 'Active (can sign in)', { default: 1 }),
    ];
  },
  columns: [
    { key: 'name', label: 'Name', render: (r) => <>{r.name}<div class="text-xs text-slate-500">{r.email || r.phone}</div></> },
    { key: 'role', label: 'Role', render: (r) => ROLES[r.role] ?? r.role },
    { key: 'entity_code', label: 'Entity' },
    { key: 'branch_name', label: 'Branches', render: (r) => [r.branch_name, r.extra_branches_list].filter(Boolean).join(', ') || '—' },
    { key: 'last_login_at', label: 'Last login', render: (r) => dmy(r.last_login_at, true) },
    { key: 'is_active', label: 'Status', render: (r) => <Badge v={r.is_active ? 'active' : 'inactive'} /> },
  ],
  filters: { role: ['Role', ROLES] },
  beforeSave: async (app, d, rec, form) => {
    if (d.phone) d.phone = phone10(d.phone);
    if (!d.email && !d.phone) throw new UserError('Give an email or a mobile number to sign in with.');
    if (!app.access.isOwner) {
      if (['owner', 'entity_admin'].includes(d.role) || rec?.role === 'owner') throw new UserError('Only the owner can manage owner and entity-admin accounts.');
      if (d.branch_id && !app.access.branchById(d.branch_id)) throw new UserError('Choose one of your branches.');
    }
    if (d.role === 'entity_admin' && !d.entity_id) throw new UserError('Choose the entity this admin manages.');
    if (d.branch_id && !d.entity_id) d.entity_id = app.access.branchById(d.branch_id)?.entity_id ?? null;
    const pw = String(form.get('password') ?? '');
    if (pw) {
      if (pw.length < 8) throw new UserError('Password must be at least 8 characters.');
      d.password_hash = await hashPassword(pw);
      d.api_token_hash = null; // sign out the mobile app after a reset
    }
    if (rec && rec.id === app.user!.id && !d.is_active) throw new UserError('You cannot deactivate yourself.');
  },
  afterSave: async (app, id, _d, _c, form) => {
    const allowed = new Set((app.access.allBranches.length ? app.access.allBranches : app.access.branches).map((b) => b.id));
    const chosen = form.getAll('extra_branches').map(Number).filter((b) => allowed.has(b));
    await app.db.batch([
      app.db.stmt(`DELETE FROM branch_user WHERE user_id = ? AND branch_id IN (${[...allowed].map(() => '?').join(',') || 'NULL'})`, id, ...allowed),
      ...chosen.map((b) => app.db.stmt('INSERT OR IGNORE INTO branch_user (branch_id, user_id) VALUES (?, ?)', b, id)),
    ]);
  },
  panels: async (app, r) => <div class="mt-4 space-y-4">{await UserRolesCard({ app, user: r })}{await attendanceCard(app, { userId: r.id, office: isOfficeRole(r.role), entities: app.access.entityIds() })}</div>,
  display: (r) => r.name,
});

export const shifts = resource({
  slug: 'shifts', table: 'shifts', title: 'Office shifts', singular: 'Shift', module: 'entities', hasEntity: false, hasBranch: false,
  search: ['t.name', 'b.name'],
  select: ', b.name AS branch_name, e.code AS entity_code', joins: 'JOIN branches b ON b.id = t.branch_id JOIN entities e ON e.id = b.entity_id',
  fields: () => [
    F.select('branch_id', 'Branch', Opt.branches, { required: true }),
    F.text('name', 'Shift name', { required: true, placeholder: 'Morning' }),
    F.time('starts_at', 'Starts', { required: true }),
    F.time('ends_at', 'Ends', { required: true }),
  ],
  columns: [{ key: 'branch_name', label: 'Branch', render: (r) => `${r.entity_code} · ${r.branch_name}` }, { key: 'name', label: 'Shift' }, { key: 'starts_at', label: 'Starts' }, { key: 'ends_at', label: 'Ends' }],
  display: (r) => r.name,
});
