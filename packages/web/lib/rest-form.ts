import type { PlaceRest } from '@scourage/worklog-core';

/**
 * The "Count Shabbat hours" and "Count holiday hours" setting of a place as the form holds it: strings only, so typing is never
 * fought by number parsing. formToRest turns it into the request body; the server validates and stores it.
 * (Only types come from the core package: this is used by client components, which must not import its runtime.)
 */
export type RestDayForm = { label: string; startDate: string; startTime: string; endDate: string; endTime: string; percent: string };
export type RestForm = {
  shabbat: boolean;
  holidays: boolean;
  startDay: string; startTime: string;
  endDay: string; endTime: string;
  percent: string;
  /** What the client is billed in the windows, in percent (100 = the premium is not billed). */
  billingPercent: string;
  days: RestDayForm[];
};

/** What a place starts from: not counted. The hours shown when a box is ticked are a starting point to edit. */
export const EMPTY_REST: RestForm = { shabbat: false, holidays: false, startDay: 'Fri', startTime: '16:00', endDay: 'Sun', endTime: '04:00', percent: '150', billingPercent: '100', days: [] };

const pct = (m: number) => String(Math.round(m * 100));

export function restToForm(r: PlaceRest): RestForm {
  const [startDay = 'Fri', startTime = '16:00'] = r.weeklyStart.split(' ');
  const [endDay = 'Sun', endTime = '04:00'] = r.weeklyEnd.split(' ');
  return {
    shabbat: r.shabbat, holidays: r.holidays, startDay, startTime, endDay, endTime, percent: pct(r.multiplier), billingPercent: pct(r.billingMultiplier),
    days: r.days.map((d) => {
      const [startDate = '', st = ''] = d.start.split(' ');
      const [endDate = '', et = ''] = d.end.split(' ');
      return { label: d.label, startDate, startTime: st, endDate, endTime: et, percent: pct(d.multiplier) };
    }),
  };
}

/** The request body for the API: the same shape the server validates and stores. A blank coefficient is sent as not-a-number so the server refuses it. */
export function formToRest(f: RestForm) {
  const mult = (percent: string) => (percent.trim() === '' ? NaN : Number(percent) / 100);
  return {
    shabbat: f.shabbat,
    holidays: f.holidays,
    weeklyStart: `${f.startDay} ${f.startTime}`.trim(),
    weeklyEnd: `${f.endDay} ${f.endTime}`.trim(),
    multiplier: mult(f.percent),
    billingMultiplier: mult(f.billingPercent),
    days: f.days.map((d) => ({
      label: d.label,
      start: `${d.startDate} ${d.startTime}`.trim(),
      end: `${d.endDate} ${d.endTime}`.trim(),
      multiplier: mult(d.percent),
    })),
  };
}
