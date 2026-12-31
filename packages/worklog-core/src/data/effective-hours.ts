import type { Interval } from './place-rest.ts';

/**
 * The hours a shift counts for in reports and payroll: the worked times after optional rounding, split into
 * regular hours and hours inside a premium window (Shabbat / holiday) of the shift's place. One calculation, so
 * every report and the payroll agree.
 */

export interface RoundingRule { enabled: boolean; maxMins: number }
export const NO_ROUNDING: RoundingRule = { enabled: false, maxMins: 0 };

const r2 = (n: number) => Math.round(n * 100) / 100;

function wholeMins(s: string | undefined): number {
  const t = (s ?? '').trim();
  return /^\d+$/.test(t) ? Number(t) : 0;
}

/**
 * The worker's own setting wins when it is explicit (on/off); "inherit" uses the place. A rule that is
 * on without a threshold of at least one minute does nothing.
 */
export function resolveRounding(
  place: { roundShiftTimes?: boolean; roundMaxMins?: string } | undefined,
  worker: { roundMode?: string; roundMaxMins?: string } | undefined,
): RoundingRule {
  const mode = (worker?.roundMode ?? '').trim();
  const placeMins = wholeMins(place?.roundMaxMins);
  let rule: RoundingRule;
  if (mode === 'off') rule = NO_ROUNDING;
  else if (mode === 'on') rule = { enabled: true, maxMins: wholeMins(worker?.roundMaxMins) || placeMins };
  else rule = { enabled: !!place?.roundShiftTimes, maxMins: placeMins };
  return rule.enabled && rule.maxMins >= 1 ? rule : NO_ROUNDING;
}

export interface WorkedTimes {
  /** Effective start and end as ISO instants ('' when the visit has no usable times). */
  start: string;
  end: string;
  /** Hours to two decimals, as shown. */
  hours: number;
  /** The same hours unrounded (whole minutes ÷ 60): what totals and pay are added up from. */
  hoursExact: number;
}

/**
 * Effective worked times of one visit.
 *  - Start: arriving early is never paid before the scheduled start. With rounding on, a start within the
 *    threshold of the scheduled start counts from the scheduled start (a few minutes' lateness is not deducted).
 *  - End: the actual check-out, or the scheduled end when it is within the threshold.
 * Everything else uses the actual time.
 * Times are rounded to the nearest minute (15:04:40 counts as 15:05, 15:04:29 as 15:04; exactly 30 seconds rounds
 * up): that is how the spreadsheets show them, so the hours of a row are always what its Start and End cells give,
 * and a sheet can be checked by hand.
 */
export function effectiveWorkedTimes(args: {
  scheduledStart: string; scheduledEnd: string; checkIn: string; checkOut: string; rounding: RoundingRule;
}): WorkedTimes {
  const ss = wholeMinute(args.scheduledStart);
  const se = wholeMinute(args.scheduledEnd);
  const ci = wholeMinute(args.checkIn);
  const co = wholeMinute(args.checkOut);
  if (!Number.isFinite(ci) || !Number.isFinite(co)) return { start: '', end: '', hours: 0, hoursExact: 0 };
  const tol = args.rounding.enabled ? args.rounding.maxMins * 60000 : -1;
  let start = ci;
  if (Number.isFinite(ss)) start = Math.abs(ci - ss) <= tol ? ss : Math.max(ci, ss);
  let end = co;
  if (Number.isFinite(se) && Math.abs(co - se) <= tol) end = se;
  const hoursExact = Math.max(0, end - start) / 3600000;
  return { start: new Date(start).toISOString(), end: new Date(Math.max(start, end)).toISOString(), hours: r2(hoursExact), hoursExact };
}

const MINUTE = 60_000;
const HALF_HOUR = 30;
/** A deviation this long (minutes, inclusive) is ignored; from the next minute on it counts as the next half hour. */
const IGNORED = 15;
/** Leaving this long after the planned end (minutes, inclusive) still counts as the planned end. */
const LATE_LEAVE = 20;

const wholeMinute = (iso: string) => Math.round(Date.parse(iso) / MINUTE) * MINUTE;
const nearestHalfHour = (mins: number) => HALF_HOUR * (Math.floor(mins / HALF_HOUR) + (mins % HALF_HOUR > IGNORED ? 1 : 0));

/**
 * "Round times" in the reports. Half hours are counted from the planned start and the planned end, not from the clock:
 * a shift that starts at 15:10 rounds to 15:10, 15:40, 16:10.
 *  - Check-in: before the planned start, by any amount, is the planned start; later is the nearest half hour.
 *  - Check-out: before the planned end is the nearest half hour; up to 20 minutes after it is the planned end, and
 *    later than that is the nearest half hour, which counts as worked.
 * Without a planned time, or with an unreadable one, the recorded time comes back unchanged.
 */
export function roundCheckIn(scheduledStart: string, checkIn: string): string {
  const plan = wholeMinute(scheduledStart);
  const late = (wholeMinute(checkIn) - plan) / MINUTE;
  if (!Number.isFinite(late)) return checkIn;
  return new Date(plan + (late > 0 ? nearestHalfHour(late) * MINUTE : 0)).toISOString();
}

export function roundCheckOut(scheduledEnd: string, checkOut: string): string {
  const plan = wholeMinute(scheduledEnd);
  const over = (wholeMinute(checkOut) - plan) / MINUTE;
  if (!Number.isFinite(over)) return checkOut;
  const moved = over <= 0 ? -nearestHalfHour(-over) : over <= LATE_LEAVE ? 0 : nearestHalfHour(over);
  return new Date(plan + moved * MINUTE).toISOString();
}

export interface HoursSplit {
  totalHours: number;
  regularHours: number;
  premiumHours: number;
  shabbatHours: number;
  holidayHours: number;
  /**
   * What the shift pays in hours: regular hours as they are, premium hours times their coefficient
   * (2 h inside a 150% window count as 3). Payroll multiplies this by the hourly rate.
   */
  paidHours: number;
  /** The total, premium (with its two parts) and paid hours unrounded: what totals and pay are added up from, rounded once at the end. */
  totalHoursExact: number;
  premiumHoursExact: number;
  shabbatHoursExact: number;
  holidayHoursExact: number;
  paidHoursExact: number;
}

/**
 * Splits [start, end] into regular hours and hours inside the windows. Where windows overlap, the higher
 * coefficient applies, and the time counts as holiday when any of them is a holiday (a holiday inside Shabbat).
 * The parts always add up: regular + premium = total, and shabbat + holiday = premium.
 */
export function splitPremiumHours(startIso: string, endIso: string, windows: Interval[]): HoursSplit {
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return {
      totalHours: 0, regularHours: 0, premiumHours: 0, shabbatHours: 0, holidayHours: 0, paidHours: 0,
      totalHoursExact: 0, premiumHoursExact: 0, shabbatHoursExact: 0, holidayHoursExact: 0, paidHoursExact: 0,
    };
  }
  const cuts = new Set<number>([start, end]);
  for (const w of windows) {
    if (w.end > start && w.start < end) {
      cuts.add(Math.max(w.start, start));
      cuts.add(Math.min(w.end, end));
    }
  }
  const points = [...cuts].sort((a, b) => a - b);
  let shabbat = 0;
  let holiday = 0;
  let paid = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i];
    const b = points[i + 1];
    const covering = windows.filter((w) => w.start <= a && w.end >= b);
    if (covering.length === 0) { paid += b - a; continue; }
    if (covering.some((w) => w.kind === 'holiday')) holiday += b - a;
    else shabbat += b - a;
    paid += (b - a) * Math.max(...covering.map((w) => w.multiplier));
  }
  const h = (ms: number) => r2(ms / 3600000);
  const totalHours = h(end - start);
  const premiumHours = h(shabbat + holiday);
  const holidayHours = h(holiday);
  return {
    totalHours,
    regularHours: r2(totalHours - premiumHours),
    premiumHours,
    shabbatHours: r2(premiumHours - holidayHours),
    holidayHours,
    paidHours: h(paid),
    totalHoursExact: (end - start) / 3600000,
    premiumHoursExact: (shabbat + holiday) / 3600000,
    shabbatHoursExact: shabbat / 3600000,
    holidayHoursExact: holiday / 3600000,
    paidHoursExact: paid / 3600000,
  };
}
