// One search box for the whole workspace: clients, staff, duties, enquiries, students, faculty.
import { featureForPath } from '../lib/permissions';
import { t } from '../i18n';
import { router, auth } from './_shared';
import { page } from '../lib/render';
import { REGISTRY } from '../crud/registry';
import { quickSearch, searchWords } from '../crud/engine';
import { dmy, label } from '../lib/util';

const r = router();

type Group = { slug: string; title: string; icon: string; select: string; main: (x: any) => string; sub: (x: any) => string };

const GROUPS: Group[] = [
  { slug: 'clients', title: 'Clients', icon: 'users', select: 't.name, t.phone, t.client_code, t.patient_name, t.location, t.status',
    main: (x) => x.name, sub: (x) => [x.client_code, x.phone, x.patient_name ? `${t('Patient')}: ${x.patient_name}` : '', x.location, label(x.status)].filter(Boolean).join(' · ') },
  { slug: 'staff', title: 'Staff / nurses', icon: 'stethoscope', select: 't.name, t.phone, t.staff_code, t.designation, t.home_area, t.status',
    main: (x) => x.name, sub: (x) => [x.staff_code, x.phone, x.designation, x.home_area, label(x.status)].filter(Boolean).join(' · ') },
  { slug: 'duties', title: 'Duties', icon: 'calendar-check', select: 't.duty_code, t.start_date, t.end_date, t.status, c.name AS client_name, s.name AS staff_name',
    main: (x) => `${x.duty_code ?? ''} · ${x.client_name}`, sub: (x) => [x.staff_name, `${dmy(x.start_date)}${x.end_date ? ' – ' + dmy(x.end_date) : ''}`, label(x.status)].filter(Boolean).join(' · ') },
  { slug: 'enquiries', title: 'Enquiries', icon: 'phone-incoming', select: 't.name, t.phone, t.enquiry_code, t.location, t.status',
    main: (x) => x.name, sub: (x) => [x.enquiry_code, x.phone, x.location, label(x.status)].filter(Boolean).join(' · ') },
  { slug: 'students', title: 'Students', icon: 'graduation-cap', select: 't.name, t.phone, t.student_code, t.status',
    main: (x) => x.name, sub: (x) => [x.student_code, x.phone, label(x.status)].filter(Boolean).join(' · ') },
  { slug: 'faculty', title: 'Faculty', icon: 'presentation', select: 't.name, t.phone, t.faculty_code, t.status',
    main: (x) => x.name, sub: (x) => [x.faculty_code, x.phone, label(x.status)].filter(Boolean).join(' · ') },
];

r.get('/search', auth, async (c) => {
  const app = c.get('app');
  const q = (c.req.query('q') ?? '').trim();
  const groups = GROUPS.filter((g) => REGISTRY[g.slug] && app.can(REGISTRY[g.slug].module) && app.access.sees(featureForPath(`/m/${g.slug}`) ?? ''));
  const results = q && searchWords(q).length
    ? await Promise.all(groups.map(async (g) => ({ g, rows: await quickSearch(app, REGISTRY[g.slug], q, g.select, 8) })))
    : [];
  const found = results.filter((x) => x.rows.length);
  return page(app, 'Search', (
    <>
      <h1 class="mb-4 text-xl font-semibold">{t('Search')}</h1>
      <form method="get" action="/search" class="card mb-5 flex gap-2 p-3">
        <div class="relative flex-1"><i data-lucide="search" class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"></i>
          <input name="q" value={q} autofocus class="inp !pl-9" placeholder={t('Name, mobile number, code, place…')} /></div>
        <button class="btn btn-p">{t('Search')}</button>
      </form>
      {!q ? <p class="text-sm text-slate-500">{t('Searches clients, staff, duties, enquiries, students and faculty in this workspace.')}</p>
        : !found.length ? <div class="card p-8 text-center text-slate-500">{t('Nothing found for')} “{q}”.</div>
        : <div class="grid gap-4 lg:grid-cols-2">
          {found.map(({ g, rows }) => (
            <div class="card overflow-hidden">
              <div class="flex items-center gap-2 border-b border-slate-100 px-4 py-2.5 font-semibold"><i data-lucide={g.icon} class="h-4 w-4 text-teal-600"></i>{t(g.title)}
                <a href={`/m/${g.slug}?q=${encodeURIComponent(q)}`} class="ml-auto text-xs font-normal text-teal-700">{rows.length >= 8 ? t('See all') : t('Open list')} →</a></div>
              <div class="divide-y divide-slate-100">
                {rows.map((x: any) => (
                  <a href={`/m/${g.slug}/${x.id}`} class="block px-4 py-2.5 hover:bg-slate-50"><div class="font-medium">{g.main(x)}</div><div class="text-xs text-slate-500">{g.sub(x)}</div></a>
                ))}
              </div>
            </div>
          ))}
        </div>}
    </>
  ));
});

export default r;
