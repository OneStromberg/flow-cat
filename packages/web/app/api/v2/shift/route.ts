import { addOneOffShift, assignManual, cancelInstance, listAttendance, listInstances, normalizePhone, removeAssignment, shiftEndMs, updateInstance } from '@scourage/worklog-core';
import { getGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { fail, isDate, managerRoute, str } from '../../../../lib/v2/api';
import { eligibleForNew } from '../../../../lib/v2/cover';
import { isTime } from '../../../../lib/v2/time';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** One shift: who is free for it, create it for one day, change its times, take someone off, cancel it. */
export const POST = managerRoute(async (b, me) => {
  const gw = getGateway();
  const action = str(b.action), id = str(b.id), phone = normalizePhone(str(b.phone));
  const shift = { location: str(b.location), date: str(b.date), start: str(b.start), end: str(b.end) };

  if (action === 'free' || action === 'create') {
    if (!shift.location || !isDate(shift.date) || !isTime(shift.start) || !isTime(shift.end)) return fail('Choose a site, a day and both times');
    if (action === 'free') return { people: await eligibleForNew(gw, shift, COMPANY_TZ) };
    // Hours already worked are added in Hours, so a planned shift is never in the past.
    if (shiftEndMs(shift.date, shift.start, shift.end, COMPANY_TZ) <= Date.now()) return fail('That time has passed. To add hours already worked, use Hours, Add hours.');
    if (phone && !(await eligibleForNew(gw, shift, COMPANY_TZ)).some((p) => p.phone === phone)) return fail('This guard is not free at that time. Choose someone else.', 409);
    const made = await addOneOffShift(gw, { ...shift, headcount: Number(b.headcount) || 1 });
    if (!made.ok) return fail(made.error);
    if (phone) await assignManual(gw, made.id, phone, me.phone);
    return { id: made.id };
  }

  const found = id && (await listInstances(gw, { from: '0000-01-01', to: '9999-12-31' })).find((i) => i.id === id);
  if (!found || found.status === 'cancelled') return fail('This shift was cancelled', 404);
  if (action === 'update') {
    const r = await updateInstance(gw, id, { start: shift.start, end: shift.end, headcount: String(b.headcount ?? found.headcount) });
    return r.ok ? {} : fail(r.error);
  }
  const records = await listAttendance(gw, { instanceId: id });
  if (action === 'remove') {
    if (records.some((a) => normalizePhone(a.employeePhone) === phone)) return fail('This guard has a record for the shift. Change it in Hours.', 409);
    await removeAssignment(gw, id, str(b.phone));
    return {};
  }
  if (action === 'cancel') {
    if (records.length) return fail('Someone has a record for this shift, so it can’t be cancelled.', 409);
    await cancelInstance(gw, id);
    return {};
  }
  return fail('Unknown action');
});
