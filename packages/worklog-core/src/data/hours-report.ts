import type { Attendance } from './attendance.ts';
import type { ShiftInstance } from './shift-instances.ts';
import type { Place } from './places.ts';
import type { Worker } from './workers.ts';
import { placeRestIntervals, type Interval } from './place-rest.ts';
import { parseShiftPremium } from './shift-premium.ts';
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
  /** Hours the visit pays: regular hours plus premium hours times their coefficient. */
  paidHours: number;
  /** The hours, the premium hours and the paid hours unrounded: totals and pay add these up and round once. */
  hoursExact: number;
  premiumHoursExact: number;
  paidHoursExact: number;
  /** What the visit counted for before the shared calculation: the hours saved at check-out. For comparisons only. */
  storedHours: number;
}

/** Adds up an exact value over visits and rounds once, to two decimals. */
export const sumHours = (list: ReportShift[], pick: (s: ReportShift) => number): number =>
  Math.round(list.reduce((t, s) => t + pick(s), 0) * 100) / 100;

const r2 = (n: number) => Math.round(n * 100) / 100;
/** A corrected visit whose stored hours differ from its check-in to check-out by more than this (in hours) was typed by hand. */
const MANUAL_HOURS_TOLERANCE = 0.02;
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
 * The one calculation behind every report and the payroll: for a finished visit, the effective start/end (after the
 * place's or worker's rounding) and the split into regular and Shabbat/holiday hours of the visit's own place.
 * Returns null for a visit that is not finished or is outside the period.
 */
export function createShiftCalculator(args: {
  instancesById: Map<string, ShiftInstance>;
  places: Place[];
  workers: Worker[];
  range: { from: string; to: string };
  tz: string;
}): (a: Attendance) => ReportShift | null {
  const { tz } = args;
  const placeByName = new Map(args.places.map((p) => [p.name, p]));
  const workerByPhone = new Map(args.workers.map((w) => [njoin(w.phone), w]));
  const rangeStartMs = Date.parse(localWallClockToUTC(addDays(args.range.from, -1), '00:00', tz));
  const rangeEndMs = Date.parse(localWallClockToUTC(addDays(args.range.to, 2), '00:00', tz));
  // Each place has its own Shabbat/holiday setting; work it out once per place.
  const intervalsByPlace = new Map<string, Interval[]>();
  const intervalsFor = (place: Place | undefined): Interval[] => {
    if (!place) return [];
    let list = intervalsByPlace.get(place.name);
    if (!list) {
      list = placeRestIntervals(place.rest, rangeStartMs, rangeEndMs, tz);
      intervalsByPlace.set(place.name, list);
    }
    return list;
  };

  return (a) => {
    if ((a.status !== 'closed' && a.status !== 'corrected') || a.date < args.range.from || a.date > args.range.to) return null;
    const inst = args.instancesById.get(a.instanceId);
    const site = inst?.location ?? '—';
    const place = placeByName.get(site);
    const phone = njoin(a.employeePhone);
    const w = workerByPhone.get(phone);
    const rounding = resolveRounding(place, w);

    let scheduledStart = '';
    let scheduledEnd = '';
    if (inst) {
      scheduledStart = localWallClockToUTC(inst.date, inst.start, tz);
      const endDate = inst.end < inst.start ? addDays(inst.date, 1) : inst.date;
      scheduledEnd = localWallClockToUTC(endDate, inst.end, tz);
    }
    const worked = effectiveWorkedTimes({ scheduledStart, scheduledEnd, checkIn: a.checkInAt, checkOut: a.checkOutAt, rounding });
    const base = { date: a.date, site, workerPhone: phone, workerName: w?.name ?? a.employeePhone };

    // Hours an admin typed in by hand on a correction (not worked out from the times) are the admin's word.
    const span = (Date.parse(a.checkOutAt) - Date.parse(a.checkInAt)) / 3600000;
    const typedByHand = a.status === 'corrected' && Number.isFinite(span) && Math.abs((Number(a.hours) || 0) - span) > MANUAL_HOURS_TOLERANCE;

    if (!worked.start || typedByHand) {
      // An old record without usable check-in/out times, or hours set by hand: all we have is the stored hours.
      const exact = Number(a.hours) || 0;
      const hours = r2(exact);
      return {
        ...base, start: '', end: '', hours, regularHours: hours, premiumHours: 0, shabbatHours: 0, holidayHours: 0, paidHours: hours,
        hoursExact: exact, premiumHoursExact: 0, paidHoursExact: exact, storedHours: exact,
      };
    }
    // A shift can override its place: "don't count" removes every window, "count all hours" makes the whole visit
    // premium at the shift's coefficient (even at a place that counts nothing).
    const override = parseShiftPremium(inst?.premium);
    const windows: Interval[] = override.mode === 'off'
      ? []
      : override.mode === 'on'
        ? [{ kind: 'holiday', start: Date.parse(worked.start), end: Date.parse(worked.end), multiplier: override.multiplier }]
        : intervalsFor(place);
    const split = splitPremiumHours(worked.start, worked.end, windows);
    return {
      ...base,
      start: hmInTz(Date.parse(worked.start), tz),
      end: hmInTz(Date.parse(worked.end), tz),
      hours: worked.hours,
      regularHours: split.regularHours,
      premiumHours: split.premiumHours,
      shabbatHours: split.shabbatHours,
      holidayHours: split.holidayHours,
      paidHours: split.paidHours,
      hoursExact: worked.hoursExact,
      premiumHoursExact: split.premiumHoursExact,
      paidHoursExact: split.paidHoursExact,
      storedHours: Number(a.hours) || 0,
    };
  };
}

/**
 * The finished visits of a period with the hours each counts for. Every report layout reads this, so they all
 * show the same numbers.
 */
export function buildReportShifts(args: {
  attendance: Attendance[];
  instancesById: Map<string, ShiftInstance>;
  places: Place[];
  workers: Worker[];
  range: { from: string; to: string };
  tz: string;
}): ReportShift[] {
  const calc = createShiftCalculator(args);
  const rows: ReportShift[] = [];
  for (const a of args.attendance) {
    const row = calc(a);
    if (row) rows.push(row);
  }
  return rows.sort((x, y) => x.date.localeCompare(y.date) || x.start.localeCompare(y.start) || x.workerName.localeCompare(y.workerName));
}
