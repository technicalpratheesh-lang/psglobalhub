// Small shared UI pieces. Text passed in is translated here (t), so callers can keep plain English.
import type { Child } from 'hono/jsx';
import { label } from '../lib/util';
import { t } from '../i18n';

const TONES: Record<string, string[]> = {
  green: ['active', 'approved', 'paid', 'present', 'verified', 'issued', 'converted', 'completed', 'running', 'eligible', 'placed', 'available', 'live', 'published'],
  amber: ['draft', 'pending', 'follow_up', 'partly_paid', 'half_day', 'submitted', 'planned', 'idle', 'due', 'open', 'contacted', 'leave', 'on_duty', 'registered', 'admitted', 'late'],
  red: ['rejected', 'cancelled', 'absent', 'lost', 'revoked', 'dropped', 'failed', 'void', 'inactive', 'offline', 'not_eligible', 'overdue', 'critical'],
  blue: ['history', 'new'],
};
const CLS: Record<string, string> = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200', amber: 'bg-amber-50 text-amber-700 ring-amber-200',
  red: 'bg-rose-50 text-rose-700 ring-rose-200', slate: 'bg-slate-50 text-slate-600 ring-slate-200', blue: 'bg-sky-50 text-sky-700 ring-sky-200',
};
const DOT: Record<string, string> = { green: 'bg-emerald-500', amber: 'bg-amber-500', red: 'bg-rose-500', slate: 'bg-slate-400', blue: 'bg-sky-500' };

export function Badge({ v, tone }: { v: string | null | undefined; tone?: string }) {
  const k = tone ?? Object.keys(TONES).find((x) => TONES[x].includes(String(v))) ?? 'slate';
  return <span class={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${CLS[k] ?? CLS.slate}`}><span class={`h-1.5 w-1.5 rounded-full ${DOT[k] ?? DOT.slate}`}></span>{label(v)}</span>;
}

export function Icon({ name, cls = '' }: { name: string; cls?: string }) {
  return <i data-lucide={name} class={cls}></i>;
}

export function Card({ title, right, children, cls = '', icon }: { title?: string; right?: Child; children?: Child; cls?: string; icon?: string }) {
  return (
    <div class={`card ${cls}`}>
      {title ? <div class="flex items-center gap-2 border-b border-slate-100 px-4 py-3">{icon ? <i data-lucide={icon} class="h-4 w-4 text-teal-600"></i> : null}<h2 class="font-semibold text-slate-800">{t(title)}</h2><div class="ml-auto text-sm">{right}</div></div> : null}
      {children}
    </div>
  );
}

const TONE_TEXT: Record<string, string> = { slate: 'text-slate-800', red: 'text-rose-600', green: 'text-emerald-700', amber: 'text-amber-600', teal: 'text-teal-700', blue: 'text-sky-700' };
const TONE_HEX: Record<string, string> = { slate: '#64748b', red: '#e11d48', green: '#059669', amber: '#d97706', teal: '#14a38b', blue: '#0284c7' };

export function Stat({ label: l, value, sub, href, tone = 'slate', icon }: { label: string; value: Child; sub?: Child; href?: string; tone?: string; icon?: string }) {
  return (
    <a href={href ?? '#'} class="card kpi group block p-4 transition hover:-translate-y-0.5 hover:shadow-md" style={`--k:${TONE_HEX[tone] ?? TONE_HEX.slate}`}>
      <div class="flex items-center gap-2">
        {icon ? <span class="grid h-8 w-8 place-items-center rounded-lg" style={`background:${TONE_HEX[tone]}1a;color:${TONE_HEX[tone]}`}><i data-lucide={icon} class="h-4 w-4"></i></span> : null}
        <div class="text-xs font-medium text-slate-500">{t(l)}</div>
      </div>
      <div class={`mt-2 text-2xl font-bold tracking-tight ${TONE_TEXT[tone] ?? TONE_TEXT.slate}`}>{value}</div>
      {sub ? <div class="mt-0.5 text-xs text-slate-500">{sub}</div> : null}
    </a>
  );
}

/** A form that POSTs (with confirm) rendered as a button */
export function PostButton({ action, text, style = 'g', confirm, fields = {}, cls = '' }: { action: string; text: Child; style?: 'p' | 'g' | 'd'; confirm?: string; fields?: Record<string, any>; cls?: string }) {
  return (
    <form method="post" action={action} class="inline" data-confirm={confirm ? t(confirm) : undefined} data-danger={confirm && style === 'd' ? '1' : undefined}>
      {Object.entries(fields).map(([k, v]) => <input type="hidden" name={k} value={String(v ?? '')} />)}
      <button class={`btn btn-${style} ${cls}`}>{typeof text === 'string' ? t(text) : text}</button>
    </form>
  );
}

export function Select({ name, options, value, required, cls = 'inp', empty = '—' }: { name: string; options: Record<string, string>; value?: any; required?: boolean; cls?: string; empty?: string | false }) {
  return (
    <select name={name} class={cls} required={required}>
      {empty !== false && !required ? <option value="">{empty}</option> : null}
      {Object.entries(options).map(([k, v]) => <option value={k} selected={String(value ?? '') === String(k)}>{t(v)}</option>)}
    </select>
  );
}

export function Empty({ cols = 9, text = 'Nothing here yet.' }: { cols?: number; text?: string }) {
  return <tr><td colspan={cols} class="py-8 text-center text-sm text-slate-500"><i data-lucide="inbox" class="mx-auto mb-1 block h-6 w-6 opacity-40"></i>{t(text)}</td></tr>;
}
