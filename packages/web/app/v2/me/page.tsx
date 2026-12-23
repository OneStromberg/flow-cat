import { redirect } from 'next/navigation';
import { cityOptions, HEBREW_LEVEL, SCHEDULE, TRANSPORTATION } from '@scourage/worklog-core';
import { needsName } from '../../../lib/full-name';
import { requestLang } from '../../../lib/request-lang';
import { getRequestGateway } from '../../../lib/sheets';
import { loadProfileData } from '../../../lib/data/worker-profile';
import { isManager, requireV2Worker } from '../../../lib/v2/gate';
import { SwrProvider } from '../../app/swr-provider';
import { MeClient } from './me-client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function MePage() {
  const worker = await requireV2Worker();
  if (needsName(worker.name)) redirect('/onboarding');
  const lang = await requestLang(worker);
  const options = { cities: cityOptions(lang), transportation: TRANSPORTATION.map((o) => o.value), hebrewLevel: HEBREW_LEVEL.map((o) => o.value), schedule: SCHEDULE.map((o) => o.value) };
  return <SwrProvider><MeClient lang={lang} manager={isManager(worker)} profile={await loadProfileData(getRequestGateway(), worker)} options={options} /></SwrProvider>;
}
