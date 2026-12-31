import { localWallClockToUTC, todayISO } from '../time/dates.ts';
import { DEFAULT_REST, parseLocalDateTime, parseWeeklyTime, type Interval, type PlaceRest } from './place-rest.ts';

/**
 * The official days off in Israel, copied from the yearly circular of the Civil Service Commission:
 *   https://www.gov.il/BlobFolder/policy/calendar_2027/he/calendar_2027.pdf (dated 2026-11-29)
 * Only the days on which nobody works ("אין עובדים"), without the eves. Never work dates out in code: a new year is
 * added here by hand once its circular is published. 2026 is left out on purpose; 2028 is not published yet.
 */
export interface StateHoliday { date: string; name: string }

const BY_YEAR: Record<string, StateHoliday[]> = {
  2027: [
    { date: '2027-04-22', name: 'Passover' },
    { date: '2027-04-28', name: 'Seventh day of Passover' },
    { date: '2027-05-12', name: 'Independence Day' },
    { date: '2027-06-11', name: 'Shavuot' },
    { date: '2027-10-02', name: 'Rosh Hashanah' },
    { date: '2027-10-03', name: 'Rosh Hashanah, second day' },
    { date: '2027-10-11', name: 'Yom Kippur' },
    { date: '2027-10-16', name: 'Sukkot' },
    { date: '2027-10-23', name: 'Shemini Atzeret and Simchat Torah' },
  ],
};
export const STATE_HOLIDAYS: StateHoliday[] = Object.values(BY_YEAR).flat();

export const stateHoliday = (date: string): StateHoliday | undefined => BY_YEAR[date.slice(0, 4)]?.find((h) => h.date === date);

/** The years a period touches that have no official list here, so its holidays are neither marked nor counted. */
export function yearsWithoutHolidays(from: string, to: string): string[] {
  const out: string[] = [];
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) if (!BY_YEAR[String(y)]) out.push(String(y));
  return out;
}

const DAY = 86_400_000;
const move = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/**
 * When a holiday counts at a place: like its Shabbat. The eve begins at the hour the place's Friday begins, the end is
 * the hour its Shabbat ends on the day after, at the same coefficient. Only at places that count holiday hours. A special
 * day typed in at the place for the same date replaces this window, so its own hours and coefficient win.
 */
export function stateHolidayIntervals(rest: PlaceRest | undefined, fromMs: number, toMs: number, tz: string): Interval[] {
  if (!rest?.holidays) return [];
  const at = (date: string, hhmm: string) => Date.parse(localWallClockToUTC(date, hhmm, tz));
  let start = parseWeeklyTime(rest.weeklyStart), end = parseWeeklyTime(rest.weeklyEnd);
  // Days from the Saturday inside the weekly window: Friday = 1 before, Sunday = 1 after.
  let before = start ? (6 - start.dow + 7) % 7 : 9, after = end ? (end.dow + 1) % 7 : 9;
  if (before > 2 || after > 2) { // a weekly window that is not around Saturday says nothing about holidays
    start = parseWeeklyTime(DEFAULT_REST.weeklyStart); end = parseWeeklyTime(DEFAULT_REST.weeklyEnd);
    before = 1; after = 1;
  }
  const own = rest.days.map((d) => {
    const s = parseLocalDateTime(d.start), e = parseLocalDateTime(d.end);
    return s && e ? { start: at(s.date, s.hhmm), end: at(e.date, e.hhmm) } : null;
  });
  const first = move(todayISO(tz, new Date(fromMs)), -3), last = move(todayISO(tz, new Date(toMs)), 3);
  return STATE_HOLIDAYS.filter((h) => h.date >= first && h.date <= last).flatMap((h): Interval[] => {
    const dayStart = at(h.date, '00:00'), dayEnd = at(move(h.date, 1), '00:00');
    if (own.some((d) => d && d.start < dayEnd && d.end > dayStart)) return [];
    const from = at(move(h.date, -before), start!.hhmm), to = at(move(h.date, after), end!.hhmm);
    return to > fromMs && from < toMs ? [{ kind: 'holiday', start: from, end: to, multiplier: rest.multiplier }] : [];
  });
}
