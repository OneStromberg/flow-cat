import { getRequestGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { managerRoute, str } from '../../../../lib/v2/api';
import { loadSchedule } from '../../../../lib/v2/schedule';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = managerRoute((b) => loadSchedule(getRequestGateway(), COMPANY_TZ, str(b.week)));
