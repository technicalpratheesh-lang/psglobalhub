// Nurse matching: rank staff for a client, an enquiry or a replacement. Each score comes with plain reasons.
import type { App } from '../lib/app';
import { SERVICE_TYPES } from '../lib/config';
import { addDays, distanceM, today } from '../lib/util';

export type Target = {
  entity_id: number; branch_id?: number | null; lat?: number | null; lng?: number | null;
  area?: string | null; district?: string | null; service_type?: string | null;
  pref_gender?: string | null; pref_language?: string | null; condition?: string | null; exclude?: number | null;
};

export type Match = {
  staff: any; score: number; km: number | null; rating: number | null; reasons: string[]; warnings: string[]; available: boolean;
};

const words = (s: string | null | undefined) =>
  new Set(String(s ?? '').toLowerCase().split(/[^a-zഀ-ൿ஀-௿]+/).filter((w) => w.length >= 4));
const overlap = (a: Set<string>, b: Set<string>) => [...a].filter((w) => b.has(w) || [...b].some((x) => x.startsWith(w.slice(0, 5)) && w.length >= 5));
const GRADE: Record<string, number> = { A: 5, B: 4, 'C+': 3, C: 2 };

export async function rank(app: App, t: Target, opts: { includeBusy?: boolean; limit?: number } = {}): Promise<Match[]> {
  const statuses = opts.includeBusy ? `('available','on_duty','leave')` : `('available')`;
  const staff = await app.db.all(
    `SELECT * FROM staff_members WHERE entity_id = ? AND status IN ${statuses} AND verification != 'rejected' AND id != ? LIMIT 3000`, t.entity_id, t.exclude ?? 0,
  );
  if (!staff.length) return [];
  // review averages (client + office score out of 100)
  const ratings = new Map<number, number>(
    (await app.db.all(`SELECT staff_member_id AS id, AVG(client_score + COALESCE(office_score, 0)) AS avg FROM client_reviews WHERE client_score IS NOT NULL AND staff_member_id IS NOT NULL GROUP BY staff_member_id`))
      .map((r) => [r.id, Number(r.avg)]),
  );
  // where each nurse actually works: home pin, else the latest check-in in the last 90 days
  const lastPos = new Map<number, [number, number]>(
    (await app.db.all(
      `SELECT x.staff_member_id AS id, x.check_in_lat AS lat, x.check_in_lng AS lng FROM attendances x
       WHERE x.check_in_lat IS NOT NULL AND x.date >= ? AND x.id = (SELECT MAX(y.id) FROM attendances y WHERE y.staff_member_id = x.staff_member_id AND y.check_in_lat IS NOT NULL)`,
      addDays(today(), -90),
    )).map((r) => [r.id, [r.lat, r.lng]]),
  );
  const expired = new Set<number>(
    (await app.db.all(
      `SELECT DISTINCT d.staff_member_id AS id FROM staff_documents d WHERE d.doc_type = 'police_clearance' AND d.status = 'valid' AND d.expires_on < ?
       AND NOT EXISTS (SELECT 1 FROM staff_documents n WHERE n.staff_member_id = d.staff_member_id AND n.doc_type = 'police_clearance' AND n.status = 'valid' AND COALESCE(n.expires_on,'9999') >= ?)`,
      today(), today(),
    )).map((r) => r.id),
  );
  const areaWords = words(`${t.area ?? ''} ${t.district ?? ''}`);
  const needWords = words(t.condition);
  const svcWords = words(SERVICE_TYPES[t.service_type ?? ''] ?? t.service_type);
  const langWords = words(t.pref_language);

  const out: Match[] = staff.map((s) => {
    const reasons: string[] = [];
    const warnings: string[] = [];
    let score = 0;

    // distance (30)
    const pos: [number, number] | undefined = s.home_lat != null && s.home_lng != null ? [s.home_lat, s.home_lng] : lastPos.get(s.id);
    const m = t.lat != null && t.lng != null && pos ? distanceM(t.lat, t.lng, pos[0], pos[1]) : null;
    const km = m === null ? null : Math.round(m / 100) / 10;
    if (km !== null) {
      const p = Math.round(30 * Math.max(0, 1 - km / 40));
      score += p;
      reasons.push(`${km} km away${s.home_lat == null ? ' (from last check-in)' : ''}`);
    } else {
      const homeWords = words(`${s.home_area ?? ''} ${s.district ?? ''} ${s.address ?? ''}`);
      const common = overlap(areaWords, homeWords);
      if (t.district && s.district && t.district.toLowerCase().trim() === s.district.toLowerCase().trim()) { score += 15; reasons.push(`same district (${s.district})`); }
      if (common.length) { score += 15; reasons.push(`lives near ${common.slice(0, 2).join(', ')}`); }
      else if (t.branch_id && s.branch_id === t.branch_id) { score += 8; reasons.push('same branch'); }
    }

    // service (15) and care skills (10)
    if (t.service_type && s.service_type === t.service_type) { score += 15; reasons.push(`does ${SERVICE_TYPES[s.service_type] ?? s.service_type}`); }
    else if (t.service_type === 'housemaid_nursing' && ['home_nursing', 'home_maid', 'elderly_care'].includes(s.service_type)) { score += 8; reasons.push(`does ${SERVICE_TYPES[s.service_type]} (part of housemaid cum nursing)`); }
    else if (svcWords.size && overlap(svcWords, words(`${s.designation} ${s.skills}`)).length) { score += 8; reasons.push('related experience'); }
    const skillHits = overlap(needWords, words(s.skills));
    if (skillHits.length) { score += Math.min(10, skillHits.length * 4); reasons.push(`skills: ${skillHits.slice(0, 3).join(', ')}`); }

    // family preferences: gender (15) and language (10)
    if (t.pref_gender) {
      if (s.gender === t.pref_gender) { score += 15; reasons.push(`${s.gender} nurse as preferred`); }
      else warnings.push(`family prefers a ${t.pref_gender} nurse`);
    } else score += 10;
    if (langWords.size) {
      const hit = overlap(langWords, words(s.languages));
      if (hit.length) { score += 10; reasons.push(`speaks ${hit.join(', ')}`); } else warnings.push(`language: ${t.pref_language}`);
    } else score += 6;

    // reviews (15) and experience (5)
    const rating = ratings.has(s.id) ? Math.round(ratings.get(s.id)!) : null;
    if (rating !== null) { score += Math.round(15 * Math.min(100, rating) / 100); reasons.push(`reviews ${rating}/100`); if (rating < 60) warnings.push('low review score'); }
    else score += 8;
    score += GRADE[s.grade] ?? (Number(s.experience_years) >= 3 ? 3 : 1);
    if (Number(s.experience_years) >= 3) reasons.push(`${s.experience_years} yrs experience`);

    // checks
    if (s.verification !== 'verified') { score -= 10; warnings.push('not verified'); }
    if (expired.has(s.id)) { score -= 10; warnings.push('police clearance expired'); }
    if (s.status !== 'available') warnings.push(s.status === 'on_duty' ? 'currently on duty' : 'on leave');

    return { staff: s, score: Math.max(0, Math.min(100, score)), km, rating, reasons, warnings, available: s.status === 'available' };
  });
  out.sort((a, b) => Number(b.available) - Number(a.available) || b.score - a.score || (a.km ?? 999) - (b.km ?? 999));
  return out.slice(0, opts.limit ?? 30);
}
