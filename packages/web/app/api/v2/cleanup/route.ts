import { cancelIdleShifts, findIdleShifts } from '@scourage/worklog-core';
import { getGateway, getRequestGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { managerRoute, strings } from '../../../../lib/v2/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = managerRoute(async () => ({ shifts: await findIdleShifts(getRequestGateway(), COMPANY_TZ) }));
export const POST = managerRoute(async (b) => ({ cancelled: await cancelIdleShifts(getGateway(), strings(b.ids), COMPANY_TZ) }));
