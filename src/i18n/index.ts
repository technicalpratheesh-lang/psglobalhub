// Interface languages. English text is the key; ml.ts / ta.ts hold the translations.
// t('Save') → 'സേവ് ചെയ്യുക' for a Malayalam user. Missing entries fall back to English, so a new
// screen never breaks — add its strings to ml.ts and ta.ts when you can (see AGENTS.md).
import { getContext } from 'hono/context-storage';
import ML from './ml';
import TA from './ta';

export const LANGS = { en: 'English', ml: 'മലയാളം', ta: 'தமிழ்' } as const;
export type Lang = keyof typeof LANGS;
const DICT: Record<string, Record<string, string>> = { ml: ML, ta: TA };

export function isLang(v: unknown): v is Lang {
  return v === 'en' || v === 'ml' || v === 'ta';
}

/** Language of the current request (English outside a request, e.g. cron jobs) */
export function currentLang(): Lang {
  try {
    const l = (getContext() as any).var?.app?.lang;
    return isLang(l) ? l : 'en';
  } catch {
    return 'en';
  }
}

/** Translate. Placeholders: t('{label} is required.', { label: 'Name' }) */
export function t(s: string, vars?: Record<string, string | number>, lang: Lang = currentLang()): string {
  let out = lang === 'en' ? s : DICT[lang][s] ?? s;
  if (vars) out = out.replace(/\{(\w+)\}/g, (_m, k) => (k in vars ? String(vars[k]) : `{${k}}`));
  return out;
}

/** Translate only when the whole string is a known entry (safe for data that may be free text) */
export function tMaybe(s: string | null | undefined): string {
  if (s === null || s === undefined) return '';
  return t(String(s));
}

const ENTITY: Record<string, string> = { '&amp;': '&', '&#39;': "'", '&quot;': '"', '&lt;': '<', '&gt;': '>' };
const decode = (s: string) => s.replace(/&(amp|#39|quot|lt|gt);/g, (m) => ENTITY[m]);
const encode = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Translate exact-match text nodes and placeholder/title/aria-label attributes in rendered HTML (skips <script>/<style>). */
export function translateHtml(html: string, lang: Lang): string {
  const d = DICT[lang];
  if (!d) return html;
  const parts = html.split(/(<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>)/i);
  return parts.map((part, i) => {
    if (i % 2 === 1) return part;
    return part
      .replace(/>([^<>]+)</g, (m, text: string) => {
        const key = decode(text).trim();
        if (!key || !(key in d)) return m;
        const lead = text.match(/^\s*/)![0], trail = text.match(/\s*$/)![0];
        return `>${lead}${encode(d[key])}${trail}<`;
      })
      .replace(/\b(placeholder|title|aria-label)="([^"]+)"/g, (m, attr: string, val: string) => {
        const key = decode(val).trim();
        return key in d ? `${attr}="${encode(d[key]).replace(/"/g, '&quot;')}"` : m;
      });
  }).join('');
}
