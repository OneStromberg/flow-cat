import { redirect } from 'next/navigation';
import { requireWorker } from '../../lib/session';
import { getRequestGateway } from '../../lib/sheets';
import { resolveLang } from '../../lib/i18n/strings';
import { loadProfileData } from '../../lib/data/worker-profile';
import { CITIES, TRANSPORTATION, HEBREW_LEVEL, SCHEDULE } from '@scourage/worklog-core';
import { LargeUi } from '../components/large-ui';
import { SwrProvider } from '../app/swr-provider';
import { OnboardingClient } from './onboarding-client';
import { needsName } from '../../lib/full-name';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** In-app part of an invitation: profile questions, then Telegram/notifications. /app/* sends unfinished workers here. */
export default async function OnboardingPage() {
  const worker = await requireWorker();
  if (!worker || !worker.active) redirect('/login');
  const nameOnly = !worker.onboarding; // registered already, only first name + surname missing
  if (nameOnly && !needsName(worker.name)) redirect('/app/checkin');
  const lang = resolveLang(worker.lang);
  const profile = await loadProfileData(getRequestGateway(), worker);
  const options = {
    cities: CITIES.map((c) => ({ value: c.value, label: c.label, search: c.en })),
    transportation: TRANSPORTATION.map((o) => o.value),
    hebrewLevel: HEBREW_LEVEL.map((o) => o.value),
    schedule: SCHEDULE.map((o) => o.value),
  };
  return (
    <main className="mx-auto max-w-md p-5" dir={lang === 'he' ? 'rtl' : 'ltr'}>
      <LargeUi />
      <SwrProvider>
        <OnboardingClient
          lang={lang}
          step={worker.onboarding === 'profile_done' && !needsName(worker.name) ? 'notify' : 'profile'}
          nameOnly={nameOnly}
          profile={profile}
          options={options}
          managerPhone={process.env.MANAGER_PHONE?.trim() ?? ''}
        />
      </SwrProvider>
    </main>
  );
}
