// The sidebar menu, defined once. Each business (workspace) shows only its own tabs:
// defaults by kind below, and the owner can tick tabs on or off per business (Organisation → Entities → Menu tabs).
import type { Access } from './access';
import { featureKey } from './permissions';

export type Kind = 'care' | 'academy';
export type MenuItem = {
  key: string; href: string; icon: string; label: string;
  can?: (a: Access) => boolean;   // permission (role); a hidden-by-role tab never shows
  kinds?: Kind[];                  // shown by default for these kinds of business (undefined = all)
  fixed?: boolean;                 // always shown, cannot be switched off
};
export type MenuSection = { title: string | null; items: MenuItem[] };

const care: Kind[] = ['care'];
const acad: Kind[] = ['academy'];
const owner = (a: Access) => a.isOwner;

export const MENU: MenuSection[] = [
  { title: null, items: [
    { key: 'dashboard', href: '/', icon: 'layout-dashboard', label: 'Dashboard', fixed: true },
    { key: 'group', href: '/group', icon: 'layout-grid', label: 'All three — side by side', can: (a) => a.isOwner && a.allEntities.length > 1, fixed: true },
    { key: 'live', href: '/live', icon: 'map-pinned', label: 'Live tracking', can: (a) => a.can('live'), kinds: care },
    { key: 'alerts', href: '/alerts', icon: 'bell', label: 'Alerts', fixed: true },
    { key: 'punch', href: '/punch', icon: 'map-pin', label: 'Mark my attendance' },
    { key: 'attendance_report', href: '/attendance-report', icon: 'calendar-days', label: 'Attendance report', can: (a) => a.can('payroll') || a.can('staff.approve') },
    { key: 'attendance_points', href: '/attendance-points', icon: 'locate-fixed', label: 'QR & location attendance', can: (a) => a.can('payroll') || a.can('staff.approve') },
  ] },
  { title: 'Care operations', items: [
    { key: 'enquiries', href: '/m/enquiries', icon: 'inbox', label: 'Enquiries', can: (a) => a.can('care') || a.can('reception'), kinds: care },
    { key: 'clients', href: '/m/clients', icon: 'users', label: 'Clients', can: (a) => a.can('care'), kinds: care },
    { key: 'staff', href: '/m/staff', icon: 'stethoscope', label: 'Staff / nurses', can: (a) => a.can('care'), kinds: care },
    { key: 'duties', href: '/m/duties', icon: 'calendar-check', label: 'Duties', can: (a) => a.can('care'), kinds: care },
    { key: 'match', href: '/match', icon: 'user-search', label: 'Find a nurse', can: (a) => a.can('care'), kinds: care },
    { key: 'duty_review', href: '/duty-review', icon: 'copy-x', label: 'Duty review', can: (a) => a.can('care'), kinds: care },
    { key: 'open_duties', href: '/open-duties', icon: 'briefcase-medical', label: 'Open duties', can: (a) => a.can('care'), kinds: care },
    { key: 'attendance', href: '/attendance-board', icon: 'clipboard-check', label: 'Attendance board', can: (a) => a.can('care'), kinds: care },
    { key: 'care_reports', href: '/care-reports', icon: 'heart-pulse', label: 'Care reports', can: (a) => a.can('care'), kinds: care },
    { key: 'staff_approvals', href: '/staff-approvals', icon: 'user-round-check', label: 'Staff approvals', can: (a) => a.can('staff.approve'), kinds: care },
    { key: 'recruitment', href: '/recruitment', icon: 'user-plus', label: 'Recruitment', can: (a) => a.can('staff.approve'), kinds: care },
    { key: 'performance', href: '/performance', icon: 'trophy', label: 'Performance & incentives', can: (a) => a.can('staff.approve'), kinds: care },
    { key: 'complete', href: '/complete-details', icon: 'user-check', label: 'Complete details', can: (a) => a.can('care'), kinds: care },
    { key: 'home_checks', href: '/home-checks', icon: 'house', label: 'Home checks', can: (a) => a.can('care') && (a.isOwner || ['entity_admin', 'branch_manager'].includes(a.user?.role ?? '')), kinds: care },
    { key: 'details_sent', href: '/details-sent', icon: 'inbox', label: 'Details sent in', can: (a) => a.can('care'), kinds: care },
    { key: 'staff_docs', href: '/staff-documents', icon: 'file-badge', label: 'Staff documents', can: (a) => a.can('care'), kinds: care },
    { key: 'feedback', href: '/feedback', icon: 'message-square-heart', label: 'Client feedback', can: (a) => a.can('care'), kinds: care },
    { key: 'reviews', href: '/m/reviews', icon: 'star', label: 'Reviews & complaints', can: (a) => a.can('care'), kinds: care },
    { key: 'agreements', href: '/agreements', icon: 'file-signature', label: 'Agreements', can: (a) => a.can('care'), kinds: care },
    { key: 'messages', href: '/messages', icon: 'send', label: 'Messages to send', can: (a) => a.can('care') || a.can('finance') || a.can('staff.approve'), kinds: care },
  ] },
  { title: 'DearCare Academy', items: [
    { key: 'enquiries_acad', href: '/m/enquiries', icon: 'inbox', label: 'Enquiries', can: (a) => a.can('academy') || a.can('reception'), kinds: acad },
    { key: 'courses', href: '/m/courses', icon: 'book-open', label: 'Courses', can: (a) => a.can('academy'), kinds: acad },
    { key: 'batches', href: '/m/batches', icon: 'layers', label: 'Batches', can: (a) => a.can('academy'), kinds: acad },
    { key: 'students', href: '/m/students', icon: 'graduation-cap', label: 'Students', can: (a) => a.can('academy'), kinds: acad },
    { key: 'admissions', href: '/m/admissions', icon: 'clipboard-list', label: 'Admissions & fees', can: (a) => a.can('academy'), kinds: acad },
    { key: 'fees_due', href: '/academy/fees', icon: 'indian-rupee', label: 'Fees due', can: (a) => a.can('academy') || a.can('finance'), kinds: acad },
    { key: 'faculty', href: '/m/faculty', icon: 'presentation', label: 'Faculty', can: (a) => a.can('academy'), kinds: acad },
    { key: 'certificates', href: '/m/certificates', icon: 'award', label: 'Certificates', can: (a) => a.can('academy'), kinds: acad },
    { key: 'placements', href: '/m/placements', icon: 'briefcase', label: 'Placements', can: (a) => a.can('academy'), kinds: acad },
    { key: 'student_docs', href: '/academy/documents', icon: 'file-check', label: 'Document verification', can: (a) => a.can('academy'), kinds: acad },
  ] },
  { title: 'Front office', items: [
    { key: 'calls', href: '/m/calls', icon: 'phone', label: 'Call log', can: (a) => a.can('reception') },
    { key: 'visitors', href: '/m/visitors', icon: 'door-open', label: 'Visitors', can: (a) => a.can('reception') },
    { key: 'handovers', href: '/m/handovers', icon: 'repeat', label: 'Shift handover', can: (a) => a.can('reception') },
    { key: 'field_visits', href: '/m/field-visits', icon: 'route', label: 'Field visits', can: (a) => a.can('field'), kinds: care },
  ] },
  { title: 'Finance', items: [
    { key: 'daybook', href: '/m/transactions', icon: 'receipt-indian-rupee', label: 'Day book', can: (a) => a.can('finance') || a.can('finance.entry') },
    { key: 'approvals', href: '/finance/approvals', icon: 'badge-check', label: 'Approvals', can: (a) => a.can('finance'), fixed: true },
    { key: 'office_check', href: '/daybook-check', icon: 'check-check', label: 'Office check', can: (a) => a.can('finance.check') },
    { key: 'transfer', href: '/finance/transfer', icon: 'arrow-left-right', label: 'Contra / inter-entity', can: (a) => a.can('finance') },
    { key: 'staff_bills', href: '/staff-bills', icon: 'receipt', label: 'Staff bills', can: (a) => a.can('finance') || a.can('care'), kinds: care },
    { key: 'service_invoice', href: '/invoices/service/new', icon: 'file-plus-2', label: 'New service invoice', can: (a) => a.can('finance') || a.can('care'), kinds: care },
    { key: 'service_list', href: '/invoices/services', icon: 'list', label: 'Service list & rates', can: (a) => a.can('finance') || a.can('care'), kinds: care },
    { key: 'invoices', href: '/m/invoices', icon: 'file-text', label: 'Client invoices', can: (a) => a.can('finance') || a.can('care'), kinds: care },
    { key: 'accounts', href: '/m/accounts', icon: 'landmark', label: 'Cash & bank', can: (a) => a.can('finance') },
    { key: 'commission_rules', href: '/settings/commission', icon: 'percent', label: 'Commission per service', can: (a) => a.isOwner || a.user?.role === 'entity_admin' },
    { key: 'expenses', href: '/expenses', icon: 'wallet', label: 'Expenses', can: (a) => a.can('finance') },
    { key: 'reconcile', href: '/reconcile', icon: 'scale', label: 'Bank & cash reconciliation', can: (a) => a.can('finance') },
    { key: 'fin_controls', href: '/finance/controls', icon: 'shield-check', label: 'Approval controls', can: owner },
  ] },
  { title: 'Payroll', items: [
    { key: 'payroll', href: '/payroll', icon: 'wallet', label: 'Payroll', can: (a) => a.can('payroll') },
    { key: 'salaries', href: '/m/salaries', icon: 'banknote', label: 'Salary register', can: (a) => a.can('payroll') },
    { key: 'advances', href: '/m/advances', icon: 'hand-coins', label: 'Advances & loans', can: (a) => a.can('payroll') },
    { key: 'work_logs', href: '/work-logs', icon: 'clipboard-pen', label: 'Daily work (internal staff)', can: (a) => a.can('payroll') || a.can('staff.approve'), kinds: care },
  ] },
  { title: 'Reports', items: [
    { key: 'management', href: '/management', icon: 'gauge', label: 'Management dashboard', can: (a) => a.isOwner || a.user?.role === 'entity_admin' },
    { key: 'commission', href: '/reports/commission', icon: 'percent', label: 'Commission & GST', can: (a) => a.can('reports'), kinds: care },
    { key: 'pl', href: '/reports/profit-loss', icon: 'chart-column', label: 'Profit & loss', can: (a) => a.can('reports') },
    { key: 'profit_duty', href: '/reports/profit', icon: 'trending-up', label: 'Profit by duty', can: (a) => a.can('reports'), kinds: care },
    { key: 'branches_report', href: '/reports/branches', icon: 'git-compare', label: 'Branch comparison', can: (a) => a.can('reports') },
    { key: 'risk', href: '/risk', icon: 'shield-alert', label: 'Risk & fraud checks', can: (a) => a.can('reports') },
    { key: 'exports', href: '/exports', icon: 'file-spreadsheet', label: 'Tally / GST export', can: (a) => a.can('reports') && a.can('finance') },
  ] },
  { title: 'Academy website', items: [
    { key: 'web', href: '/website', icon: 'globe', label: 'Website overview', can: (a) => a.can('website'), kinds: acad },
    { key: 'web_pages', href: '/website/settings', icon: 'settings-2', label: 'Pages & contact info', can: (a) => a.can('website'), kinds: acad },
    { key: 'web_upload', href: '/website/upload', icon: 'upload', label: 'Add photos & videos', can: (a) => a.can('website'), kinds: acad },
    { key: 'web_videos', href: '/m/site-videos', icon: 'clapperboard', label: 'Videos', can: (a) => a.can('website'), kinds: acad },
    { key: 'web_posts', href: '/m/site-posts', icon: 'newspaper', label: 'News & updates', can: (a) => a.can('website'), kinds: acad },
    { key: 'web_gallery', href: '/m/site-gallery', icon: 'images', label: 'Gallery', can: (a) => a.can('website'), kinds: acad },
    { key: 'web_testimonials', href: '/m/site-testimonials', icon: 'quote', label: 'Testimonials', can: (a) => a.can('website'), kinds: acad },
    { key: 'web_faqs', href: '/m/site-faqs', icon: 'circle-help', label: 'FAQs', can: (a) => a.can('website'), kinds: acad },
    { key: 'web_partners', href: '/m/site-partners', icon: 'handshake', label: 'Partner logos', can: (a) => a.can('website'), kinds: acad },
    { key: 'web_subscribers', href: '/m/site-subscribers', icon: 'mail', label: 'Subscribers', can: (a) => a.can('website'), kinds: acad },
  ] },
  { title: 'Organisation', items: [
    { key: 'entities', href: '/m/entities', icon: 'building-2', label: 'Entities', can: owner, fixed: true },
    { key: 'org_branches', href: '/m/branches', icon: 'network', label: 'Branches & zones', can: owner, fixed: true },
    { key: 'users', href: '/m/users', icon: 'user-cog', label: 'Users & roles', can: (a) => a.isOwner || a.can('users'), fixed: true },
    { key: 'role_access', href: '/settings/roles', icon: 'key-round', label: 'Roles & access', can: owner, fixed: true },
    { key: 'shifts', href: '/m/shifts', icon: 'clock', label: 'Shifts', can: owner },
    { key: 'audit', href: '/audit', icon: 'scroll-text', label: 'Audit log', can: owner, fixed: true },
    { key: 'import', href: '/import', icon: 'upload', label: 'Data import', can: owner },
    { key: 'backups', href: '/backups', icon: 'database-backup', label: 'Backups', can: owner, fixed: true },
    { key: 'android', href: '/android-app', icon: 'smartphone', label: 'Android app', can: owner, fixed: true },
    { key: 'issues', href: '/issues', icon: 'triangle-alert', label: 'Errors & warnings', can: owner, fixed: true },
    { key: 'test_users', href: '/settings/test-users', icon: 'user-x', label: 'Remove test users', can: owner, fixed: true },
    { key: 'errors', href: '/errors', icon: 'bug', label: 'Errors', can: owner, fixed: true },
    { key: 'test_users', href: '/test-users', icon: 'flask-conical', label: 'Test users', can: owner, fixed: true },
  ] },
];

export const kindOf = (entityKind: string | null | undefined): Kind => (entityKind === 'academy' ? 'academy' : 'care');

/** The owner's on/off choices for one business */
export function overrides(entity: { menu?: string | null } | null | undefined): Record<string, boolean> {
  try { return entity?.menu ? JSON.parse(entity.menu) : {}; } catch { return {}; }
}

/** Is this tab switched on for this business? (before role permissions) */
export function tabOn(item: MenuItem, entity: { kind?: string; menu?: string | null } | null | undefined): boolean {
  if (item.fixed || !entity) return true;
  const o = overrides(entity);
  if (item.key in o) return !!o[item.key];
  return !item.kinds || item.kinds.includes(kindOf(entity.kind));
}

/** Tabs this person sees in the open workspace */
export function visibleMenu(a: Access): MenuSection[] {
  return MENU.map((s) => ({ title: s.title, items: s.items.filter((i) => (!i.can || i.can(a)) && a.sees(featureKey(i.key)) && tabOn(i, a.workspace)) })).filter((s) => s.items.length);
}

/** Quick check used for bottom bar, dashboard shortcuts, etc. */
export function shows(a: Access, key: string): boolean {
  const item = MENU.flatMap((s) => s.items).find((i) => i.key === key);
  return !!item && (!item.can || item.can(a)) && a.sees(featureKey(item.key)) && tabOn(item, a.workspace);
}
