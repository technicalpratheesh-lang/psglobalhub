// Small shared UI pieces.
import type { Child } from 'hono/jsx';
import { label } from '../lib/util';

const TONES: Record<string, string[]> = {
  green: ['active', 'approved', 'paid', 'present', 'verified', 'issued', 'converted', 'completed', 'running', 'eligible', 'placed', 'available', 'live'],
  amber: ['draft', 'pending', 'follow_up', 'partly_paid', 'half_day', 'submitted', 'planned', 'idle', 'due', 'open', 'contacted', 'leave', 'on_duty', 'registered', 'admitted', 'late'],
  red: ['rejected', 'cancelled', 'absent', 'lost', 'revoked', 'dropped', 'failed', 'void', 'inactive', 'offline', 'not_eligible', 'overdue', 'critical'],
};
const CLS: Record<string, string> = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200', amber: 'bg-amber-50 text-amber-700 ring-amber-200',
  red: 'bg-rose-50 text-rose-700 ring-rose-200', slate: 'bg-slate-50 text-slate-600 ring-slate-200', blue: 'bg-sky-50 text-sky-700 ring-sky-200',
};

export function Badge({ v, tone }: { v: string | null | undefined; tone?: string }) {
  const t = tone ?? Object.keys(TONES).find((k) => TONES[k].includes(String(v))) ?? 'slate';
  return <span class={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${CLS[t] ?? CLS.slate}`}>{label(v)}</span>;
}

export function Icon({ name, cls = '' }: { name: string; cls?: string }) {
  return <i data-lucide={name} class={cls}></i>;
}

export function Card({ title, right, children, cls = '' }: { title?: string; right?: Child; children?: Child; cls?: string }) {
  return (
    <div class={`card ${cls}`}>
      {title ? <div class="flex items-center gap-2 p-4"><h2 class="font-semibold">{title}</h2><div class="ml-auto">{right}</div></div> : null}
      {children}
    </div>
  );
}

export function Stat({ label: l, value, sub, href, tone = 'slate' }: { label: string; value: Child; sub?: Child; href?: string; tone?: string }) {
  const tones: Record<string, string> = { slate: 'text-slate-800', red: 'text-rose-600', green: 'text-emerald-700', amber: 'text-amber-600', teal: 'text-teal-700' };
  return (
    <a href={href ?? '#'} class="card block p-4 hover:shadow-sm">
      <div class="text-xs uppercase tracking-wide text-slate-500">{l}</div>
      <div class={`mt-1 text-2xl font-semibold ${tones[tone]}`}>{value}</div>
      {sub ? <div class="mt-0.5 text-xs text-slate-500">{sub}</div> : null}
    </a>
  );
}

/** A form that POSTs (with confirm) rendered as a button */
export function PostButton({ action, text, style = 'g', confirm, fields = {}, cls = '' }: { action: string; text: Child; style?: 'p' | 'g' | 'd'; confirm?: string; fields?: Record<string, any>; cls?: string }) {
  return (
    <form method="post" action={action} class="inline" onsubmit={confirm ? `return confirm(${JSON.stringify(confirm)})` : undefined}>
      {Object.entries(fields).map(([k, v]) => <input type="hidden" name={k} value={String(v ?? '')} />)}
      <button class={`btn btn-${style} ${cls}`}>{text}</button>
    </form>
  );
}

export function Select({ name, options, value, required, cls = 'inp', empty = '—' }: { name: string; options: Record<string, string>; value?: any; required?: boolean; cls?: string; empty?: string | false }) {
  return (
    <select name={name} class={cls} required={required}>
      {empty !== false && !required ? <option value="">{empty}</option> : null}
      {Object.entries(options).map(([k, v]) => <option value={k} selected={String(value ?? '') === String(k)}>{v}</option>)}
    </select>
  );
}

export function Empty({ cols = 9, text = 'Nothing here yet.' }: { cols?: number; text?: string }) {
  return <tr><td colspan={cols} class="py-6 text-center text-slate-500">{text}</td></tr>;
}
