import { getRequestGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { requireManagerOrAdmin } from '../../../../lib/session';
import { v2Route } from '../../../../lib/v2/gate';
import { heldTesters } from '../../../../lib/v2/held';
import { loadToday } from '../../../../lib/v2/today';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = v2Route(async () => {
  if (!(await requireManagerOrAdmin())) return Response.json({ error: 'forbidden' }, { status: 403 });
  return Response.json({ ...(await loadToday(getRequestGateway(), COMPANY_TZ)), testMode: heldTesters() !== null });
});
