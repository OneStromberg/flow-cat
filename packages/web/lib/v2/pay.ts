import type { SheetsGateway } from '@scourage/sheets-helper';
import {
  listAdjustments, listAssignments, listAttendance, listInstances, listPlaces, listTemplates, listWorkers, normalizePhone, payrollRows, payrollTable, premiumCheck, setHoursApprovedUntil, todayISO,
  updateInstance, type HoursContext, type PayrollContext, type Worker,
} from '@scourage/worklog-core';
import { loadRecords, type RecordRow } from './records';
import { addDays } from './schedule';

export interface PayPerson { phone: string; name: string; hours: number; premium: number; pay: number; extras: number; approvedUntil: string; state: 'fix' | 'ready' | 'approved' }
export interface PayData {
  month: string; from: string;
  /** Last day that counts: the end of the month, or yesterday while the month still runs. '' = nothing to approve yet. */
  until: string;
  people: PayPerson[]; fix: RecordRow[]; premium: Array<{ site: string; hours: number; visits: number }>;
}

export const isMonth = (s: string): boolean => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
export function monthRange(month: string, today: string): { from: string; until: string } {
  const from = `${month}-01`;
  const last = addDays(addDays(from, 31).slice(0, 8) + '01', -1);
  const until = last < today ? last : addDays(today, -1);
  return { from, until: until < from ? '' : until };
}

async function context(gw: SheetsGateway, from: string, until: string, tz: string): Promise<PayrollContext> {
  const range = { from, to: until };
  const [attendance, workers, instances, places, templates, assignments, adjustments] = await Promise.all([
    listAttendance(gw, range), listWorkers(gw), listInstances(gw, range), listPlaces(gw), listTemplates(gw), listAssignments(gw), listAdjustments(gw, range),
  ]);
  // Someone archived in the middle of the month still gets paid for it.
  const due = new Set([...attendance.map((a) => a.employeePhone), ...adjustments.map((a) => a.employeePhone)].map(normalizePhone));
  return {
    attendance, instancesById: new Map(instances.map((i) => [i.id, i])), places, templates, assignments, adjustments, range, tz,
    workers: workers.map((w): Worker => (due.has(w.phone) ? { ...w, active: true } : w)),
  };
}

export async function loadPay(gw: SheetsGateway, month: string, tz: string, now = Date.now()): Promise<PayData> {
  const { from, until } = monthRange(month, todayISO(tz, new Date(now)));
  if (!until) return { month, from, until, people: [], fix: [], premium: [] };
  const [ctx, records] = await Promise.all([context(gw, from, until, tz), loadRecords(gw, { from, to: until }, tz, now)]);
  const fix = records.rows.filter((r) => r.state === 'missing' || r.state === 'noOut').sort((a, b) => a.date.localeCompare(b.date));
  const waiting = new Set(fix.map((r) => normalizePhone(r.phone)));
  const cutoff = new Map(ctx.workers.map((w) => [w.phone, w.hoursApprovedUntil ?? '']));
  const r2 = (n: number) => Math.round(n * 100) / 100;
  const people = payrollRows(ctx).map((r): PayPerson => {
    const approvedUntil = cutoff.get(r.phone) ?? '';
    return {
      phone: r.phone, name: r.name || r.phone, hours: r2(r.hours), premium: r2(r.premiumHours), pay: r.net, extras: r2(r.bonuses - r.penalties), approvedUntil,
      state: waiting.has(r.phone) ? 'fix' : approvedUntil >= until ? 'approved' : 'ready',
    };
  }).filter((p) => p.hours || p.pay || p.extras || p.state === 'fix');
  return { month, from, until, people, fix, premium: premiumCheck(ctx) };
}

/** Approves everyone chosen who has nothing left to fix. Never moves an approval back. Returns the names left out. */
export async function approvePay(gw: SheetsGateway, month: string, phones: string[], tz: string, now = Date.now()): Promise<{ approved: number; skipped: string[] }> {
  const d = await loadPay(gw, month, tz, now);
  const want = new Set(phones.map(normalizePhone));
  let approved = 0;
  const skipped: string[] = [];
  for (const p of d.people.filter((x) => want.has(x.phone))) {
    if (p.state === 'fix') { skipped.push(p.name); continue; }
    if (p.approvedUntil < d.until) await setHoursApprovedUntil(gw, p.phone, d.until);
    approved++;
  }
  return { approved, skipped };
}

export async function payTable(gw: SheetsGateway, month: string, tz: string, now = Date.now()): Promise<{ from: string; until: string; header: string[]; rows: string[][] }> {
  const { from, until } = monthRange(month, todayISO(tz, new Date(now)));
  return { from, until, ...(until ? payrollTable(await context(gw, from, until, tz)) : { header: [], rows: [] }) };
}

/** "The normal rate is right": marks the shifts of this site that would have counted as Shabbat, so nobody is asked again. */
export async function settlePremium(gw: SheetsGateway, month: string, site: string, tz: string, now = Date.now()): Promise<number> {
  const { from, until } = monthRange(month, todayISO(tz, new Date(now)));
  if (!until) return 0;
  const ctx: HoursContext = await context(gw, from, until, tz);
  const ids = new Set(ctx.attendance.filter((a) => premiumCheck({ ...ctx, attendance: [a] }).some((r) => r.site === site)).map((a) => a.instanceId));
  for (const id of ids) await updateInstance(gw, id, { premium: 'off' });
  return ids.size;
}
