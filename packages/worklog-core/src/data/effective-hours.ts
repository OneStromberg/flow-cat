import type { Interval } from './rest-windows.ts';

/**
 * The hours a shift counts for in reports: the worked times after optional rounding, split into regular hours
 * and hours inside a premium window (Shabbat / holiday). One calculation, so every report agrees.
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
  hours: number;
}

/**
 * Effective worked times of one visit.
 *  - Start: arriving early is never paid before the scheduled start. With rounding on, a start within the
 *    threshold of the scheduled start counts from the scheduled start (a few minutes' lateness is not deducted).
 *  - End: the actual check-out, or the scheduled end when it is within the threshold.
 * Everything else uses the actual time.
 * Times count in whole minutes (a check-in at 15:04:40 counts as 15:04): that is how the spreadsheets show them,
 * so the hours of a row are always what its Start and End cells give, and a sheet can be checked by hand.
 */
export function effectiveWorkedTimes(args: {
  scheduledStart: string; scheduledEnd: string; checkIn: string; checkOut: string; rounding: RoundingRule;
}): WorkedTimes {
  const wholeMinute = (iso: string) => Math.floor(Date.parse(iso) / 60000) * 60000;
  const ss = wholeMinute(args.scheduledStart);
  const se = wholeMinute(args.scheduledEnd);
  const ci = wholeMinute(args.checkIn);
  const co = wholeMinute(args.checkOut);
  if (!Number.isFinite(ci) || !Number.isFinite(co)) return { start: '', end: '', hours: 0 };
  const tol = args.rounding.enabled ? args.rounding.maxMins * 60000 : -1;
  let start = ci;
  if (Number.isFinite(ss)) start = Math.abs(ci - ss) <= tol ? ss : Math.max(ci, ss);
  let end = co;
  if (Number.isFinite(se) && Math.abs(co - se) <= tol) end = se;
  const hours = r2(Math.max(0, end - start) / 3600000);
  return { start: new Date(start).toISOString(), end: new Date(Math.max(start, end)).toISOString(), hours };
}

function merge(list: Array<[number, number]>): Array<[number, number]> {
  const sorted = [...list].sort((a, b) => a[0] - b[0]);
  const out: Array<[number, number]> = [];
  for (const [s, e] of sorted) {
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else out.push([s, e]);
  }
  return out;
}

function overlapMs(start: number, end: number, merged: Array<[number, number]>): number {
  let total = 0;
  for (const [s, e] of merged) total += Math.max(0, Math.min(end, e) - Math.max(start, s));
  return total;
}

export interface HoursSplit { totalHours: number; regularHours: number; premiumHours: number; shabbatHours: number; holidayHours: number }

/** Splits [start, end] into regular hours and hours inside the windows (a holiday inside Shabbat counts as holiday). */
export function splitPremiumHours(startIso: string, endIso: string, windows: Interval[]): HoursSplit {
  const start = Date.parse(startIso);
  const end = Date.parse(endIso);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return { totalHours: 0, regularHours: 0, premiumHours: 0, shabbatHours: 0, holidayHours: 0 };
  }
  const total = end - start;
  const all = overlapMs(start, end, merge(windows.map((w) => [w.start, w.end])));
  const holiday = overlapMs(start, end, merge(windows.filter((w) => w.kind === 'holiday').map((w) => [w.start, w.end])));
  const h = (ms: number) => r2(ms / 3600000);
  return {
    totalHours: h(total), regularHours: h(total - all), premiumHours: h(all), shabbatHours: h(all - holiday), holidayHours: h(holiday),
  };
}
