/**
 * Hours as people read them: "8:04", not 8.07. Records keep decimal hours (two digits), which is enough to give back
 * the exact minute. Has no imports, so browser components can use it through '@scourage/worklog-core/hours-text'.
 */

/** 8.07 → "8:04", 48.13 → "48:08", -0.13 → "-0:08"; '' when there is no number to show. */
export function formatHM(hours: number | string): string {
  if (typeof hours === 'string' && !hours.trim()) return '';
  const mins = Math.round(Number(hours) * 60);
  if (!Number.isFinite(mins)) return '';
  const abs = Math.abs(mins);
  return `${mins < 0 ? '-' : ''}${Math.floor(abs / 60)}:${String(abs % 60).padStart(2, '0')}`;
}

/** A difference with its sign: 0.4 → "+0:24", -0.13 → "-0:08", 0 → "0:00". */
export const formatHMDiff = (hours: number): string => (Math.round(hours * 60) > 0 ? '+' : '') + formatHM(hours);

/** "8:30" → 8.5, "8" → 8, otherwise null. Decimals are refused: 8.30 could mean 8:30 or 8:18. */
export function parseHM(text: string): number | null {
  const m = /^(\d{1,3})(?::([0-5]\d))?$/.exec(text.trim());
  return m ? Number(m[1]) + Number(m[2] ?? 0) / 60 : null;
}
