import { todayISO } from '@scourage/worklog-core';
import { getRequestGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { requireWorker } from '../../../../lib/session';
import { v2Route } from '../../../../lib/v2/gate';
import { loadMyDays } from '../../../../lib/v2/my-days';
import { isMonth } from '../../../../lib/v2/pay';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = v2Route(async (req) => {
  const month = new URL(req.url).searchParams.get('month') || todayISO(COMPANY_TZ).slice(0, 7);
  if (!isMonth(month)) return Response.json({ error: 'bad month' }, { status: 400 });
  return Response.json(await loadMyDays(getRequestGateway(), (await requireWorker())!, month, COMPANY_TZ));
});
