'use client';

import useSWR from 'swr';
import { LogoutButton } from '../logout-button';
import { LangSwitcher } from '../lang-switcher';
import { t, DEFAULT_LANG, type Lang } from '../../../lib/i18n/strings';
import type { ProfileData } from '../../../lib/data/worker-profile';
import { swrFetcher } from '../../../lib/swr-fetcher';
import { useHydrated } from '../../../lib/swr-session-cache';
import { ProfileForm, type ProfileOptions } from './profile-form';

export function ProfileClient({ lang = DEFAULT_LANG, options }: { lang?: Lang; options: ProfileOptions }) {
  const { data } = useSWR<ProfileData>('/api/worker/profile', swrFetcher);
  const hydrated = useHydrated();

  if (!data || !hydrated) {
    return (
      <main className="mx-auto max-w-md p-5" aria-busy="true" aria-live="polite">
        <div className="animate-pulse space-y-4">
          <div className="h-6 w-1/2 rounded bg-gray-200" />
          <div className="space-y-2">
            <div className="h-16 rounded-lg bg-gray-200" />
            <div className="h-10 w-1/3 rounded-lg bg-gray-200" />
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-md p-5">
      <h1 className="text-xl font-semibold">{data.name}</h1>
      <div className="mt-6 space-y-4">
        <div>
          <h2 className="text-sm font-medium text-gray-700">{t('profile.language', lang)}</h2>
          <div className="mt-2">
            <LangSwitcher lang={lang} />
          </div>
        </div>
        {data.telegramLinked ? (
          <p className="text-sm text-green-700">{t('profile.tgConnected', lang)}</p>
        ) : data.telegramConnectUrl ? (
          <a
            href={data.telegramConnectUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-block rounded-lg bg-sky-600 px-3 py-2 text-sm text-white"
          >
            {t('profile.tgConnect', lang)}
          </a>
        ) : (
          <p className="text-sm text-gray-400">{t('profile.tgNone', lang)}</p>
        )}
      </div>
      <div className="mt-8 border-t border-gray-200 pt-6">
        {data.answers && <ProfileForm initial={data.answers} options={options} lang={lang} />}
      </div>
      <div className="mt-8">
        <LogoutButton lang={lang} />
      </div>
    </main>
  );
}
