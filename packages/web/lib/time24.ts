/** 24-hour time helpers for the admin pickers. Values are 'HH:MM' strings (or '' when nothing is chosen). */

export const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
export const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

export function splitTime(value: string): { h: string; m: string } {
  const m = /^(\d{1,2}):(\d{2})/.exec(value.trim());
  if (!m) return { h: '', m: '' };
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return { h: '', m: '' };
  return { h: String(h).padStart(2, '0'), m: String(min).padStart(2, '0') };
}

/** Choosing only the hour (or only the minutes) fills the other part with 00, so the value is always complete. */
export function joinTime(h: string, m: string): string {
  if (!h && !m) return '';
  return `${h || '00'}:${m || '00'}`;
}

/** 'YYYY-MM-DDTHH:MM' (what a datetime-local input would hold) → its date and time parts. */
export function splitDateTime(value: string): { date: string; time: string } {
  const [date = '', time = ''] = value.split('T');
  return { date, time: time.slice(0, 5) };
}

export function joinDateTime(date: string, time: string): string {
  if (!date) return '';
  return `${date}T${time || '00:00'}`;
}

/** A 'YYYY-MM-DDTHH:MM' value for reading: only 'HH:MM' when it falls on `day`, else 'YYYY-MM-DD HH:MM'. Empty stays empty. */
export function showDateTime(value: string, day: string): string {
  const { date, time } = splitDateTime(value);
  if (!date) return '';
  return date === day ? time : `${date} ${time}`;
}
