import type { SheetsGateway } from '@scourage/sheets-helper';
import {
  effectiveWorkedTimes, listAssignments, listAttendance, listHolidays, listInstances, listPlaces, listWorkers, localWallClockToUTC, normalizePhone, resolveRounding, shiftAttendance, shiftEndMs, todayISO,
} from '@scourage/worklog-core';
import { formatHmInTz } from '../format-time';
import { isWeekend } from './schedule';

export type ReportMode = 'actual' | 'planned' | 'both';
export const ROUNDS = [0, 5, 10, 15, 30] as const;
/** rounded: shown as planned, `was` keeps the recorded time. off: further from the plan than the limit, kept as recorded. */
export interface TimeCell { text: string; look: '' | 'rounded' | 'off'; was: string }
export interface ReportRow { key: string; date: string; special: boolean; holiday: string; site: string; name: string; planned: string; in: TimeCell; out: TimeCell; hours: number; note: string }
export interface ReportData { title: string; rows: ReportRow[]; total: number; payRounding: string[] }
export interface ReportAsk { phone?: string; site?: string; from: string; to: string; mode: ReportMode; round: number }

const MIN = 60_000;
const r2 = (n: number) => Math.round(n * 100) / 100;
const minute = (ms: number) => Math.floor(ms / MIN) * MIN;
/** Same limit the payroll uses to tell hours a manager typed from hours worked out of the times. */
const TYPED = 0.02;

function cell(actual: number, plan: number, round: number, tz: string): TimeCell {
  const show = (ms: number) => formatHmInTz(new Date(ms).toISOString(), tz);
  const diff = Math.abs(minute(actual) - minute(plan));
  if (!round || !Number.isFinite(plan) || diff === 0) return { text: show(actual), look: '', was: '' };
  return diff <= round * MIN ? { text: show(plan), look: 'rounded', was: show(actual) } : { text: show(actual), look: 'off', was: '' };
}

/**
 * Hours of one guard or one site, by recorded times, by plan, or side by side, optionally rounded to the plan. Only a view:
 * payroll keeps each site's own rule. Hours never start before the planned start, the same as in payroll.
 */
export async function loadReport(gw: SheetsGateway, ask: ReportAsk, tz: string, now = Date.now()): Promise<ReportData> {
  const { from, mode } = ask, round = (ROUNDS as readonly number[]).includes(ask.round) ? ask.round : 0;
  const today = todayISO(tz, new Date(now)), to = ask.to > today ? today : ask.to;
  const [attendance, workers, instances, assignments, places, holidays] = await Promise.all([
    listAttendance(gw, { from, to }), listWorkers(gw), listInstances(gw, { from, to }), listAssignments(gw), listPlaces(gw), listHolidays(gw),
  ]);
  const phone = normalizePhone(ask.phone ?? '');
  const byId = new Map(instances.map((i) => [i.id, i]));
  const workerOf = new Map(workers.map((w) => [normalizePhone(w.phone), w]));
  const placeOf = new Map(places.map((p) => [p.name, p]));
  const holiday = new Map(holidays.map((h) => [h.date, h.name]));
  const absent = new Set(assignments.filter((a) => a.confirmed === 'no').map((a) => `${a.instanceId}|${normalizePhone(a.employeePhone)}`));
  const payRounding = new Set<string>();

  const rows: ReportRow[] = [];
  let total = 0;
  const visits = shiftAttendance({ instances, assignments: assignments.filter((a) => byId.has(a.instanceId)), attendance, manual: [], now, tz })
    .filter((r) => (phone ? normalizePhone(r.phone) === phone : r.location === ask.site) && r.ended)
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start) || a.phone.localeCompare(b.phone));
  for (const v of visits) {
    const a = v.attendance, i = byId.get(v.instanceId), worker = workerOf.get(normalizePhone(v.phone));
    if (!a && absent.has(`${v.instanceId}|${normalizePhone(v.phone)}`)) continue; // did not work it
    const start = i ? Date.parse(localWallClockToUTC(i.date, i.start, tz)) : NaN, end = i ? shiftEndMs(i.date, i.start, i.end, tz) : NaN;
    const empty: TimeCell = { text: '–', look: '', was: '' };
    const row: ReportRow = {
      key: v.key, date: v.date, special: isWeekend(v.date) || holiday.has(v.date), holiday: holiday.get(v.date) ?? '', site: v.location || '–', name: worker?.name || v.phone,
      planned: i ? `${i.start}–${i.end}` : '–', in: empty, out: empty, hours: 0, note: '',
    };
    if (!a) row.note = 'No record';
    else if (!a.checkOutAt) { row.note = 'No check-out'; row.in = cell(Date.parse(a.checkInAt), start, round, tz); }
    else {
      const inMs = Date.parse(a.checkInAt), outMs = Date.parse(a.checkOutAt);
      row.in = cell(inMs, start, round, tz);
      row.out = cell(outMs, end, round, tz);
      const typed = a.status === 'corrected' && Math.abs((Number(a.hours) || 0) - (outMs - inMs) / 3_600_000) > TYPED;
      const worked = effectiveWorkedTimes({
        scheduledStart: i ? new Date(start).toISOString() : '', scheduledEnd: i ? new Date(end).toISOString() : '', checkIn: a.checkInAt, checkOut: a.checkOutAt, rounding: { enabled: round > 0, maxMins: round },
      }).hoursExact;
      const exact = mode === 'planned' && i ? (end - start) / 3_600_000 : typed ? Number(a.hours) || 0 : worked;
      if (typed && mode !== 'planned') row.note = 'Hours typed by a manager';
      row.hours = r2(exact);
      total += exact;
      const pay = resolveRounding(placeOf.get(v.location), worker);
      if (pay.enabled) payRounding.add(`${v.location}: ${pay.maxMins} min`);
    }
    rows.push(row);
  }
  return { title: phone ? workerOf.get(phone)?.name || phone : ask.site ?? '', rows, total: r2(total), payRounding: [...payRounding].sort() };
}
