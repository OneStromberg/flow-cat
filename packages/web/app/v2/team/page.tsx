import { requireV2Manager } from '../../../lib/v2/gate';
import { getRequestGateway, COMPANY_TZ } from '../../../lib/sheets';
import { loadTeam } from '../../../lib/v2/team';
import { TeamClient } from './team-client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function TeamPage() {
  const me = await requireV2Manager();
  return <TeamClient me={me} first={await loadTeam(getRequestGateway(), COMPANY_TZ)} />;
}
