/** What a time field shows while someone types on a phone's number pad: 0805, 805 and 08:05 all become 08:05. */
export function typeTime(raw: string): string {
  let d = raw.replace(/\D/g, '');
  if (/^[3-9]/.test(d)) d = '0' + d; // no hour starts with 3–9
  d = d.slice(0, 4);
  return d.length <= 2 ? d : `${d.slice(0, 2)}:${d.slice(2)}`;
}
export const isTime = (s: string): boolean => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export const toMins = (s: string): number => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
/** Length of a shift in minutes; an end before the start is the next day. */
export const spanMins = (start: string, end: string): number => (toMins(end) - toMins(start) + 1440) % 1440;
