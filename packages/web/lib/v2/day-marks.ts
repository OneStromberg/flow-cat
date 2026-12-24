import { STATE_HOLIDAYS, type Holiday } from '@scourage/worklog-core';
import type { DayMarks } from './day-look';

/** Official holidays and the company's own special days, by date. A date on both lists is the holiday. */
export function dayMarks(special: Holiday[], from: string, to: string): DayMarks {
  const inside = (h: { date: string }) => h.date >= from && h.date <= to;
  return Object.fromEntries([
    ...special.filter(inside).map((h) => [h.date, { kind: 'spc', name: h.name }] as const),
    ...STATE_HOLIDAYS.filter(inside).map((h) => [h.date, { kind: 'hol', name: h.name }] as const),
  ]);
}
