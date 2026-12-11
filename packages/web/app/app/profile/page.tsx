import { redirect } from 'next/navigation';
import { requireWorker } from '../../../lib/session';
import { requestLang } from '../../../lib/request-lang';
import { cityOptions, TRANSPORTATION, HEBREW_LEVEL, SCHEDULE } from '@scourage/worklog-core';
import { ProfileClient } from './profile-client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function ProfilePage() {
  const worker = await requireWorker();
  if (!worker || !worker.active) redirect('/login');
  const lang = await requestLang(worker);

  const options = {
    cities: cityOptions(lang),
    transportation: TRANSPORTATION.map((o) => o.value),
    hebrewLevel: HEBREW_LEVEL.map((o) => o.value),
    schedule: SCHEDULE.map((o) => o.value),
  };
  return <ProfileClient lang={lang} options={options} />;
}
