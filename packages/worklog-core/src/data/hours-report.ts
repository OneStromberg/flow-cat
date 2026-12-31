import type { Attendance } from './attendance.ts';
import type { ShiftInstance } from './shift-instances.ts';
import type { Place } from './places.ts';
import type { Worker } from './workers.ts';
import { placeRestIntervals, type Interval, type PlaceRest } from './place-rest.ts';
import { parseShiftPremium, restForShift } from './shift-premium.ts';
import { countsNight, nightOvertime } from './night-shift.ts';
import { effectiveWorkedTimes, resolveRounding, roundCheckIn, roundCheckOut, splitPremiumHours, NO_ROUNDING } from './effective-hours.ts';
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
  /** The hours, the premium hours (with the two parts) and the paid hours unrounded: totals and pay add these up and round once. */
  hoursExact: number;
  premiumHoursExact: number;
  shabbatHoursExact: number;
  holidayHoursExact: number;
  paidHoursExact: number;
  /** Hours above the norm of a night shift; absent when the visit is not a night shift, or its place and shift do not count them. */
  overtime?: number;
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

export function hmInTz(ms: number, tz: string): string {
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

export interface CounterArgs {
  instancesById: Map<string, ShiftInstance>;
  places: Place[];
  workers: Worker[];
  range: { from: string; to: string };
  tz: string;
  /**
   * How recorded times are rounded. Absent = by the setting of the place or the worker (payroll and the Hebrew
   * spreadsheets); 'off' and 'half-hour' are the "Round times" choice of a report and ignore that setting.
   */
  rounding?: 'off' | 'half-hour';
}

/**
 * The one calculation behind every report and the payroll.
 *  - actual: what a finished visit counts for by its check-in and check-out: the effective start/end after rounding,
 *    split into regular and Shabbat/holiday hours of the visit's own place. Null for a visit that is not finished.
 *  - planned: what the same visit counts for by its planned shift, whatever was recorded. Null without a planned
 *    shift, or when the shift was cancelled.
 * Both are null for a visit outside the period.
 */
export function createVisitCounter(args: CounterArgs): { actual: (a: Attendance) => ReportShift | null; planned: (a: Attendance) => ReportShift | null } {
  const { tz } = args;
  const placeByName = new Map(args.places.map((p) => [p.name, p]));
  const workerByPhone = new Map(args.workers.map((w) => [njoin(w.phone), w]));
  const rangeStartMs = Date.parse(localWallClockToUTC(addDays(args.range.from, -1), '00:00', tz));
  const rangeEndMs = Date.parse(localWallClockToUTC(addDays(args.range.to, 2), '00:00', tz));
  // Each place has its own Shabbat and holiday setting; work it out once per place and choice of the two.
  const intervalsBySetting = new Map<string, Interval[]>();
  const intervalsFor = (place: Place | undefined, rest: PlaceRest): Interval[] => {
    const key = `${rest.shabbat}|${rest.holidays}|${place?.name ?? ''}`;
    let list = intervalsBySetting.get(key);
    if (!list) {
      list = placeRestIntervals(rest, rangeStartMs, rangeEndMs, tz);
      intervalsBySetting.set(key, list);
    }
    return list;
  };

  const inPeriod = (a: Attendance) => a.date >= args.range.from && a.date <= args.range.to;
  const plan = (inst: ShiftInstance | undefined) => (inst
    ? { start: localWallClockToUTC(inst.date, inst.start, tz), end: localWallClockToUTC(inst.end < inst.start ? addDays(inst.date, 1) : inst.date, inst.end, tz) }
    : { start: '', end: '' });
  const about = (a: Attendance) => {
    const inst = args.instancesById.get(a.instanceId);
    const site = inst?.location ?? '—';
    const phone = njoin(a.employeePhone);
    const w = workerByPhone.get(phone);
    return { inst, place: placeByName.get(site), w, base: { date: a.date, site, workerPhone: phone, workerName: w?.name ?? a.employeePhone } };
  };
  /** The hours between two times, split by the windows of the place or by the shift's own setting. */
  const count = (start: string, end: string, inst: ShiftInstance | undefined, place: Place | undefined) => {
    // A shift can override its place: count or not count Shabbat and holidays, each on its own, or make the whole
    // visit premium at the shift's coefficient (even at a place that counts nothing).
    const own = parseShiftPremium(inst?.premium);
    const windows: Interval[] = own.all !== null
      ? [{ kind: 'holiday', start: Date.parse(start), end: Date.parse(end), multiplier: own.all }]
      : intervalsFor(place, restForShift(place?.rest, own));
    const split = splitPremiumHours(start, end, windows);
    const overtime = countsNight(inst?.night, place) ? nightOvertime(Date.parse(start), Date.parse(end), tz) : undefined;
    return {
      start: hmInTz(Date.parse(start), tz),
      end: hmInTz(Date.parse(end), tz),
      hours: split.totalHours,
      regularHours: split.regularHours,
      premiumHours: split.premiumHours,
      shabbatHours: split.shabbatHours,
      holidayHours: split.holidayHours,
      paidHours: split.paidHours,
      hoursExact: split.totalHoursExact,
      premiumHoursExact: split.premiumHoursExact,
      shabbatHoursExact: split.shabbatHoursExact,
      holidayHoursExact: split.holidayHoursExact,
      paidHoursExact: split.paidHoursExact,
      ...(overtime === undefined ? {} : { overtime }),
    };
  };

  return {
    planned: (a) => {
      const { inst, place, base } = about(a);
      if (!inst || inst.status === 'cancelled' || !inPeriod(a)) return null;
      const { start, end } = plan(inst);
      if (!start || !end) return null; // an old shift saved without usable times
      return { ...base, ...count(start, end, inst, place), storedHours: Number(a.hours) || 0 };
    },
    actual: (a) => {
      if ((a.status !== 'closed' && a.status !== 'corrected') || !inPeriod(a)) return null;
      const { inst, place, w, base } = about(a);
      const { start: scheduledStart, end: scheduledEnd } = plan(inst);
      const halfHour = args.rounding === 'half-hour';
      const worked = effectiveWorkedTimes({
        scheduledStart, scheduledEnd,
        checkIn: halfHour ? roundCheckIn(scheduledStart, a.checkInAt) : a.checkInAt,
        checkOut: halfHour ? roundCheckOut(scheduledEnd, a.checkOutAt) : a.checkOutAt,
        rounding: args.rounding ? NO_ROUNDING : resolveRounding(place, w),
      });

      // Hours an admin typed in by hand on a correction (not worked out from the times) are the admin's word.
      const span = (Date.parse(a.checkOutAt) - Date.parse(a.checkInAt)) / 3600000;
      const typedByHand = a.status === 'corrected' && Number.isFinite(span) && Math.abs((Number(a.hours) || 0) - span) > MANUAL_HOURS_TOLERANCE;

      if (!worked.start || typedByHand) {
        // An old record without usable check-in/out times, or hours set by hand: all we have is the stored hours.
        const exact = Number(a.hours) || 0;
        const hours = r2(exact);
        // The hours are set, so the times only tell whether it was a night shift: the recorded ones, or the plan without them.
        const [from, to] = worked.start ? [worked.start, worked.end] : [scheduledStart, scheduledEnd];
        const overtime = countsNight(inst?.night, place) ? nightOvertime(Date.parse(from), Date.parse(to), tz, exact) : undefined;
        return {
          ...base, start: '', end: '', hours, regularHours: hours, premiumHours: 0, shabbatHours: 0, holidayHours: 0, paidHours: hours,
          hoursExact: exact, premiumHoursExact: 0, shabbatHoursExact: 0, holidayHoursExact: 0, paidHoursExact: exact, storedHours: exact,
          ...(overtime === undefined ? {} : { overtime }),
        };
      }
      return { ...base, ...count(worked.start, worked.end, inst, place), storedHours: Number(a.hours) || 0 };
    },
  };
}

/** The calculation by check-in and check-out alone, one visit at a time. */
export const createShiftCalculator = (args: CounterArgs): ((a: Attendance) => ReportShift | null) => createVisitCounter(args).actual;

/** What the hours of a report are based on: check-ins, planned shifts, or both side by side. */
export type HoursBasis = 'actual' | 'planned' | 'both';

/** One attendance record with what it counts for by the planned shift and by its check-in and check-out. */
export interface Visit { attendance: Attendance; planned: ReportShift | null; actual: ReportShift | null }

/** Every visit counted both ways. A second record of the same worker for the same shift does not count the plan again. */
export function visitsOf(ctx: CounterArgs & { attendance: Attendance[] }): Visit[] {
  const counter = createVisitCounter(ctx);
  const counted = new Set<string>();
  return ctx.attendance.map((attendance) => {
    const key = `${attendance.instanceId}|${njoin(attendance.employeePhone)}`;
    const planned = counted.has(key) ? null : counter.planned(attendance);
    if (planned) counted.add(key);
    return { attendance, planned, actual: counter.actual(attendance) };
  });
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
