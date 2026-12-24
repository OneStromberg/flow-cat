import { adminCorrect, createCorrected, deleteAttendance, deleteEntry, listAttendance, listInstances, normalizePhone, setShiftConfirmation } from '@scourage/worklog-core';
import { getGateway, getRequestGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { fail, isDate, managerRoute, str } from '../../../../lib/v2/api';
import { addHours, loadRecords, plannedEnd, recordTimes } from '../../../../lib/v2/records';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = managerRoute((b) => {
  const from = str(b.from), to = str(b.to);
  if (!isDate(from) || !isDate(to) || from > to) return Promise.resolve(fail('Choose two dates'));
  return loadRecords(getRequestGateway(), { from, to }, COMPANY_TZ);
});

export const POST = managerRoute(async (b, me) => {
  const gw = getGateway(), tz = COMPANY_TZ, now = Date.now();
  const action = str(b.action), id = str(b.id), instanceId = str(b.instanceId), phone = normalizePhone(str(b.phone));

  if (action === 'add') {
    const r = await addHours(gw, { phone, location: str(b.location), date: str(b.date), in: str(b.in), out: str(b.out), by: me.phone, force: b.force === true, tz, replaces: str(b.replaces) });
    return r.ok ? { id: r.id } : Response.json(r, { status: r.overlap ? 409 : 400 });
  }
  if (action === 'delete') {
    if (me.role !== 'admin') return fail('Only an admin can delete a record', 403);
    const entry = str(b.entryId);
    if (entry) return (await deleteEntry(gw, entry, me.phone)) ? {} : fail('These hours are gone already', 404);
    const r = await deleteAttendance(gw, id, me.phone);
    return r.ok ? {} : fail('This record is gone already', 404);
  }

  const record = id ? (await listAttendance(gw, {})).find((a) => a.id === id) : undefined;
  if (id && !record) return fail('This record is gone already', 404);
  const shiftId = record?.instanceId ?? instanceId;
  const shift = shiftId ? (await listInstances(gw, { from: '0000-01-01', to: '9999-12-31' })).find((i) => i.id === shiftId) : undefined;

  // "Ended as planned": only for a record nobody checked out of.
  if (action === 'endAsPlanned') {
    if (!record || !shift || record.checkOutAt) return fail('This record has an end already', 409);
    const r = await adminCorrect(gw, id, { checkOutAt: plannedEnd(shift, tz) }, me.phone);
    return r.ok ? {} : fail(r.error);
  }
  if (action === 'absent') {
    return shift && (await setShiftConfirmation(gw, shift.id, phone, 'no')) ? {} : fail('This guard is not on the shift any more', 404);
  }
  if (action === 'save') {
    const date = shift?.date ?? record?.date ?? '';
    if (!date) return fail('This shift is gone already', 404);
    const t = recordTimes({ date, planned: shift?.start, in: str(b.in), out: str(b.out), tz, now });
    if (!t.ok) return fail(t.error);
    const r = record
      ? await adminCorrect(gw, id, { checkInAt: t.checkInAt, checkOutAt: t.checkOutAt }, me.phone)
      : await createCorrected(gw, { instanceId: shiftId, employeePhone: phone, date, checkInAt: t.checkInAt, checkOutAt: t.checkOutAt, by: me.phone });
    return r.ok ? {} : fail(r.error);
  }
  return fail('Unknown action');
});
