// Who can see what. Every scoped query goes through Access.scope(), so isolation is enforced server-side.
import { MODULES, OWNER_ONLY } from './config';
import type { Db } from './db';

export type User = {
  id: number; name: string; email: string | null; phone: string | null; role: string;
  entity_id: number | null; branch_id: number | null; is_active: number;
  last_lat: number | null; last_lng: number | null; last_accuracy: number | null; last_battery: number | null;
  last_seen_at: string | null; sharing_location: number; last_login_at: string | null; lang?: string | null;
};

export type Branch = { id: number; entity_id: number; code: string; name: string; zone: string | null; entity_code: string; entity_name: string; entity_kind: string };
export type Entity = { id: number; code: string; name: string; kind: string; color: string; legal_name: string | null };

export type ScopeOpts = {
  hasBranch?: boolean;      // table has branch_id
  headOffice?: boolean;     // branch_id NULL rows are entity-level and visible to finance users
  hasEntity?: boolean;      // table has entity_id (default true)
};

export class Access {
  branches: Branch[] = [];
  entities: Entity[] = [];
  scopeEntityId: number | null = null;
  scopeBranchId: number | null = null;

  constructor(public db: Db, public user: User | null) {}

  /** Load the branch/entity lists once per request */
  static async load(db: Db, user: User | null, scopeEntityId: number | null = null, scopeBranchId: number | null = null): Promise<Access> {
    const a = new Access(db, user);
    if (!user) return a;
    const base = `SELECT b.id, b.entity_id, b.code, b.name, b.zone, e.code AS entity_code, e.name AS entity_name, e.kind AS entity_kind
                  FROM branches b JOIN entities e ON e.id = b.entity_id`;
    if (user.role === 'owner') {
      a.branches = await db.all<Branch>(`${base} ORDER BY b.entity_id, b.name`);
      a.entities = await db.all<Entity>('SELECT * FROM entities ORDER BY id');
    } else if (user.role === 'entity_admin') {
      a.branches = await db.all<Branch>(`${base} WHERE b.entity_id = ? ORDER BY b.name`, user.entity_id);
    } else {
      a.branches = await db.all<Branch>(
        `${base} WHERE b.id = ? OR b.id IN (SELECT branch_id FROM branch_user WHERE user_id = ?) ORDER BY b.entity_id, b.name`,
        user.branch_id ?? 0, user.id,
      );
    }
    if (user.role !== 'owner') {
      const ids = [...new Set([...a.branches.map((b) => b.entity_id), user.entity_id].filter(Boolean))] as number[];
      a.entities = ids.length ? await db.all<Entity>(`SELECT * FROM entities WHERE id IN (${ids.map(() => '?').join(',')}) ORDER BY id`, ...ids) : [];
    }
    if (scopeEntityId && a.entities.some((e) => e.id === scopeEntityId)) a.scopeEntityId = scopeEntityId;
    if (scopeBranchId && a.branches.some((b) => b.id === scopeBranchId)) a.scopeBranchId = scopeBranchId;
    return a;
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
    const ok = mods.includes('*') || mods.includes(module);
    // the academy website is managed only by people who work with the academy
    if (ok && module === 'website') return this.entities.some((e) => e.kind === 'academy');
    return ok;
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
