/** The colour of a day in lists, reports and spreadsheets. Safe for browser code. */
export type DayLook = '' | 'fri' | 'sat' | 'hol' | 'spc';
export interface DayMark { kind: 'hol' | 'spc'; name: string }
export type DayMarks = Record<string, DayMark>;

/** A holiday or a special day wins over the weekend: Friday light, Saturday darker, everything else plain. */
export function dayLook(iso: string, marks: DayMarks): DayLook {
  const dow = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return marks[iso]?.kind ?? (dow === 5 ? 'fri' : dow === 6 ? 'sat' : '');
}
/** Class names for something that takes the colour of its day. */
export const dayClass = (look: DayLook): string => (look ? `dc ${look}` : '');
export const LOOK_NAMES: Array<[Exclude<DayLook, ''>, string]> = [['fri', 'Friday'], ['sat', 'Saturday'], ['hol', 'Holiday'], ['spc', 'Special day']];
