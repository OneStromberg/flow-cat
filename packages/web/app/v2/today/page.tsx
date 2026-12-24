import { requireV2Manager } from '../../../lib/v2/gate';
import { getRequestGateway, COMPANY_TZ } from '../../../lib/sheets';
import { loadToday } from '../../../lib/v2/today';
import { TodayClient } from './today-client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function TodayPage() {
  const me = await requireV2Manager();
  // The first answer comes with the page, so there is nothing to wait for; the client then keeps it fresh.
  return <TodayClient me={me} first={await loadToday(getRequestGateway(), COMPANY_TZ)} />;
}
