import { redirect } from 'next/navigation';
import { isManager, requireV2Worker } from '../../../lib/v2/gate';
import { needsName } from '../../../lib/full-name';
import { requestLang } from '../../../lib/request-lang';
import { SwrProvider } from '../../app/swr-provider';
import { ShiftClient } from './shift-client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function ShiftPage() {
  const worker = await requireV2Worker();
  if (needsName(worker.name)) redirect('/onboarding'); // same rule as the current guard screens
  return (
    <SwrProvider>
      <ShiftClient lang={await requestLang(worker)} manager={isManager(worker)} />
    </SwrProvider>
  );
}
