import { redirect } from 'next/navigation';
import { WorkerNav } from './worker-nav';
import { SwrProvider } from './swr-provider';
import { requireWorker } from '../../lib/session';
import { getGateway, COMPANY_TZ } from '../../lib/sheets';
import { touchLastSeen, todayISO } from '@scourage/worklog-core';
import { resolveLang } from '../../lib/i18n/strings';
import { NotificationsOptin } from '../components/notifications-optin';
import { LargeUi } from '../components/large-ui';
import { needsName } from '../../lib/full-name';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const worker = await requireWorker();
  if (worker?.onboarding) redirect('/onboarding'); // invited worker hasn't finished the in-app steps
  if (worker && needsName(worker.name)) redirect('/onboarding'); // no first name + surname yet: asked before anything else
  // "Has the app" for the readiness card: first visit of the day records the date.
  if (worker && worker.lastSeen !== todayISO(COMPANY_TZ)) {
    await touchLastSeen(getGateway(), worker.phone, todayISO(COMPANY_TZ)).catch((e) => console.error('touchLastSeen failed:', e));
  }
  const lang = resolveLang(worker?.lang);
  return (
    <div className="pb-24">
      <LargeUi />
      <div className="relative px-4 pt-3">
        <NotificationsOptin lang={lang} corner />
      </div>
      <SwrProvider>{children}</SwrProvider>
      <WorkerNav lang={lang} role={worker?.role} />
    </div>
  );
}
