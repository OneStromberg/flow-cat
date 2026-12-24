'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { t, type Lang } from '../../lib/i18n/strings';

export function LoginForm({ lang }: { lang: Lang }) {
  const router = useRouter();
  const [phone, setPhone] = useState('');
  const [teudatZeut, setTeudatZeut] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // Saved for a worker with no language yet, so only one they picked: ?lang= is set by the links, not by default.
        body: JSON.stringify({ phone, teudatZeut, lang: new URLSearchParams(location.search).has('lang') ? lang : undefined }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        // Testers of the new design come back to it; everyone else goes to their usual start page.
        router.replace(new URLSearchParams(location.search).get('next') === '/v2' ? '/v2' : '/');
        router.refresh();
      } else {
        setError(t(res.status === 401 ? 'login.mismatch' : res.status === 503 ? 'login.unavailable' : 'login.failed', lang));
        setBusy(false);
      }
    } catch {
      setError(t('login.network', lang));
      setBusy(false);
    }
  }

  return (
    <form className="mt-6 space-y-4" onSubmit={submit}>
      <div>
        <label className="block text-sm font-medium text-gray-700">{t('login.phone', lang)}</label>
        <input className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-3 text-base" type="tel" dir="ltr"
          value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" />
        <p className="mt-1 text-sm text-gray-500">{t('login.phoneHint', lang)}</p>
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700">{t('login.tz', lang)}</label>
        <input className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-3 text-base" type="text"
          inputMode="numeric" dir="ltr" value={teudatZeut} onChange={(e) => setTeudatZeut(e.target.value)} />
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button type="submit" disabled={busy}
        className="w-full rounded-lg bg-gray-900 px-4 py-3 text-base font-medium text-white disabled:opacity-50">
        {busy ? t('login.busy', lang) : t('login.submit', lang)}
      </button>
    </form>
  );
}
