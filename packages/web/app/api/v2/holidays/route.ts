import { addHoliday, listHolidays, removeHoliday, STATE_HOLIDAYS } from '@scourage/worklog-core';
import { getGateway, getRequestGateway } from '../../../../lib/sheets';
import { fail, managerRoute, str } from '../../../../lib/v2/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = managerRoute(async () => ({ official: STATE_HOLIDAYS, special: await listHolidays(getRequestGateway()) }));
export const POST = managerRoute(async (b, me) => {
  if (b.action === 'remove') return (await removeHoliday(getGateway(), str(b.id), me.phone)) ? {} : fail('This day is gone already', 404);
  const r = await addHoliday(getGateway(), { date: str(b.date), name: str(b.name), by: me.phone });
  return r.ok ? {} : fail(r.error);
}, { admin: true });
