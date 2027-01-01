// Who can see what. Every scoped query goes through Access.scope(), so isolation is enforced server-side.
import { MODULES, OWNER_ONLY } from './config';
import type { Db } from './db';
import { APPROVERS_KEY, parseApprovers, parseOverrides, SETTING_KEY, type Approvers, type Overrides } from './permissions';

export type User = {
  id: number; name: string; email: string | null; phone: string | null; role: string;
  entity_id: number | null; branch_id: number | null; is_active: number;
  last_lat: number | null; last_lng: number | null; last_accuracy: number | null; last_battery: number | null;
  last_seen_at: string | null; sharing_location: number; last_login_at: string | null; lang?: string | null; must_change_pw?: number;
};

export type Branch = { id: number; entity_id: number; code: string; name: string; zone: string | null; entity_code: string; entity_name: string; entity_kind: string; active?: number };
export type Entity = { id: number; code: string; name: string; kind: string; color: string; legal_name: string | null; menu?: string | null };

export type ScopeOpts = {
  hasBranch?: boolean;      // table has branch_id
  headOffice?: boolean;     // branch_id NULL rows are entity-level and visible to finance users
  hasEntity?: boolean;      // table has entity_id (default true)
};

/** Roles that work in one place across entities (field app, teaching, student portal) — no workspace switching */
const NO_WORKSPACE = ['nurse', 'staff', 'field_coordinator', 'faculty', 'student', 'client'];

export class Access {
  /** Branches / entities of the current WORKSPACE (one entity at a time for office users). Everything scoped uses these. */
  branches: Branch[] = [];
  entities: Entity[] = [];
  /** Everything this person may reach, across all entities: only for the workspace switcher and deliberate cross-entity work */
  allBranches: Branch[] = [];
  allEntities: Entity[] = [];
  /** The entity whose books are open (null for field/teaching/student roles and the system) */
  workspace: Entity | null = null;
  scopeEntityId: number | null = null;
  scopeBranchId: number | null = null;
  /** The person's role in each business they work for (main role + user_roles); the open business decides the role */
  roles: { entity_id: number; role: string; branch_id: number | null; main: boolean }[] = [];
  baseRole: string | null = null;
  /** The owner's changes to what each role may do and see */
  overrides: Overrides = {};
  approvers: Approvers = {};

  constructor(public db: Db, public user: User | null) {}

  /** Load the branch/entity lists once per request */
  static async load(db: Db, user: User | null, scopeEntityId: number | null = null, scopeBranchId: number | null = null, preferredEntityId: number | null = null): Promise<Access> {
    const a = new Access(db, user);
    if (!user) return a;
    // everything in ONE round trip to the database (branches and businesses are small tables; filtered here)
    const base = `SELECT b.id, b.entity_id, b.code, b.name, b.zone, b.active, e.code AS entity_code, e.name AS entity_name, e.kind AS entity_kind
                  FROM branches b JOIN entities e ON e.id = b.entity_id ORDER BY b.entity_id, b.name`;
    const owner = user.role === 'owner';
    const [settings, allB, allE, mine, extras] = await Promise.all([
      db.all<{ key: string; value: string }>('SELECT key, value FROM app_settings WHERE key IN (?, ?)', SETTING_KEY, APPROVERS_KEY).catch(() => []),
      db.all<Branch>(base),
      db.all<Entity>('SELECT * FROM entities ORDER BY id'),
      owner || user.role === 'entity_admin' ? Promise.resolve([] as any[]) : db.all<any>('SELECT branch_id FROM branch_user WHERE user_id = ?', user.id).catch(() => [] as any[]),
      // other businesses this person works for, each with its own role (user_roles)
      owner ? Promise.resolve([] as any[]) : db.all<any>('SELECT entity_id, role, branch_id FROM user_roles WHERE user_id = ? AND active = 1', user.id).catch(() => [] as any[]),
    ]);
    a.overrides = parseOverrides(settings.find((x) => x.key === SETTING_KEY)?.value);
    a.approvers = parseApprovers(settings.find((x) => x.key === APPROVERS_KEY)?.value);
    if (owner) { a.branches = allB; a.entities = allE; }
    else if (user.role === 'entity_admin') a.branches = allB.filter((b) => b.entity_id === user.entity_id);
    else {
      const ids = new Set<number>([user.branch_id ?? 0, ...mine.map((x) => Number(x.branch_id))]);
      a.branches = allB.filter((b) => ids.has(b.id));
    }
    for (const x of extras) {
      for (const b of allB) {
        if (b.entity_id !== x.entity_id || (x.branch_id && x.branch_id !== b.id)) continue;
        if (!a.branches.some((y) => y.id === b.id)) a.branches.push(b);
      }
    }
    if (extras.length) a.branches.sort((p, q) => p.entity_id - q.entity_id || String(p.name).localeCompare(String(q.name)));
    a.baseRole = user.role;
    a.roles = [
      ...(user.entity_id ? [{ entity_id: user.entity_id, role: user.role, branch_id: user.branch_id, main: true }] : []),
      ...extras.filter((x) => x.entity_id !== user.entity_id).map((x) => ({ entity_id: x.entity_id, role: x.role, branch_id: x.branch_id ?? null, main: false })),
    ];
    if (user.role !== 'owner') {
      const ids = [...new Set([...a.branches.map((b) => b.entity_id), user.entity_id].filter(Boolean))] as number[];
      a.entities = allE.filter((e) => ids.includes(e.id));
    }
    a.allBranches = a.branches;
    a.allEntities = a.entities;
    if (scopeBranchId && a.branches.some((b) => b.id === scopeBranchId)) a.scopeBranchId = scopeBranchId;
    const multi = a.roles.length > 1;
    if ((NO_WORKSPACE.includes(user.role) && !multi) || !a.entities.length) {
      if (scopeEntityId && a.entities.some((e) => e.id === scopeEntityId)) a.scopeEntityId = scopeEntityId;
      return a;
    }
    // Office users always work inside ONE entity: Tata, DearCare Services and DearCare Academy keep separate books.
    const pick = (id: number | null | undefined) => (id ? a.entities.find((e) => e.id === id) : undefined);
    const ws = pick(a.branchById(a.scopeBranchId)?.entity_id) ?? pick(scopeEntityId) ?? pick(preferredEntityId) ?? pick(user.entity_id) ?? a.entities[0];
    a.workspace = ws;
    a.scopeEntityId = ws.id;
    a.entities = [ws];
    a.branches = a.allBranches.filter((b) => b.entity_id === ws.id);
    // the role this person has in the open business (e.g. manager in Tata, field staff in DearCare Services)
    const here = a.roles.find((r) => r.entity_id === ws.id);
    if (multi && here && !here.main) {
      user.role = here.role;
      user.entity_id = ws.id;
      user.branch_id = here.branch_id ?? a.branches[0]?.id ?? null;
      if (here.branch_id) a.branches = a.branches.filter((b) => b.id === here.branch_id);
    }
    if (a.scopeBranchId && !a.branches.some((b) => b.id === a.scopeBranchId)) a.scopeBranchId = null;
    return a;
  }

  /** Workspace kind: 'academy' for DearCare Academy, otherwise a care business */
  get isAcademy() {
    return this.workspace?.kind === 'academy';
  }

  get isOwner() {
    return this.user?.role === 'owner';
  }

  can(module: string): boolean {
    const u = this.user;
    if (!u) return false;
    if (u.role === 'owner') return true;
    if (OWNER_ONLY.includes(module)) return false;
    const mods = MODULES[u.role] ?? [];
    const ok = this.overrides[u.role]?.[`m:${module}`] ?? (mods.includes('*') || mods.includes(module));
    // the academy website is managed only by people who work with the academy
    if (ok && module === 'website') return this.entities.some((e) => e.kind === 'academy');
    return ok;
  }

  /** May this person approve money entries / staff requests? The role must allow it AND, once the owner has
   *  assigned approvers, the person must be one of them. The owner always may. */
  mayApprove(kind: 'money' | 'staff', module = kind === 'money' ? 'finance.approve' : 'staff.approve'): boolean {
    if (this.user?.role === 'owner') return true;
    const list = this.approvers[kind];
    return this.can(module) && (!list || list.includes(this.user!.id));
  }

  /** May enter receipts and payments but not see the books (only their own entries, no totals) */
  ownEntriesOnly(): boolean {
    return !this.can('finance') && !this.can('finance.check') && this.can('finance.entry');
  }

  /** False when the owner has switched this screen or money detail off for the person's role */
  sees(feature: string): boolean {
    const u = this.user;
    if (!u || u.role === 'owner') return true;
    return this.overrides[u.role]?.[`f:${feature}`] !== false;
  }

  /** Entity IDs visible right now (respecting the switcher) */
  entityIds(): number[] {
    if (this.scopeBranchId) return [this.branches.find((b) => b.id === this.scopeBranchId)!.entity_id];
    if (this.scopeEntityId) return [this.scopeEntityId];
    return this.entities.map((e) => e.id);
  }

  /** Branch IDs visible right now, or null = whole entities (owner / entity admin) */
  branchIds(): number[] | null {
    if (this.scopeBranchId) return [this.scopeBranchId];
    if (this.user && ['owner', 'entity_admin'].includes(this.user.role)) return null;
    return this.branches.filter((b) => !this.scopeEntityId || b.entity_id === this.scopeEntityId).map((b) => b.id);
  }

  /** SQL fragment restricting a table alias to what the user may see */
  scope(alias: string, opts: ScopeOpts = {}): { sql: string; params: number[] } {
    const { hasBranch = true, headOffice = false, hasEntity = true } = opts;
    if (!this.user) return { sql: '1=1', params: [] };
    const parts: string[] = [];
    const params: number[] = [];
    const list = (ids: number[]) => (ids.length ? ids.map(() => '?').join(',') : 'NULL');
    if (hasEntity) {
      const e = this.entityIds();
      parts.push(`${alias}.entity_id IN (${list(e)})`);
      params.push(...e);
    }
    const b = this.branchIds();
    if (hasBranch && b !== null) {
      if (headOffice && this.can('finance') && !this.scopeBranchId) {
        parts.push(`(${alias}.branch_id IN (${list(b)}) OR ${alias}.branch_id IS NULL)`);
      } else {
        parts.push(`${alias}.branch_id IN (${list(b)})`);
      }
      params.push(...b);
    }
    return { sql: parts.length ? parts.join(' AND ') : '1=1', params };
  }

  /**
   * Branches to offer in pickers and the branch switcher: switched-off branches are hidden (their old records stay
   * visible in "All branches"). A switched-off branch that is selected right now stays in the list so it can be left.
   */
  get openBranches(): Branch[] {
    return this.branches.filter((b) => b.active !== 0 || b.id === this.scopeBranchId);
  }

  branchById(id: number | null | undefined) {
    return this.branches.find((b) => b.id === Number(id));
  }

  /** Entity/branch to preselect on new records */
  defaults(kind?: string | null): { entity_id: number | null; branch_id: number | null } {
    let branch = this.branchById(this.scopeBranchId ?? this.user?.branch_id) ?? null;
    let entityId = branch?.entity_id ?? this.scopeEntityId ?? this.user?.entity_id ?? null;
    if (kind) {
      const ke = this.entities.find((e) => e.kind === kind);
      if (ke && ke.id !== entityId) {
        entityId = ke.id;
        branch = this.branches.find((b) => b.entity_id === ke.id) ?? null;
      }
    }
    if (!branch && this.workspace && this.branches.length === 1) branch = this.branches[0];
    return { entity_id: entityId, branch_id: branch?.id ?? null };
  }

  /** Branch IDs whose field users this person may watch on the live map */
  fieldBranchIds(): number[] {
    let ids = this.branches.map((b) => b.id);
    if (this.scopeBranchId) ids = [this.scopeBranchId];
    else if (this.scopeEntityId) ids = this.branches.filter((b) => b.entity_id === this.scopeEntityId).map((b) => b.id);
    return ids;
  }
}
