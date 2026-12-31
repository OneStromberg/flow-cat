import { localWallClockToUTC, todayISO } from '../time/dates.ts';

/**
 * Night shifts. A shift with at least two hours between 22:00 and 6:00 is a night shift: its norm is seven hours, and
 * the hours above that are overtime. There is no extra pay for the night itself. Counted only where it is switched on,
 * for a place or for a single shift.
 *
 * The setting of a shift (and the default on a template) is one short value: '' follows the place, 'on' counts the
 * shift whatever the place says, 'off' does not.
 */
export const NIGHT_NORM_HOURS = 7;
const NIGHT_FROM = '22:00';
const NIGHT_TO = '06:00';
const MIN_NIGHT_HOURS = 2;
const HOUR = 3600000;

export const isNightSetting = (s: string): boolean => ['', 'on', 'off'].includes(s);

/** Whether night shifts are counted: the shift's own setting first, then the place's box. */
export function countsNight(shift: string | undefined, place: { countNight?: boolean } | undefined): boolean {
  if (shift === 'on' || shift === 'off') return shift === 'on';
  return place?.countNight === true;
}

function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/**
 * Overtime hours of the shift [start, end] (epoch ms, company wall clock) when it is a night shift; undefined when it is
 * not one. `hours` is what the shift counts for when that is not the time between the two (hours an admin set by hand).
 */
export function nightOvertime(start: number, end: number, tz: string, hours = (end - start) / HOUR): number | undefined {
  if (!(end > start)) return undefined;
  let night = 0;
  const last = todayISO(tz, new Date(end));
  for (let d = addDays(todayISO(tz, new Date(start)), -1); d <= last; d = addDays(d, 1)) {
    const from = Date.parse(localWallClockToUTC(d, NIGHT_FROM, tz));
    const to = Date.parse(localWallClockToUTC(addDays(d, 1), NIGHT_TO, tz));
    night += Math.max(0, Math.min(end, to) - Math.max(start, from));
  }
  return night >= MIN_NIGHT_HOURS * HOUR ? Math.max(0, hours - NIGHT_NORM_HOURS) : undefined;
}
