'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { t, type Lang } from '../../lib/i18n/strings';
import { langCookie } from '../../lib/i18n/lang-cookie';

const OPTIONS: { value: Lang; key: 'profile.langRu' | 'profile.langEn' | 'profile.langHe' }[] = [
  { value: 'ru', key: 'profile.langRu' },
  { value: 'en', key: 'profile.langEn' },
  { value: 'he', key: 'profile.langHe' },
];

export function LangSwitcher({ lang }: { lang: Lang }) {
  const router = useRouter();
  const [pending, setPending] = useState<Lang | null>(null); // tapped, maybe not on screen yet
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [refreshing, startTransition] = useTransition(); // true until the refreshed page is on screen
  const busy = saving || refreshing;
  const shown = busy && pending ? pending : lang;

  async function choose(next: Lang) {
    if (next === lang || busy) return;
    // Offline, router.refresh() would turn into a full page load and lose what's typed in the profile form.
    if (!navigator.onLine) return setFailed(true);
    const secure = location.protocol === 'https:';
    setFailed(false);
    setPending(next);
    setSaving(true);
    // The cookie makes the server render `next` at once, so the refresh runs alongside the save
    // instead of after it, and no server's stale read cache can bring the old language back.
    document.cookie = langCookie(next, secure);
    startTransition(() => router.refresh());
    let ok = false;
    try {
      const res = await fetch('/api/app/lang', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ lang: next }),
      });
      ok = res.ok;
    } catch {
      ok = false;
    }
    if (!ok) {
      // Back to the language that was on screen. Not just clearing the cookie: after a quick earlier
      // switch the server's read cache may still hold the language before that one.
      document.cookie = langCookie(lang, secure);
      setPending(null);
      setFailed(true);
      startTransition(() => router.refresh());
    }
    setSaving(false);
  }

  return (
    <div>
      <div className="flex gap-2">
        {OPTIONS.map((o) => {
          const selected = shown === o.value;
          return (
            <button
              key={o.value}
              type="button"
              disabled={busy}
              aria-pressed={selected}
              aria-busy={busy && selected}
              onClick={() => choose(o.value)}
              className={`rounded-lg border px-3 py-1.5 text-sm ${
                selected
                  ? `border-gray-900 bg-gray-900 text-white ${busy ? 'animate-pulse' : ''}`
                  : 'border-gray-300 text-gray-700 disabled:opacity-50'
              }`}
            >
              {t(o.key, lang)}
            </button>
          );
        })}
      </div>
      {failed && <p role="alert" className="mt-2 text-sm text-red-600">{t('profile.langFailed', lang)}</p>}
    </div>
  );
}
