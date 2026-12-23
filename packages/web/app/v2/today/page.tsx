import { redirect } from 'next/navigation';
import { isManager, requireV2Worker } from '../../../lib/v2/gate';
import { getRequestGateway, COMPANY_TZ } from '../../../lib/sheets';
import { messagesToAll } from '../../../lib/v2/testers';
import { loadToday } from '../../../lib/v2/today';
import { TodayClient } from './today-client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function TodayPage() {
  const worker = await requireV2Worker();
  if (!isManager(worker)) redirect('/v2/shift');
  // The first answer comes with the page, so there is nothing to wait for; the client then keeps it fresh.
  const first = { ...(await loadToday(getRequestGateway(), COMPANY_TZ)), testMode: !messagesToAll() };
  return <TodayClient name={worker.name} role={worker.role === 'admin' ? 'Admin' : 'Manager'} first={first} />;
}
