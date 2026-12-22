'use client';

import { LANGS, type Lang } from '../../lib/i18n/strings';

/**
 * Русский / עברית / English links for pages where nobody is logged in yet (login, invite).
 * Switches on the spot, without reloading the page or losing what was typed, and keeps `?lang=`
 * in the address bar so a refresh or a shared link opens in the same language. The `href` still
 * works if the page's JavaScript hasn't loaded yet.
 */
export function LangLinks({ lang, onChange, className }: { lang: Lang; onChange: (l: Lang) => void; className?: string }) {
  function pick(e: React.MouseEvent<HTMLAnchorElement>, l: Lang) {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return; // let "open in new tab" work
    e.preventDefault();
    onChange(l);
    const url = new URL(window.location.href);
    url.searchParams.set('lang', l);
    window.history.replaceState(window.history.state, '', url);
  }
  return (
    <nav className={className}>
      {LANGS.map(([l, label]) => (
        <a key={l} href={`?lang=${l}`} onClick={(e) => pick(e, l)} aria-current={l === lang ? 'true' : undefined}
          className={l === lang ? 'font-semibold underline' : 'text-gray-500'}>{label}</a>
      ))}
    </nav>
  );
}
