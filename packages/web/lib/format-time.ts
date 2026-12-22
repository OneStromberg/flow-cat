import type { Lang } from './i18n/strings';

export function formatHmInTz(iso: string, tz: string): string {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return iso;
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(new Date(t));
  } catch {
    return iso;
  }
}

/** "HH:MM" wall-clock time minus some minutes, wrapping over midnight; anything unreadable is returned unchanged. */
export function minusMinutes(hhmm: string, mins: number): string {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return hhmm;
  const total = ((Number(m[1]) * 60 + Number(m[2]) - mins) % 1440 + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

const LOCALE: Record<Lang, string> = { ru: 'ru-RU', en: 'en-GB', he: 'he-IL' };

/** 2026-11-30 → "Понедельник, 30.11" */
export function fmtDay(iso: string, lang: Lang): string {
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  const wd = new Intl.DateTimeFormat(LOCALE[lang], { weekday: 'long', timeZone: 'UTC' }).format(new Date(`${iso}T12:00:00Z`));
  return `${wd.charAt(0).toUpperCase()}${wd.slice(1)}, ${m[3]}.${m[2]}`;
}
