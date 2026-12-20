// Care requirement questions asked per service (on the family's self-fill link and on the client page).
// Answers live in clients.care_json as { [question key]: string | string[] }.
export type Q = { key: string; label: string; kind: 'choice' | 'multi' | 'number' | 'text' | 'date' | 'yesno'; options?: Record<string, string>; max?: number; show?: { key: string; is: string[] } };
export type Group = { key: string; title: string; qs: Q[] };

const YES = { yes: 'Yes', no: 'No' };

export const GROUPS: Record<string, Group> = {
  common: { key: 'common', title: 'When and how long', qs: [
    { key: 'shift', label: 'Hours needed', kind: 'choice', options: { live_in: '24 hours — stays at home', day: 'Day only (12 hours)', night: 'Night only (12 hours)', hourly: 'A few hours a day' } },
    { key: 'start_on', label: 'From which date?', kind: 'date' },
    { key: 'duration', label: 'For how long?', kind: 'choice', options: { under_month: 'Less than a month', one_three: '1–3 months', three_plus: 'More than 3 months', not_sure: 'Not sure yet' } },
  ] },
  home: { key: 'home', title: 'Family and home', qs: [
    { key: 'family_members', label: 'How many members in the family (living in the house)?', kind: 'number' },
    { key: 'care_count', label: 'How many of them need care?', kind: 'number' },
    { key: 'care_whom', label: 'Who needs care? (relation, age)', kind: 'text' },
    { key: 'staff_pref', label: 'Staff preferred', kind: 'choice', options: { female: 'Female', male: 'Male', any: 'Either' } },
    { key: 'language', label: 'Language spoken at home', kind: 'multi', options: { malayalam: 'Malayalam', tamil: 'Tamil', hindi: 'Hindi', english: 'English', kannada: 'Kannada' } },
    { key: 'food_given', label: 'Food for the staff', kind: 'choice', options: { family: 'Given by the family', own: 'Staff cooks own food', none: 'Not given' } },
    { key: 'pets_home', label: 'Pets in the house?', kind: 'yesno', options: YES },
  ] },
  elderly: { key: 'elderly', title: 'Elderly care', qs: [
    { key: 'elder_age', label: 'Age of the elderly person', kind: 'number', max: 120 },
    { key: 'memory', label: 'Memory', kind: 'choice', options: { fine: 'Good', forgetful: 'Forgets sometimes', dementia: 'Needs watching all the time (dementia)' } },
    { key: 'fall_risk', label: 'Has fallen before or may fall?', kind: 'yesno', options: YES },
    { key: 'elder_tasks', label: 'Help needed with', kind: 'multi', options: { company: 'Company and talking', walk: 'Short walks', toilet: 'Toilet', dressing: 'Dressing', meals: 'Meals', medicines: 'Reminding medicines', prayer: 'Taking to prayer / temple / church' } },
    { key: 'lives_alone', label: 'Stays alone during the day?', kind: 'yesno', options: YES },
  ] },
  accident: { key: 'accident', title: 'Accident / after surgery', qs: [
    { key: 'injury', label: 'What happened (e.g. leg fracture, spine surgery)', kind: 'text' },
    { key: 'injury_date', label: 'Date of the accident / surgery', kind: 'date' },
    { key: 'plaster', label: 'Plaster, brace or traction?', kind: 'yesno', options: YES },
    { key: 'wound_care', label: 'Wound dressing needed?', kind: 'yesno', options: YES },
    { key: 'review_visits', label: 'Doctor review visits to attend', kind: 'number' },
  ] },
  institution: { key: 'institution', title: 'Institution duty', qs: [
    { key: 'inst_type', label: 'Type of place', kind: 'choice', options: { hospital: 'Hospital', old_age: 'Old age home', rehab: 'Rehabilitation centre', clinic: 'Clinic', other: 'Other' } },
    { key: 'inst_name', label: 'Name of the place', kind: 'text' },
    { key: 'patients_count', label: 'Patients to be looked after', kind: 'number' },
    { key: 'inst_tasks', label: 'Work', kind: 'multi', options: { ward: 'Ward work', vitals: 'Vitals / charting', medicines: 'Medicines', hygiene: 'Patient hygiene', icu: 'ICU support', night: 'Night duty' } },
    { key: 'uniform', label: 'Uniform given by the place?', kind: 'yesno', options: YES },
  ] },
  maid: { key: 'maid', title: 'Housemaid work', qs: [
    { key: 'maid_for', label: 'The work is for', kind: 'choice', options: { family: 'The whole family', member: 'Only one or some family members', both: 'Mainly one member, plus some family work' } },
    { key: 'maid_member', label: 'Which member(s)? (relation, age)', kind: 'text', show: { key: 'maid_for', is: ['member', 'both'] } },
    { key: 'family_adults', label: 'Adults in the house', kind: 'number' },
    { key: 'family_children', label: 'Children in the house', kind: 'number' },
    { key: 'family_elderly', label: 'Elderly people in the house', kind: 'number' },
    { key: 'maid_duties', label: 'Work to be done', kind: 'multi', options: { cleaning: 'House cleaning', cooking: 'Cooking', dishes: 'Washing dishes', laundry: 'Washing clothes', ironing: 'Ironing', child_minding: 'Looking after children', elder_help: 'Helping an elderly person', grocery: 'Buying groceries', pets: 'Pets', garden: 'Garden / plants' } },
    { key: 'cooking_type', label: 'Cooking', kind: 'choice', options: { veg: 'Vegetarian', non_veg: 'Non-vegetarian too', none: 'No cooking' }, show: { key: 'maid_duties', is: ['cooking'] } },
    { key: 'house_type', label: 'House', kind: 'choice', options: { flat: 'Flat / apartment', house: 'Independent house', villa: 'Large house / villa' } },
    { key: 'floors', label: 'Number of floors', kind: 'number' },
    { key: 'staff_room', label: 'Is there a separate place for the staff to rest?', kind: 'yesno', options: YES },
  ] },
  nursing: { key: 'nursing', title: 'Patient care', qs: [
    { key: 'mobility', label: 'Patient can', kind: 'choice', options: { walks: 'Walk alone', walks_help: 'Walk with help', wheelchair: 'Use a wheelchair only', bedridden: 'Not get up (bedridden)' } },
    { key: 'devices', label: 'Medical needs', kind: 'multi', options: { ryles: "Ryle's tube (feeding tube)", catheter: 'Urine catheter', oxygen: 'Oxygen', trach: 'Tracheostomy', insulin: 'Insulin injections', colostomy: 'Colostomy bag', bedsore: 'Bedsore dressing', diaper: 'Adult diapers' } },
    { key: 'care_tasks', label: 'Care to be given', kind: 'multi', options: { medicines: 'Giving medicines', injections: 'Injections', checks: 'BP / sugar checks', bathing: 'Bathing', feeding: 'Feeding', exercise: 'Exercises / physio', hospital: 'Going with to hospital visits' } },
    { key: 'weight', label: 'Patient weight (about)', kind: 'choice', options: { light: 'Under 50 kg', medium: '50–80 kg', heavy: 'Over 80 kg' } },
    { key: 'night_help', label: 'Does the patient need help at night?', kind: 'yesno', options: YES },
  ] },
  baby: { key: 'baby', title: 'Baby and mother care', qs: [
    { key: 'kids_count', label: 'How many children need care?', kind: 'number' },
    { key: 'kids_ages', label: 'Their ages (e.g. 2 months, 3 years)', kind: 'text' },
    { key: 'baby_care', label: 'Type of care', kind: 'multi', options: { newborn: 'Newborn care', bath: 'Baby bath and oil massage', feeding: 'Feeding / bottle', night: 'Night care', toddler: 'Toddler play and meals', school: 'School drop and pick-up', study: 'Homework help', special: 'Special needs care' } },
    { key: 'expecting', label: 'Is the mother expecting a baby now?', kind: 'yesno', options: YES },
    { key: 'due_date', label: 'Expected delivery date', kind: 'date', show: { key: 'expecting', is: ['yes'] } },
    { key: 'twins', label: 'Twins?', kind: 'yesno', options: YES, show: { key: 'expecting', is: ['yes'] } },
    { key: 'mom_care', label: 'Mother care needed too?', kind: 'yesno', options: YES },
    { key: 'mom_care_type', label: 'Mother care', kind: 'multi', options: { post_delivery: 'After-delivery care', traditional: 'Traditional bath and massage (prasava raksha)', diet: 'Special food / diet cooking', breastfeeding: 'Help with breastfeeding', rest: 'Help so she can rest' }, show: { key: 'mom_care', is: ['yes'] } },
    { key: 'delivery_type', label: 'Delivery', kind: 'choice', options: { normal: 'Normal', c_section: 'Caesarean (C-section)', not_yet: 'Not delivered yet' }, show: { key: 'mom_care', is: ['yes'] } },
    { key: 'baby_health', label: 'Any health needs (e.g. premature, allergies)', kind: 'text' },
  ] },
  hospital: { key: 'hospital', title: 'Hospital', qs: [
    { key: 'hospital_name', label: 'Hospital name', kind: 'text' },
    { key: 'ward', label: 'Ward / room', kind: 'text' },
    { key: 'hospital_days', label: 'Expected days in hospital', kind: 'number' },
  ] },
  physio: { key: 'physio', title: 'Physiotherapy', qs: [
    { key: 'physio_for', label: 'Physiotherapy for (e.g. stroke, knee surgery)', kind: 'text' },
    { key: 'sessions', label: 'Sessions per week', kind: 'number' },
  ] },
};

/** Which question groups each service asks (common is always asked first). */
export const BY_SERVICE: Record<string, string[]> = {
  home_nursing: ['home', 'nursing'], elderly_care: ['home', 'elderly', 'nursing'], accident_support: ['home', 'accident', 'nursing'], nursing_assistance: ['institution'],
  home_maid: ['home', 'maid'], housemaid_nursing: ['home', 'nursing', 'maid'],
  baby_care: ['home', 'baby'], delivery_care: ['home', 'baby'],
  hospital_bystander: ['hospital', 'nursing'], physiotherapy: ['home', 'physio'],
};
export const groupsFor = (service: string | null | undefined): Group[] => ['common', ...(BY_SERVICE[service ?? ''] ?? [])].map((k) => GROUPS[k]);
export const allGroupKeys = Object.keys(GROUPS);

export const parseNeeds = (json: string | null | undefined): Record<string, any> => { try { return JSON.parse(json || '{}') ?? {}; } catch { return {}; } };

/** Read the answers for a service from a form (unknown keys and options are dropped). */
export function readNeeds(service: string | null | undefined, form: FormData, prefix = 'cn_'): Record<string, any> {
  const out: Record<string, any> = {};
  for (const g of groupsFor(service)) for (const q of g.qs) {
    if (q.kind === 'multi') {
      const v = form.getAll(prefix + q.key).map(String).filter((x) => x in (q.options ?? {}));
      if (v.length) out[q.key] = v;
      continue;
    }
    const v = String(form.get(prefix + q.key) ?? '').trim();
    if (!v) continue;
    if (q.kind === 'number') { const n = Number(v); if (Number.isFinite(n) && n >= 0 && n <= (q.max ?? 50)) out[q.key] = Math.round(n); }
    else if (q.kind === 'date') { if (/^\d{4}-\d{2}-\d{2}$/.test(v)) out[q.key] = v; }
    else if (q.kind === 'choice' || q.kind === 'yesno') { if (v in (q.options ?? {})) out[q.key] = v; }
    else out[q.key] = v.slice(0, 200);
  }
  return out;
}

/** Plain-language lines for showing the answers (office, duty page, agreements). */
export function needsSummary(service: string | null | undefined, answers: Record<string, any>): { label: string; value: string }[] {
  const lines: { label: string; value: string }[] = [];
  for (const g of groupsFor(service)) for (const q of g.qs) {
    const v = answers[q.key];
    if (v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)) continue;
    const show = (x: any) => q.options?.[x] ?? String(x);
    lines.push({ label: q.label, value: Array.isArray(v) ? v.map(show).join(', ') : q.kind === 'date' ? String(v).split('-').reverse().join('/') : show(v) });
  }
  return lines;
}
