import 'server-only';
import { cookies } from 'next/headers';
import type { Lang } from './i18n/strings';
import { LANG_COOKIE, LANG_COOKIE_MAX_AGE, preferLang } from './i18n/lang-cookie';

/** The language a server page renders in: the just-switched cookie, else the worker's saved language. */
export async function requestLang(worker: { lang?: string } | null | undefined): Promise<Lang> {
  return preferLang((await cookies()).get(LANG_COOKIE)?.value, worker?.lang);
}

/** Sets (or, with `null`, clears) the just-switched language cookie from a route handler. */
export async function setLangCookie(lang: Lang | null): Promise<void> {
  (await cookies()).set(LANG_COOKIE, lang ?? '', {
    httpOnly: false, // the switcher also writes it from the browser
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: lang ? LANG_COOKIE_MAX_AGE : 0,
  });
}
