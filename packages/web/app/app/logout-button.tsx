'use client';

import { useRouter } from 'next/navigation';
import { clearClientCache } from '../../lib/clear-client-cache';
import { t, DEFAULT_LANG, type Lang } from '../../lib/i18n/strings';

export function LogoutButton({ lang = DEFAULT_LANG }: { lang?: Lang }) {
  const router = useRouter();
  return (
    <button
      className="text-sm text-gray-500 underline"
      onClick={async () => {
        await fetch('/api/logout', { method: 'POST' });
        // Purge this worker's sessionStorage SWR cache + service-worker
        // runtime caches BEFORE navigating away, so a shared device never
        // hands the next worker's login the previous worker's cached data.
        await clearClientCache();
        router.replace('/login');
        router.refresh();
      }}
    >
      {t('common.logout', lang)}
    </button>
  );
}
