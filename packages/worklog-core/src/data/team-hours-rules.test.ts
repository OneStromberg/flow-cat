import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway, rowsToObjects } from '@scourage/sheets-helper';
import { adminCorrect, checkIn, checkOut, closeOpenMany, createCorrected, deleteAttendance, listAttendance } from './attendance.ts';
import { archiveWorker, hasHistory, restoreWorker } from './archive-worker.ts';
import { addHelpRequest, listHelpRequests } from './help-requests.ts';
import { addHoliday, listHolidays, removeHoliday } from './holidays.ts';
import { cancelIdleShifts, findIdleShifts } from './idle-shifts.ts';
import { findMissedCheckins } from './missed-checkins.ts';
import { listPlaces, setPlaceContact } from './places.ts';
import { listAssignments, listRecurring } from './shift-assignments.ts';
import { listInstances } from './shift-instances.ts';
import { listBrokenWorkers, listWorkers } from './workers.ts';

const P = '972500000001';
const ATT = ['id', 'instance_id', 'employee_phone', 'date', 'check_in_at', 'check_out_at', 'hours', 'status'];
const INST = ['id', 'template_id', 'location', 'date', 'start', 'end', 'headcount', 'status'];

test('a deleted record is gone everywhere, and who deleted it is kept', async () => {
  const gw = createMemoryGateway({
    ShiftInstances: [INST, ['i1', 't', 'Mall', '2026-07-06', '08:00', '16:00', '1', 'scheduled']],
    ShiftAssignments: [['instance_id', 'employee_phone', 'status'], ['i1', P, 'assigned']],
    Attendance: [ATT, ['a1', 'i1', P, '2026-07-06', '2026-07-06T08:00:00Z', '', '', 'open']],
  });
  assert.deepEqual(await deleteAttendance(gw, 'a1', 'boss'), { ok: true });
  assert.deepEqual(await listAttendance(gw, {}), []);
  assert.deepEqual(await listAttendance(gw, { instanceId: 'i1' }), []);
  const [row] = rowsToObjects(await gw.readTab('Attendance'));
  assert.equal(row.deleted_by, 'boss');
  assert.ok(row.deleted_at);
  assert.equal((await deleteAttendance(gw, 'a1', 'boss')).ok, false);
  assert.equal((await adminCorrect(gw, 'a1', { hours: '3' })).ok, false);
  assert.deepEqual((await closeOpenMany(gw, [{ id: 'a1', checkOutAt: '2026-07-06T16:00:00Z' }])).closed, []);
  assert.equal((await checkOut(gw, { instanceId: 'i1', employeePhone: P, at: '2026-07-06T16:00:00Z', lat: '', lng: '', photo: '', inGeofence: true })).ok, false);
  // The shift has no record again: the late alert may fire, and the guard or a manager can record it anew.
  assert.equal((await findMissedCheckins(gw, '2026-07-06T09:00:00Z')).length, 1);
  const again = await checkIn(gw, { instanceId: 'i1', employeePhone: P, at: '2026-07-06T09:00:00Z', lat: '', lng: '', photo: '', inGeofence: true });
  assert.ok(again.ok && !again.over);
});

test('corrections and typed-in records keep who made them; older callers stay as they were', async () => {
  const gw = createMemoryGateway({ Attendance: [ATT, ['a1', 'i1', P, '2026-07-06', '2026-07-06T08:00:00Z', '2026-07-06T16:00:00Z', '8', 'closed']] });
  await adminCorrect(gw, 'a1', { checkOutAt: '2026-07-06T15:00:00Z' });
  assert.equal((await listAttendance(gw, {}))[0].editedBy, undefined);
  await adminCorrect(gw, 'a1', { checkOutAt: '2026-07-06T14:00:00Z' }, 'boss');
  assert.ok((await createCorrected(gw, { instanceId: 'i2', employeePhone: P, date: '2026-07-07', checkInAt: '2026-07-07T08:00:00Z', checkOutAt: '2026-07-07T12:00:00Z', by: 'dana' })).ok);
  assert.deepEqual((await listAttendance(gw, {})).map((a) => [a.hours, a.status, a.editedBy]), [['6', 'corrected', 'boss'], ['4', 'corrected', 'dana']]);
});

const NOW = Date.parse('2026-07-06T10:00:00Z'); // a Monday
const idleWorld = () => createMemoryGateway({
  Places: [['place_name', 'active'], ['Mall', 'yes'], ['Port', 'no']],
  ShiftTemplates: [
    ['id', 'location', 'label', 'days', 'start', 'end', 'headcount', 'valid_from', 'valid_to', 'active', 'day_times'],
    ['live', 'Mall', '', 'Tue', '07:00', '15:00', '1', '', '', 'yes', 'Tue=07:00-15:00'],
    ['gone', 'Mall', '', 'Tue', '09:00', '15:00', '1', '', '', 'no', 'Tue=09:00-15:00'],
    ['over', 'Mall', '', 'Tue', '10:00', '15:00', '1', '', '2026-06-30', 'yes', 'Tue=10:00-15:00'],
  ],
  ShiftInstances: [INST,
    ['ok', 'live', 'Mall', '2026-07-07', '07:00', '15:00', '1', 'scheduled'], // open, but it still needs a guard
    ['old', 'live', 'Mall', '2026-07-07', '06:30', '14:30', '1', 'scheduled'],
    ['moved', 'live', 'Mall', '2026-07-14', '06:30', '14:30', '1', 'scheduled'], // moved by hand: no other shift that day
    ['del', 'gone', 'Mall', '2026-07-07', '09:00', '15:00', '1', 'scheduled'],
    ['end', 'over', 'Mall', '2026-07-07', '10:00', '15:00', '1', 'scheduled'],
    ['busy', 'gone', 'Mall', '2026-07-08', '09:00', '15:00', '1', 'scheduled'],
    ['rec', 'gone', 'Mall', '2026-07-09', '09:00', '15:00', '1', 'scheduled'],
    ['port', '', 'Port', '2026-07-07', '08:00', '16:00', '1', 'scheduled'],
    ['one', '', 'Mall', '2026-07-07', '08:00', '16:00', '1', 'scheduled'],
    ['past', 'gone', 'Mall', '2026-07-06', '09:00', '15:00', '1', 'scheduled'],
    ['no', 'gone', 'Mall', '2026-07-07', '09:30', '15:00', '1', 'cancelled'],
  ],
  ShiftAssignments: [['instance_id', 'employee_phone', 'status'], ['busy', P, 'assigned'], ['del', P, 'removed']],
  Attendance: [ATT, ['a', 'rec', P, '2026-07-09', '2026-07-09T09:00:00Z', '', '', 'open']],
});

test('idle shifts: only what nobody needs, each with its reason', async () => {
  const idle = await findIdleShifts(idleWorld(), 'UTC', NOW);
  assert.deepEqual(Object.fromEntries(idle.map((i) => [i.id, i.reason])), { old: 'old time', del: 'template deleted', end: 'template ended', port: 'site closed' });
});

test('idle shifts: cancelling checks again and skips anything else it is asked for', async () => {
  const gw = idleWorld();
  assert.equal(await cancelIdleShifts(gw, ['old', 'ok', 'busy', 'one', 'nope'], 'UTC', NOW), 1);
  const status = new Map((await listInstances(gw, { from: '2026-07-01', to: '2026-07-31' })).map((i) => [i.id, i.status]));
  assert.equal(status.get('old'), 'cancelled');
  for (const id of ['ok', 'busy', 'one', 'del']) assert.equal(status.get(id), 'scheduled');
});

test('holidays: typed in, one per date, removable, and an unknown table is an empty list', async () => {
  const gw = createMemoryGateway({});
  assert.deepEqual(await listHolidays(gw), []);
  assert.equal((await addHoliday(gw, { date: '2026-02-30x', name: 'X', by: 'a' })).ok, false);
  assert.equal((await addHoliday(gw, { date: '2026-12-25', name: ' ', by: 'a' })).ok, false);
  const r = await addHoliday(gw, { date: '2026-12-25', name: 'Company day', by: 'a' });
  assert.ok(r.ok);
  assert.equal((await addHoliday(gw, { date: '2026-12-25', name: 'Again', by: 'a' })).ok, false);
  assert.deepEqual((await listHolidays(gw)).map((h) => [h.date, h.name]), [['2026-12-25', 'Company day']]);
  assert.equal(await removeHoliday(gw, r.id, 'b'), true);
  assert.equal(await removeHoliday(gw, 'nope', 'b'), false);
  assert.deepEqual(await listHolidays(gw), []);
  assert.ok((await addHoliday(gw, { date: '2026-12-25', name: 'Back', by: 'a' })).ok);
});

test('help requests: stored with the shift, the newest first, old ones left out', async () => {
  const gw = createMemoryGateway({});
  assert.deepEqual(await listHelpRequests(gw, 0), []);
  await addHelpRequest(gw, { instanceId: 'i1', phone: '0500000001', kind: 'zone', problem: '', meters: '240' });
  assert.deepEqual((await listHelpRequests(gw, Date.now() - 1000)).map((h) => [h.instanceId, h.phone, h.kind, h.meters]), [['i1', P, 'zone', '240']]);
  assert.deepEqual(await listHelpRequests(gw, Date.now() + 1000), []);
});

const team = () => createMemoryGateway({
  Workers: [['phone', 'name', 'active'], [P, 'Ann', 'yes'], ['972500000002', 'New Here', 'yes'], ['972500000003', 'Third', 'yes']],
  Places: [['place_name', 'active'], ['Mall', 'yes']],
  RecurringAssignments: [['template_id', 'employee_phone', 'active'], ['t', P, 'yes'], ['t', '972500000003', 'yes']],
  ShiftInstances: [INST,
    ['done', 't', 'Mall', '2026-07-05', '08:00', '16:00', '1', 'scheduled'],
    ['next', 't', 'Mall', '2026-07-07', '08:00', '16:00', '1', 'scheduled'],
  ],
  ShiftAssignments: [['instance_id', 'employee_phone', 'status'], ['done', '0500000001', 'assigned'], ['next', P, 'assigned'], ['next', '972500000003', 'assigned']],
  Attendance: [ATT, ['a', 'done', P, '2026-07-05', '2026-07-05T08:00:00Z', '2026-07-05T16:00:00Z', '8', 'closed']],
});

test('archive: past hours stay, coming shifts open up, weekly templates let go', async () => {
  const gw = team();
  assert.deepEqual(await archiveWorker(gw, '050-000-0001', 'UTC', NOW), { ok: true, deleted: false, freed: 1 });
  assert.equal((await listWorkers(gw)).find((w) => w.phone === P)?.active, false);
  assert.equal((await listAttendance(gw, { employeePhone: P })).length, 1);
  assert.deepEqual((await listAssignments(gw)).map((a) => [a.instanceId, a.employeePhone]), [['done', '0500000001'], ['next', '972500000003']]);
  assert.deepEqual((await listRecurring(gw)).filter((r) => r.active).map((r) => r.employeePhone), ['972500000003']);
  assert.equal(await restoreWorker(gw, P), true);
  assert.equal((await listWorkers(gw)).find((w) => w.phone === P)?.active, true);
});

test('archive: when a table can not be read, the person is archived and never deleted', async () => {
  const gw = team();
  const shaky = { ...gw, readTab: (tab: string) => (tab === 'WorkLogs' ? Promise.reject(new Error('unavailable')) : gw.readTab(tab)) };
  assert.deepEqual(await archiveWorker(shaky, '972500000002', 'UTC', NOW), { ok: true, deleted: false, freed: 0 });
  assert.equal((await listWorkers(gw)).find((w) => w.phone === '972500000002')?.active, false);
});

test('archive: someone with no history at all is deleted, and does not turn up as a broken row', async () => {
  const gw = team();
  assert.equal(await hasHistory(gw, '972500000002'), false);
  assert.deepEqual(await archiveWorker(gw, '972500000002', 'UTC', NOW), { ok: true, deleted: true, freed: 0 });
  assert.deepEqual((await listWorkers(gw)).map((w) => w.name), ['Ann', 'Third']);
  assert.deepEqual(await listBrokenWorkers(gw), []);
});

test('archive: refused while the person is on shift, or unknown', async () => {
  const gw = team();
  await gw.appendRow('Attendance', ['b', 'next', P, '2026-07-06', '2026-07-06T08:00:00Z', '', '', 'open']);
  assert.deepEqual(await archiveWorker(gw, P, 'UTC', NOW), { ok: false, error: 'on shift' });
  assert.equal((await listWorkers(gw))[0].active, true);
  assert.deepEqual(await archiveWorker(gw, '972599999999', 'UTC', NOW), { ok: false, error: 'not found' });
});

test('a place gets its contact without losing anything else', async () => {
  const gw = createMemoryGateway({ Places: [['place_name', 'active', 'address', 'my_note'], ['Mall', 'yes', 'Main 1', 'keep']] });
  assert.deepEqual(await setPlaceContact(gw, 'Mall', { name: ' Dana ', phone: '050-0000102' }), { ok: true });
  const [p] = await listPlaces(gw);
  assert.deepEqual([p.contactName, p.contactPhone, p.address], ['Dana', '050-0000102', 'Main 1']);
  assert.equal(rowsToObjects(await gw.readTab('Places'))[0].my_note, 'keep');
  assert.equal((await setPlaceContact(gw, 'Nope', { name: '', phone: '' })).ok, false);
});
