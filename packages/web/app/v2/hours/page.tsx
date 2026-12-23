import { todayISO } from '@scourage/worklog-core';
import { requireV2Manager } from '../../../lib/v2/gate';
import { COMPANY_TZ } from '../../../lib/sheets';
import { HoursClient } from './hours-client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function HoursPage() {
  return <HoursClient me={await requireV2Manager()} today={todayISO(COMPANY_TZ)} />;
}
