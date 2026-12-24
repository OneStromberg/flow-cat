import { checkIn, listAssignments, listInstances, normalizePhone, shiftEndMs } from '@scourage/worklog-core';
import { getGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { fail, managerRoute, str } from '../../../../lib/v2/api';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** A manager checks someone in who can't do it from their phone. The record says who did it, and has no location. */
export const POST = managerRoute(async (b, me) => {
  const gw = getGateway(), id = str(b.instanceId), phone = normalizePhone(str(b.phone));
  const shift = (await listInstances(gw, { from: '0000-01-01', to: '9999-12-31' })).find((i) => i.id === id);
  if (!shift || shift.status === 'cancelled' || Date.now() > shiftEndMs(shift.date, shift.start, shift.end, COMPANY_TZ)) return fail('This shift was cancelled or is over', 409);
  const mine = (await listAssignments(gw, { instanceId: id })).find((a) => normalizePhone(a.employeePhone) === phone);
  if (!mine) return fail('This guard is not on the shift any more', 409);
  const r = await checkIn(gw, { instanceId: id, employeePhone: mine.employeePhone, at: new Date().toISOString(), lat: '', lng: '', photo: '', inGeofence: false, by: me.phone });
  return r.ok ? {} : fail({ 'already checked in': 'They are checked in already', 'open elsewhere': 'They are still checked in on another shift', 'already finished': 'They finished this shift already' }[r.error] ?? r.error, 409);
});
