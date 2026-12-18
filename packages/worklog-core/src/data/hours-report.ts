import type { Attendance } from './attendance.ts';
import type { ShiftInstance } from './shift-instances.ts';
import type { Place } from './places.ts';
import type { Worker } from './workers.ts';
import { effectiveRestWindows, expandRestWindows, type RestWindow } from './rest-windows.ts';
import { effectiveWorkedTimes, resolveRounding, splitPremiumHours } from './effective-hours.ts';
import { normalizePhone } from './phone.ts';
import { localWallClockToUTC } from '../time/dates.ts';

/** One finished visit, as the report spreadsheets show it. Times are company wall-clock "HH:MM". */
export interface ReportShift {
  date: string;
  site: string;
  workerPhone: string;
  workerName: string;
  start: string;
  end: string;
  hours: number;
  regularHours: number;
  premiumHours: number;
  shabbatHours: number;
  holidayHours: number;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
/** How a worker is identified across the report: phones typed differently (050… / 9725…) are the same worker. */
export const reportPhoneKey = (p: string): string => (/^\d+$/.test(p) ? normalizePhone(p) : p);
const njoin = reportPhoneKey;

function hmInTz(ms: number, tz: string): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(ms)).replace('24:', '00:');
}

function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** The longest period the day-block spreadsheets cover: more than this and they would end early. */
export const MAX_REPORT_DAYS = 400;

/** Every calendar day from `from` to `to`, inclusive (YYYY-MM-DD), up to MAX_REPORT_DAYS. */
export function monthDays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < MAX_REPORT_DAYS; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Why a period cannot be used for the day-block spreadsheets, or null when it can. */
export function reportPeriodError(from: string, to: string): string | null {
  const valid = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`));
  if (!valid(from) || !valid(to)) return 'The period must be two dates (YYYY-MM-DD).';
  if (from > to) return 'The start date is after the end date.';
  const days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;
  if (days > MAX_REPORT_DAYS) return `The period is ${days} days; these spreadsheets cover at most ${MAX_REPORT_DAYS} days. Pick a shorter period.`;
  return null;
}

/** Rows per day block: the largest number of shifts on any one day, so every day block has the same height. */
export function dayBlockHeight(shifts: Array<{ date: string }>): number {
  const perDay = new Map<string, number>();
  for (const s of shifts) perDay.set(s.date, (perDay.get(s.date) ?? 0) + 1);
  return Math.max(1, ...perDay.values());
}

/**
 * The finished visits of a period with the hours each counts for: effective start/end (after the place's or
 * worker's rounding) and the split into regular and Shabbat/holiday hours. Every report layout reads this, so
 * they all show the same numbers.
 */
export function buildReportShifts(args: {
  attendance: Attendance[];
  instancesById: Map<string, ShiftInstance>;
  places: Place[];
  workers: Worker[];
  /** Saved Shabbat/holiday windows (the default weekly one is added when none is saved). */
  restWindows: RestWindow[];
  range: { from: string; to: string };
  tz: string;
}): ReportShift[] {
  const { tz } = args;
  const placeByName = new Map(args.places.map((p) => [p.name, p]));
  const workerByPhone = new Map(args.workers.map((w) => [njoin(w.phone), w]));
  const windows = effectiveRestWindows(args.restWindows);
  const rangeStartMs = Date.parse(localWallClockToUTC(addDays(args.range.from, -1), '00:00', tz));
  const rangeEndMs = Date.parse(localWallClockToUTC(addDays(args.range.to, 2), '00:00', tz));
  const intervals = expandRestWindows(windows, rangeStartMs, rangeEndMs, tz);

  const rows: ReportShift[] = [];
  for (const a of args.attendance) {
    if ((a.status !== 'closed' && a.status !== 'corrected') || a.date < args.range.from || a.date > args.range.to) continue;
    const inst = args.instancesById.get(a.instanceId);
    const site = inst?.location ?? '—';
    const phone = njoin(a.employeePhone);
    const w = workerByPhone.get(phone);
    const rounding = resolveRounding(placeByName.get(site), w);

    let scheduledStart = '';
    let scheduledEnd = '';
    if (inst) {
      scheduledStart = localWallClockToUTC(inst.date, inst.start, tz);
      const endDate = inst.end < inst.start ? addDays(inst.date, 1) : inst.date;
      scheduledEnd = localWallClockToUTC(endDate, inst.end, tz);
    }
    const worked = effectiveWorkedTimes({ scheduledStart, scheduledEnd, checkIn: a.checkInAt, checkOut: a.checkOutAt, rounding });
    const base = { date: a.date, site, workerPhone: phone, workerName: w?.name ?? a.employeePhone };

    if (!worked.start) {
      // An old record without usable check-in/out times: all we have is the stored hours.
      const hours = r2(Number(a.hours) || 0);
      rows.push({ ...base, start: '', end: '', hours, regularHours: hours, premiumHours: 0, shabbatHours: 0, holidayHours: 0 });
      continue;
    }
    const split = splitPremiumHours(worked.start, worked.end, intervals);
    rows.push({
      ...base,
      start: hmInTz(Date.parse(worked.start), tz),
      end: hmInTz(Date.parse(worked.end), tz),
      hours: worked.hours,
      regularHours: split.regularHours,
      premiumHours: split.premiumHours,
      shabbatHours: split.shabbatHours,
      holidayHours: split.holidayHours,
    });
  }
  return rows.sort((x, y) => x.date.localeCompare(y.date) || x.start.localeCompare(y.start) || x.workerName.localeCompare(y.workerName));
}
