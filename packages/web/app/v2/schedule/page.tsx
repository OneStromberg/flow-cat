import { requireV2Manager } from '../../../lib/v2/gate';
import { getRequestGateway, COMPANY_TZ } from '../../../lib/sheets';
import { loadSchedule } from '../../../lib/v2/schedule';
import { ScheduleClient } from './schedule-client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function SchedulePage() {
  const me = await requireV2Manager();
  return <ScheduleClient me={me} first={await loadSchedule(getRequestGateway(), COMPANY_TZ)} />;
}
