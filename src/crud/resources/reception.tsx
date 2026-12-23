// Front office: call log, visitor register, shift handover; field visits & claims.
import { F } from '../fields';
import { Opt } from '../options';
import { resource } from '../types';
import { CALL_PURPOSES, FIELD_ALLOWANCE, VISIT_TYPES } from '../../lib/config';
import { dmy, enumOptions, inr, label, nowUtc, utcToIstLocal } from '../../lib/util';
import { Badge } from '../../views/ui';

const two = (a: any, b: any) => <>{a ?? '—'}<div class="text-xs text-slate-500">{b ?? ''}</div></>;
const nowLocal = () => utcToIstLocal(nowUtc());

export const calls = resource({
  slug: 'calls', table: 'call_logs', title: 'Call log', singular: 'Call', module: 'reception', orderBy: 't.called_at DESC',
  search: ['t.phone', 't.caller_name'], select: ', u.name AS user_name', joins: 'LEFT JOIN users u ON u.id = t.user_id',
  fields: () => [
    F.select('direction', 'Direction', enumOptions(['incoming', 'outgoing', 'missed']), { required: true, default: 'incoming' }),
    F.datetime('called_at', 'Time', { required: true, default: nowLocal() }),
    F.tel('phone', 'Phone', { required: true }),
    F.text('caller_name', 'Name'),
    F.select('purpose', 'Purpose', CALL_PURPOSES),
    F.number('duration_sec', 'Duration (seconds)', { integer: true }),
    F.select('enquiry_id', 'Linked enquiry', Opt.enquiries),
    F.bool('verified', 'Matched with telephony / call record', { help: 'Leave unticked for self-reported calls.' }),
    F.textarea('notes', 'Notes'),
  ],
  columns: [
    { key: 'called_at', label: 'Time', render: (r) => dmy(r.called_at, true) },
    { key: 'direction', label: '', render: (r) => <Badge v={r.direction} tone={({ incoming: 'green', outgoing: 'blue', missed: 'red' } as any)[r.direction]} /> },
    { key: 'phone', label: 'Caller', render: (r) => two(r.caller_name || '—', r.phone) },
    { key: 'purpose', label: 'Purpose', render: (r) => CALL_PURPOSES[r.purpose] ?? '—' },
    { key: 'user_name', label: 'Logged by' },
    { key: 'verified', label: 'Verified', render: (r) => (r.verified ? '✔' : <span class="text-xs text-slate-400">self-reported</span>) },
  ],
  filters: { direction: ['Direction', enumOptions(['incoming', 'outgoing', 'missed'])], purpose: ['Purpose', CALL_PURPOSES] },
  beforeSave: async (app, d, rec) => { if (!rec) d.user_id = app.user!.id; },
  actions: (_a, r) => (r.enquiry_id ? [] : [{ label: 'Create enquiry', href: `/m/enquiries/new?phone=${encodeURIComponent(r.phone)}&name=${encodeURIComponent(r.caller_name ?? '')}&source=call`, style: 'p' }]),
  display: (r) => `${label(r.direction)} · ${r.phone}`,
});

export const visitors = resource({
  slug: 'visitors', table: 'visitors', title: 'Visitor register', singular: 'Visitor', module: 'reception', orderBy: 't.in_at DESC', search: ['t.name', 't.phone'], hasCreatedBy: true,
  fields: () => [
    F.text('name', 'Visitor name', { required: true }),
    F.tel('phone', 'Phone'),
    F.text('purpose', 'Purpose'),
    F.text('meeting_with', 'Meeting with'),
    F.datetime('in_at', 'In time', { required: true, default: nowLocal() }),
    F.datetime('out_at', 'Out time'),
  ],
  columns: [
    { key: 'in_at', label: 'In', render: (r) => dmy(r.in_at, true) },
    { key: 'name', label: 'Visitor', render: (r) => two(r.name, r.phone) },
    { key: 'purpose', label: 'Purpose' },
    { key: 'meeting_with', label: 'Meeting' },
    { key: 'out_at', label: 'Out', render: (r) => (r.out_at ? dmy(r.out_at, true) : <Badge v="inside" tone="amber" />) },
  ],
  actions: (_a, r) => (r.out_at ? [] : [{ label: 'Mark out now', href: `/visitors/${r.id}/out`, post: true, style: 'p' }]),
  display: (r) => r.name,
});

export const handovers = resource({
  slug: 'handovers', table: 'shift_handovers', title: 'Shift handovers', singular: 'Handover', module: 'reception', canEdit: false,
  search: ['fu.name', 'tu.name', 't.summary', 't.pending_tasks'],
  select: ', fu.name AS from_name, tu.name AS to_name, s.name AS shift_name', joins: 'JOIN users fu ON fu.id = t.from_user_id LEFT JOIN users tu ON tu.id = t.to_user_id LEFT JOIN shifts s ON s.id = t.shift_id',
  fields: () => [
    F.select('shift_id', 'Shift ending', Opt.shifts),
    F.select('to_user_id', 'Handing over to', (app) => Opt.users(app, ['reception', 'care_coordinator', 'branch_manager', 'finance']), { required: true }),
    F.textarea('summary', 'Shift summary (calls, enquiries, dispatches)', { required: true }),
    F.textarea('pending_tasks', 'Pending tasks for next shift'),
  ],
  columns: [
    { key: 'created_at', label: 'Handed over', render: (r) => dmy(r.created_at, true) },
    { key: 'from_name', label: 'From' },
    { key: 'to_name', label: 'To' },
    { key: 'shift_name', label: 'Shift' },
    { key: 'acknowledged_at', label: 'Acknowledged', render: (r) => (r.acknowledged_at ? dmy(r.acknowledged_at, true) : <Badge v="pending" />) },
  ],
  beforeSave: async (app, d) => { d.from_user_id = app.user!.id; },
  afterSave: async (app, id, d) => {
    await app.alert('handover', `Shift handover from ${app.user!.name} waiting for you`, { user_id: Number(d.to_user_id), entity_id: d.entity_id, branch_id: d.branch_id, level: 'warning', url: `/m/handovers/${id}` });
  },
  actions: (app, r) => (!r.acknowledged_at && (r.to_user_id === app.user!.id || app.access.isOwner) ? [{ label: 'Acknowledge & take over', href: `/handovers/${r.id}/ack`, post: true, style: 'p' }] : []),
  display: (r) => `Handover · ${dmy(r.created_at, true)}`,
});

export const fieldVisits = resource({
  slug: 'field-visits', table: 'field_visits', title: 'Field visits & claims', singular: 'Field visit', module: 'field', orderBy: 't.started_at DESC',
  search: ['u.name', 'c.name', 'c.phone', 't.institution', 't.outcome'],
  select: ', u.name AS user_name, c.name AS client_name', joins: 'JOIN users u ON u.id = t.user_id LEFT JOIN clients c ON c.id = t.client_id',
  fields: () => [
    F.select('user_id', 'Coordinator', (app) => Opt.users(app, ['field_coordinator', 'care_coordinator', 'branch_manager']), { required: true }),
    F.select('work_type', 'Work type', VISIT_TYPES, { required: true }),
    F.select('client_id', 'Client', Opt.clients),
    F.text('institution', 'Institution / place'),
    F.datetime('started_at', 'Start', { required: true, default: nowLocal() }),
    F.datetime('ended_at', 'End'),
    F.textarea('outcome', 'Outcome'),
    F.file('evidence_key', 'Evidence (photo / document)'),
    F.date('follow_up_on', 'Follow-up date'),
    F.number('claim_amount', 'Claim (₹)', { default: FIELD_ALLOWANCE.perVisit }),
  ],
  columns: [
    { key: 'started_at', label: 'Date', render: (r) => dmy(r.started_at, true) },
    { key: 'user_name', label: 'Coordinator' },
    { key: 'work_type', label: 'Work', render: (r) => two(VISIT_TYPES[r.work_type] ?? r.work_type, r.client_name ?? r.institution) },
    { key: 'gps', label: 'GPS', render: (r) => (r.start_lat ? <a target="_blank" class="text-teal-700 underline" href={`https://www.google.com/maps?q=${r.start_lat},${r.start_lng}`}>map</a> : <span class="text-xs text-amber-600">no GPS</span>) },
    { key: 'claim_amount', label: 'Claim', render: (r) => inr(r.claim_amount) },
    { key: 'status', label: 'Status', render: (r) => <Badge v={r.status} /> },
  ],
  filters: { status: ['Status', enumOptions(['open', 'submitted', 'approved', 'rejected'])], work_type: ['Work type', VISIT_TYPES] },
  beforeSave: async (_app, d, rec) => { if (!rec) d.status = 'submitted'; },
  actions: (app, r) => (r.status === 'submitted' && app.access.mayApprove('money') ? [
    { label: 'Approve claim', href: `/field-visits/${r.id}/approved`, post: true, style: 'p' },
    { label: 'Reject', href: `/field-visits/${r.id}/rejected`, post: true, style: 'd', confirm: 'Reject this claim?' },
  ] : []),
  display: (r) => `${VISIT_TYPES[r.work_type] ?? 'Visit'} · ${dmy(r.started_at)}`,
});
