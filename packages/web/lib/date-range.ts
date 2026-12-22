/** Date ranges for admin screens. All dates are 'YYYY-MM-DD' calendar days; arithmetic is done in UTC so DST never shifts a day. */

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(s: unknown): s is string {
  return typeof s === 'string' && ISO.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
}

export function addDaysISO(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Calendar days from a to b, both included (same day = 1). */
export function daysInclusive(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000) + 1;
}

/**
 * The range to show: the requested from/to when valid (swapped if given backwards), else the last `defaultDays`
 * days up to today. A range longer than `maxDays` keeps its end and is shortened from the start.
 */
export function resolveRange(
  from: unknown, to: unknown, today: string, opts: { defaultDays?: number; maxDays?: number } = {},
): { from: string; to: string; shortened: boolean } {
  const defaultDays = opts.defaultDays ?? 31;
  const maxDays = opts.maxDays ?? 400;
  let f = isIsoDate(from) ? from : '';
  let t = isIsoDate(to) ? to : '';
  if (!t) t = f && f > today ? f : today;
  if (!f) f = addDaysISO(t, -(defaultDays - 1));
  if (f > t) [f, t] = [t, f];
  let shortened = false;
  if (daysInclusive(f, t) > maxDays) { f = addDaysISO(t, -(maxDays - 1)); shortened = true; }
  return { from: f, to: t, shortened };
}

export interface RangePreset { label: string; from: string; to: string }

/** Quick ranges. Weeks start on Sunday, as in Israel. */
export function rangePresets(today: string): RangePreset[] {
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0 = Sunday
  const weekStart = addDaysISO(today, -dow);
  const monthStart = `${today.slice(0, 7)}-01`;
  const lastMonthEnd = addDaysISO(monthStart, -1);
  return [
    { label: 'This week', from: weekStart, to: today },
    { label: 'Last week', from: addDaysISO(weekStart, -7), to: addDaysISO(weekStart, -1) },
    { label: 'This month', from: monthStart, to: today },
    { label: 'Last month', from: `${lastMonthEnd.slice(0, 7)}-01`, to: lastMonthEnd },
    { label: 'Last 31 days', from: addDaysISO(today, -30), to: today },
  ];
}
