// Owner-editable role permissions (Organisation → Roles & access).
// Only the differences from the built-in defaults are stored, as JSON in app_settings('role_access'):
//   { "<role>": { "m:<module>": true|false, "f:<feature>": false } }
// A module is what a role may do (see MODULES in config.ts). A feature is one screen or one kind of money
// information that can be switched off for a role even though its module would normally show it.
import { MENU } from './menu';
import { MODULES } from './config';

export type Overrides = Record<string, Record<string, boolean>>;
export const SETTING_KEY = 'role_access';

/** Who may approve, chosen by the owner (Approval controls). JSON {"money":[userId],"staff":[userId]} in app_settings.
 *  A list that was never saved means "anyone whose role allows it"; a saved list, even empty, is strict. */
export const APPROVERS_KEY = 'approvers';
export type Approvers = { money?: number[]; staff?: number[] };
export function parseApprovers(raw: string | null | undefined): Approvers {
  try { return raw ? JSON.parse(raw) : {}; } catch { return {}; }
}

/** Office roles the owner can edit. Field staff, faculty, students and customers have their own apps. */
export const EDITABLE_ROLES = ['entity_admin', 'branch_manager', 'finance', 'reception', 'care_coordinator'];

export const MODULE_PERMS: [key: string, label: string, help: string][] = [
  ['care', 'Care operations', 'Clients, staff, duties, attendance, care reports'],
  ['reception', 'Front office', 'Enquiries, calls, visitors, shift handover'],
  ['field', 'Field visits', 'Field visit claims and reports'],
  ['live', 'Live tracking', 'Where field staff are on the map'],
  ['academy', 'Academy', 'Courses, students, admissions, certificates'],
  ['website', 'Academy website', 'Website pages, news and gallery'],
  ['finance', 'Money: day book and accounts', 'Receipts, payments, invoices, cash and bank'],
  ['finance.entry', 'Money: enter receipts and payments', 'Feed the day book; sees only their own entries, no totals'],
  ['finance.approve', 'Money: approve entries', 'Approve, reject or void receipts, payments and salaries'],
  ['finance.check', 'Money: office check', 'Tick entries against the cash or bank proof'],
  ['payroll', 'Payroll', 'Salaries, advances and loans'],
  ['reports', 'Money reports', 'Profit and loss, commission, branch comparison, exports'],
  ['staff.approve', 'Staff approvals', 'Sign-ups, duty applications, work entries, recruitment'],
  ['users', 'Users', 'Add and edit logins in their branches'],
];

/** Money information and money screens, each with its own switch */
export const MONEY_FEATURES: [key: string, label: string][] = [
  ['money_dashboard', 'Money totals and charts on the dashboard'],
  ['money_rates', 'Rates, pay and margin on duty, client and staff pages'],
  ['daybook', 'Day book (receipts and payments)'],
  ['invoices', 'Client invoices and service invoices'],
  ['accounts', 'Cash and bank balances'],
  ['expenses', 'Expenses'],
  ['reconcile', 'Bank and cash reconciliation'],
  ['transfer', 'Contra and inter-entity transfers'],
  ['staff_bills', 'Staff bills'],
  ['fees_due', 'Academy fees due'],
  ['payroll', 'Payroll'],
  ['salaries', 'Salary register'],
  ['advances', 'Advances and loans'],
  ['management', 'Management dashboard'],
  ['commission', 'Commission and GST report'],
  ['pl', 'Profit and loss report'],
  ['profit_duty', 'Profit by duty report'],
  ['branches_report', 'Branch comparison report'],
  ['exports', 'Tally and GST export'],
  ['commission_rules', 'Commission per service (settings)'],
];

/** Menu keys that share one switch */
const ALIAS: Record<string, string> = { service_invoice: 'invoices', service_list: 'invoices', enquiries_acad: 'enquiries' };
export const featureKey = (menuKey: string) => ALIAS[menuKey] ?? menuKey;

const money = new Set(MONEY_FEATURES.map(([k]) => k));
/** Every other screen in the menu can also be hidden from a role */
export const screenFeatures = (): [string, string][] => {
  const seen = new Set<string>();
  const out: [string, string][] = [];
  for (const i of MENU.filter((s) => s.title !== 'Organisation').flatMap((s) => s.items)) {
    const k = featureKey(i.key);
    if (i.fixed || money.has(k) || seen.has(k)) continue;
    seen.add(k);
    out.push([k, i.label]);
  }
  return out;
};

/** Pages that belong to a feature but do not sit under its menu link */
const EXTRA: [RegExp, string][] = [
  [/^\/transactions\//, 'daybook'],
  [/^\/invoices(\/|$)/, 'invoices'],
  [/^\/clients\/\d+\/statement/, 'invoices'],
  [/^\/accounts\//, 'accounts'],
  [/^\/salaries\//, 'salaries'],
];

let paths: [string, string][] | null = null;
/** The feature a URL belongs to, or null (dashboard, alerts, fixed pages) */
export function featureForPath(path: string): string | null {
  const extra = EXTRA.find(([re]) => re.test(path));
  if (extra) return extra[1];
  paths ??= MENU.flatMap((s) => s.items).filter((i) => !i.fixed && i.href !== '/')
    .map((i) => [i.href, featureKey(i.key)] as [string, string]).sort((a, b) => b[0].length - a[0].length);
  return paths.find(([href]) => path === href || path.startsWith(href + '/'))?.[1] ?? null;
}

export const roleHasByDefault = (role: string, module: string) => {
  const m = MODULES[role] ?? [];
  return m.includes('*') || m.includes(module);
};

export function parseOverrides(raw: string | null | undefined): Overrides {
  try { return raw ? JSON.parse(raw) : {}; } catch { return {}; }
}
