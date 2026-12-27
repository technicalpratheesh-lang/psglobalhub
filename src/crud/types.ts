// A Resource describes one module screen (list, form, details). The engine in engine.tsx renders all of them.
import type { Child } from 'hono/jsx';
import type { App } from '../lib/app';

export type Options = Record<string, string>;
export type OptionSource = Options | ((app: App) => Promise<Options>);

export type Field = {
  type: 'text' | 'tel' | 'email' | 'number' | 'date' | 'datetime' | 'time' | 'textarea' | 'select' | 'multiselect' | 'bool' | 'file' | 'section' | 'coords' | 'custom';
  name: string;
  label: string;
  required?: boolean;
  options?: OptionSource;
  default?: any;
  help?: string;
  placeholder?: string;
  wide?: boolean;
  virtual?: boolean;      // shown in the form but not saved to a column (used in hooks)
  createOnly?: boolean;   // only on the "new" form
  showWhen?: [field: string, value: string]; // shown only while that other field has this value (public/vendor/ux.js)
  initial?: (record: any) => any; // what the box shows when editing a record that has no column of this name
  readonly?: boolean;     // shown, never saved from the form
  min?: number;
  max?: number;
  integer?: boolean;
  maxLength?: number;
  imageOnly?: boolean;    // file: images only
  scan?: boolean;         // file: read reference, amount, date… from it and fill the form (public/vendor/docscan.js)
  media?: 'image' | 'video' | 'any'; // file: public website media (served by the academy website)
  unique?: boolean;       // value must be unique in the table
  pair?: string;          // coords: the longitude column (name = latitude column)
  selected?: (app: App, record: any) => Promise<string[]>; // multiselect current values
  feature?: string;       // hidden when editing if the role may not see this (lib/permissions.ts)
  render?: (app: App, record: any) => Child | Promise<Child>; // custom: a form block of its own (read in the resource's beforeSave)
};

export type Column = { key: string; label: string; feature?: string; render?: (row: any, app: App) => Child | Promise<Child> };

export type Action = { label: string; href: string; post?: boolean; style?: 'p' | 'g' | 'd'; confirm?: string; blank?: boolean };

export type Resource = {
  slug: string;
  table: string;
  title: string;
  singular: string;
  module: string;              // needed to open
  writeAlso?: string[];        // other permissions that may also create and edit
  alsoModules?: string[];      // any of these also opens it (read-only unless writeModule allows)
  writeModule?: string;        // needed to create / edit (defaults to module)
  entityKind?: string | null;  // limit the entity/branch picker to this kind (academy …)
  hasBranch?: boolean;         // table has branch_id (default true)
  hasEntity?: boolean;         // table has entity_id (default true)
  headOffice?: boolean;        // branch_id NULL = entity-level row visible to finance users
  hasCreatedBy?: boolean;
  search?: string[];           // columns searched by the search box (use t. prefix)
  select?: string;             // extra SELECT columns, e.g. ", c.name AS client_name"
  joins?: string;              // JOIN clauses used by select
  orderBy?: string;            // default 't.id DESC'
  canCreate?: boolean;
  canEdit?: boolean;
  canDelete?: boolean;
  bulk?: string;               // page for adding many at once; shown as a button on the list
  codeField?: string;          // auto-numbered column
  codeType?: string;           // e.g. CL -> TATA-CL-000001
  codeYearly?: boolean;
  fields: (app: App, record?: any) => Field[];
  columns: Column[];
  filters?: Record<string, [string, OptionSource]>;
  /** filter names handled by `where` instead of a plain `t.<name> = ?` */
  customFilters?: string[];
  chipRows?: string[];          // filters shown as one-tap buttons above the list
  dateRange?: boolean;          // From / To date boxes (handled by `where`)
  summary?: (app: App, from: string, params: any[]) => Promise<Child | null>;  // totals of what is listed
  /** extra WHERE for the list, from query string */
  where?: (app: App, q: URLSearchParams) => { sql: string; params: any[] } | null;
  /** replaces the default access scope (e.g. users) */
  scopeSql?: (app: App) => { sql: string; params: any[] };
  display?: (row: any) => string;
  /** mutate data before saving; throw UserError to stop */
  beforeSave?: (app: App, data: Record<string, any>, record: any | null, form: FormData) => Promise<void>;
  afterSave?: (app: App, id: number, data: Record<string, any>, creating: boolean, form: FormData) => Promise<void>;
  actions?: (app: App, row: any) => Promise<Action[]> | Action[];
  panels?: (app: App, row: any) => Promise<Child>;
  /** records whose history the detail page shows (default: the record itself) */
  timeline?: (app: App, row: any) => Promise<[table: string, id: number][]>;
};

export function resource(r: Resource): Resource {
  return { hasBranch: true, hasEntity: true, orderBy: 't.id DESC', canCreate: true, canEdit: true, canDelete: false, search: [], ...r };
}
