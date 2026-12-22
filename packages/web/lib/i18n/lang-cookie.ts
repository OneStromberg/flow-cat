import { resolveLang, type Lang } from './strings';

/**
 * Short-lived "just switched" language. Right after a switch the server's read
 * cache (10 s per instance) can still hold the old Workers row, so pages prefer
 * this cookie for a minute; after that the saved `worker.lang` rules again.
 * Readable by client JS on purpose: it holds a UI preference only.
 */
export const LANG_COOKIE = 'flowcat_lang';
export const LANG_COOKIE_MAX_AGE = 60;

export function isLang(v: unknown): v is Lang {
  return v === 'ru' || v === 'en' || v === 'he';
}

/** The language to render: a valid cookie, else the stored one, else the default. */
export function preferLang(cookie: string | undefined, stored: string | undefined | null): Lang {
  return isLang(cookie) ? cookie : resolveLang(stored);
}

/** `Set-Cookie` / `document.cookie` value; `null` clears it. */
export function langCookie(lang: Lang | null, secure: boolean): string {
  const maxAge = lang ? LANG_COOKIE_MAX_AGE : 0;
  return `${LANG_COOKIE}=${lang ?? ''}; Path=/; Max-Age=${maxAge}; SameSite=Lax${secure ? '; Secure' : ''}`;
}
