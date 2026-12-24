import { redirect } from 'next/navigation';
import { needsName } from '../../../lib/full-name';
import { requestLang } from '../../../lib/request-lang';
import { isManager, requireV2Worker } from '../../../lib/v2/gate';
import { SwrProvider } from '../../app/swr-provider';
import { DaysClient } from './days-client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function DaysPage() {
  const worker = await requireV2Worker();
  if (needsName(worker.name)) redirect('/onboarding');
  return <SwrProvider><DaysClient lang={await requestLang(worker)} manager={isManager(worker)} /></SwrProvider>;
}
