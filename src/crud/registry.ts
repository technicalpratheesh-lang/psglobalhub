// Every module screen, by URL slug (/m/<slug>). Add a resource here to give it list/form/detail pages.
import type { Resource } from './types';
import { enquiries, clients, staff, duties, invoices, reviews } from './resources/care';
import { calls, visitors, handovers, fieldVisits } from './resources/reception';
import { accounts, transactions, salaries, advances } from './resources/finance';
import { courses, batches, students, admissions, faculty, certificates, placements } from './resources/academy';
import { entities, branches, users, shifts } from './resources/org';

const ALL: Resource[] = [
  enquiries, clients, staff, duties, invoices, reviews,
  calls, visitors, handovers, fieldVisits,
  accounts, transactions, salaries, advances,
  courses, batches, students, admissions, faculty, certificates, placements,
  entities, branches, users, shifts,
];

export const REGISTRY: Record<string, Resource> = Object.fromEntries(ALL.map((r) => [r.slug, r]));
