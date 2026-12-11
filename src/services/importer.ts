// Imports staff / clients exported from the old ChatGPT-Sites V1 app (JSON snapshot or CSV with the same headers).
// Idempotent: rows are matched by old ID or phone, so running again updates instead of duplicating.
import type { App } from '../lib/app';
import { phone10 } from '../lib/util';
import { SERVICE_TYPES } from '../lib/config';

const SERVICE_MAP: Record<string, string> = { 'home nurse': 'home_nursing', hm: 'home_maid', 'home maid': 'home_maid', 'baby care': 'baby_care', 'delivery care': 'delivery_care' };

export function parseRows(text: string): Record<string, any>[] {
  const t = text.replace(/^﻿/, '').trim();
  if (t.startsWith('[') || t.startsWith('{')) {
    const j = JSON.parse(t);
    return Array.isArray(j) ? j : j.rows ?? j.data ?? [];
  }
  const rows: string[][] = [];
  let cur: string[] = []; let cell = ''; let q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) {
      if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { cur.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && t[i + 1] === '\n') i++; cur.push(cell); rows.push(cur); cur = []; cell = ''; }
    else cell += ch;
  }
  cur.push(cell); rows.push(cur);
  const head = rows.shift()!.map((h) => h.trim());
  return rows.filter((r) => r.length === head.length).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

export function detect(rows: Record<string, any>[]): 'staff' | 'clients' | null {
  const k = Object.keys(rows[0] ?? {});
  if (k.includes('Nurse ID') || k.includes('First Name')) return 'staff';
  if (k.includes('payerName') || k.includes('serviceType')) return 'clients';
  return null;
}

const clean = (v: any) => { const s = String(v ?? '').replace(/\s+/g, ' ').trim().replace(/^,|,$/g, '').trim(); return s || null; };
const title = (v: any) => { const s = clean(v); return s ? s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase()) : null; };
const dateOnly = (v: any) => { const s = clean(v); if (!s) return null; const d = new Date(s); return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10); };

/**
 * Import one chunk of rows. Uses 3–4 queries per chunk (preload + reserved numbers + one batch),
 * so it stays inside the Workers per-request query limit. The import page sends 200 rows at a time.
 */
export async function importRows(app: App, type: 'staff' | 'clients', rows: Record<string, any>[], branch: { id: number; entity_id: number }, dryRun: boolean) {
  const stats = { created: 0, updated: 0, skipped: 0, errors: [] as string[] };
  const table = type === 'staff' ? 'staff_members' : 'clients';
  const known = new Map<string, number>();
  for (const r of await app.db.all<{ id: number; legacy_id: string | null; phone: string | null }>(`SELECT id, legacy_id, phone FROM ${table} WHERE entity_id = ?`, branch.entity_id)) {
    if (r.legacy_id) known.set('L:' + r.legacy_id, r.id);
    if (r.phone) known.set('P:' + r.phone, r.id);
  }
  const updates: [number, Record<string, any>][] = [];
  const creates: Record<string, any>[] = [];
  rows.forEach((r, i) => {
    try {
      const m = type === 'staff' ? mapStaff(r) : mapClient(r);
      if (!m) { stats.skipped++; return; }
      // match by old ID; phone only when the row has no old ID (different people can share a family phone)
      const id = m.legacy ? known.get('L:' + m.legacy) : m.data.phone ? known.get('P:' + m.data.phone) : undefined;
      if (id) {
        updates.push([id, Object.fromEntries(Object.entries(m.data).filter(([, v]) => v !== null))]);
        stats.updated++;
      } else {
        creates.push({ ...m.data, ...m.extra, legacy_id: m.legacy });
        if (m.legacy) known.set('L:' + m.legacy, -1);
        if (m.data.phone) known.set('P:' + m.data.phone, -1);
        stats.created++;
      }
    } catch (e: any) {
      stats.errors.push(`Row ${i + 2}: ${e.message}`);
      stats.skipped++;
    }
  });
  if (dryRun) return stats;
  const codeField = type === 'staff' ? 'staff_code' : 'client_code';
  const codes = creates.length ? await app.reserveCodes(branch.entity_id, type === 'staff' ? 'ST' : 'CL', creates.length) : [];
  const stmts = [
    ...updates.map(([id, d]) => app.db.updateStmt(table, id, d)),
    ...creates.map((d, i) => app.db.insertStmt(table, { ...d, [codeField]: codes[i], entity_id: branch.entity_id, branch_id: branch.id })),
  ];
  for (let i = 0; i < stmts.length; i += 100) await app.db.batch(stmts.slice(i, i + 100));
  return stats;
}

function mapStaff(r: any) {
  const legacy = clean(r['Nurse ID'] ?? r.legacy_id);
  const first = clean(r['First Name'] ?? r.name) ?? '';
  const last = clean(r['Last Name']) ?? '';
  const oldReg = /^\d+$/.test(last) ? last : null; // V1 kept old register numbers in the last-name column
  const name = title(`${first} ${oldReg ? '' : last}`);
  if (!name) return null;
  const service = SERVICE_MAP[(clean(r['Service Type']) ?? '').toLowerCase()] ?? null;
  const emp = (clean(r.Category) ?? '').toLowerCase();
  const gender = (clean(r.Gender) ?? '').toLowerCase();
  const exp = Number(r['Experience (Years)']);
  return {
    legacy,
    data: {
      name, phone: phone10(r['Phone Number'] ?? r.phone), gender: ['female', 'male'].includes(gender) ? gender : null, dob: dateOnly(r['Date of Birth']),
      designation: service === 'home_maid' ? 'Home Maid' : service === 'baby_care' ? 'Baby Care Attendant' : 'Home Nurse',
      service_type: service, employment: ['permanent', 'temporary', 'trainee'].includes(emp) ? emp : 'temporary',
      languages: clean(r.Languages), experience_years: Number.isFinite(exp) && clean(r['Experience (Years)']) ? Math.min(60, Math.round(exp)) : null,
      address: clean(`${r.Address ?? ''}${r['PIN Code'] ? ' - ' + r['PIN Code'] : ''}`), home_area: title(r.Taluk), district: title(r.City),
      state: title(String(r.State ?? '').replace(/tamilnadu/i, 'Tamil Nadu')),
    } as Record<string, any>,
    extra: { status: 'available', verification: 'pending', joined_on: dateOnly(r['Created Date']), notes: `${oldReg ? `Old register no: ${oldReg}. ` : ''}Imported from V1.` },
  };
}

function mapClient(r: any) {
  const legacy = clean(r.oldNumber ?? r.code ?? r.legacy_id) ?? clean(r.id);
  const payer = title(r.payerName ?? r.name);
  const patient = title(r.name);
  if (!payer) return null;
  return {
    legacy,
    data: {
      name: payer, patient_name: patient !== payer ? patient : null, phone: phone10(r.phone), location: title(r.location),
      service_type: r.serviceType in SERVICE_TYPES ? r.serviceType : null,
    } as Record<string, any>,
    extra: { status: 'active', source: 'V1 import', notes: clean(r.currentStaffName) ? `Staff in V1: ${r.currentStaffName}` : null },
  };
}
