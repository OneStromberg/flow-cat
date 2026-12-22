import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { todayISO, type Worker } from '@scourage/worklog-core';
import { addDaysISO, loadCheckinData } from './worker-checkin';

const COMPANY_TZ = process.env.COMPANY_TIMEZONE ?? 'UTC';
const TODAY = todayISO(COMPANY_TZ);
const YESTERDAY = '2000-01-01'; // any date != TODAY — instance on this date must never appear

const worker: Worker = {
  phone: '15551230000',
  name: 'Jane',
  greeting: '',
  places: ['Site A', 'Site B'],
  active: true,
  teudatZeut: '',
};

const TEMPLATES_HEADER = ['id', 'location', 'label', 'days', 'start', 'end', 'headcount', 'valid_from', 'valid_to', 'active', 'rate', 'instructions', 'day_times', 'selfie_start', 'selfie_end'];
const INSTANCES_HEADER = ['id', 'template_id', 'location', 'date', 'start', 'end', 'headcount', 'status', 'generated_at'];
const ASSIGN_HEADER = ['instance_id', 'employee_phone', 'source', 'status', 'assigned_at', 'assigned_by', 'rate'];
const PLACES_HEADER = ['place_name', 'active', 'lat', 'lng', 'place_id', 'address', 'client', 'geofence_radius_m', 'contact', 'base_rate', 'required_attributes', 'notes', 'grace_mins'];
const ATTENDANCE_HEADER = [
  'id', 'instance_id', 'employee_phone', 'date',
  'check_in_at', 'check_in_lat', 'check_in_lng', 'check_in_photo', 'check_in_in_geofence',
  'check_out_at', 'check_out_lat', 'check_out_lng', 'check_out_photo', 'check_out_in_geofence',
  'hours', 'status',
];

function attendanceRow(o: {
  id: string; instanceId: string; phone: string; date: string;
  checkInAt: string; checkOutAt: string; hours: string; status: string;
}): string[] {
  return [
    o.id, o.instanceId, o.phone, o.date,
    o.checkInAt, '', '', '', 'no',
    o.checkOutAt, '', '', '', 'no',
    o.hours, o.status,
  ];
}

test('loadCheckinData: today-only assigned instances, attendance join, selfie flags, place info, open-first sort', async () => {
  const gw = createMemoryGateway({
    ShiftTemplates: [
      TEMPLATES_HEADER,
      // selfie required at start only
      ['tpl_1', 'Site A', 'Guard', 'Mon,Tue,Wed,Thu,Fri', '08:00', '16:00', '2', '', '', 'yes', '', 'Wear vest', '', 'yes', ''],
      // selfie required at end only, includes instructions
      ['tpl_2', 'Site B', 'Cleaner', 'Mon,Tue,Wed,Thu,Fri', '09:00', '17:00', '1', '', '', 'yes', '', 'Bring badge', '', '', 'yes'],
    ],
    ShiftInstances: [
      INSTANCES_HEADER,
      ['i1', 'tpl_1', 'Site A', TODAY, '08:00', '16:00', '2', 'scheduled', ''],
      ['i2', 'tpl_2', 'Site B', TODAY, '09:00', '17:00', '1', 'scheduled', ''],
      // assigned to worker but NOT today — must be excluded entirely
      ['i3', 'tpl_1', 'Site A', YESTERDAY, '08:00', '16:00', '2', 'scheduled', ''],
      // today, but NOT assigned to this worker — must be excluded
      ['i4', 'tpl_2', 'Site B', TODAY, '09:00', '17:00', '1', 'scheduled', ''],
    ],
    ShiftAssignments: [
      ASSIGN_HEADER,
      ['i1', worker.phone, 'manual', 'assigned', '', '', ''],
      ['i2', worker.phone, 'manual', 'assigned', '', '', ''],
      ['i3', worker.phone, 'manual', 'assigned', '', '', ''],
      // another worker's assignment to i4 — confirms i4 is excluded because of assignment, not date
      ['i4', '15559998888', 'manual', 'assigned', '', '', ''],
    ],
    Places: [
      PLACES_HEADER,
      ['Site A', 'yes', '32.0', '34.7', 'place_abc', '123 Main St', 'ClientCo', '100', '050-1111111', '', '', '', ''],
      ['Site B', 'yes', '31.5', '35.1', '', '456 Oak Ave', 'OtherCo', '100', '050-2222222', '', '', '', ''],
    ],
    Attendance: [
      ATTENDANCE_HEADER,
      // worker is currently OPEN on i1 (checked in, not out)
      attendanceRow({ id: 'a1', instanceId: 'i1', phone: worker.phone, date: TODAY, checkInAt: `${TODAY}T08:05:00.000Z`, checkOutAt: '', hours: '', status: 'open' }),
      // another worker's attendance on i2 — must not leak into this worker's item
      attendanceRow({ id: 'a2', instanceId: 'i2', phone: '15559998888', date: TODAY, checkInAt: `${TODAY}T09:00:00.000Z`, checkOutAt: `${TODAY}T17:00:00.000Z`, hours: '8', status: 'closed' }),
    ],
  });

  const data = await loadCheckinData(gw, worker);

  assert.equal(data.today, TODAY);
  assert.equal(data.items.length, 2);

  // Open shift (i1) sorts first regardless of start-time proximity.
  assert.equal(data.items[0].instance.id, 'i1');
  assert.equal(data.items[1].instance.id, 'i2');

  const i1 = data.items[0];
  assert.equal(i1.attendance?.status, 'open');
  assert.equal(i1.attendance?.id, 'a1');
  assert.equal(i1.role, 'Guard');
  assert.equal(i1.instructions, 'Wear vest');
  assert.equal(i1.address, '123 Main St');
  assert.equal(i1.contact, '050-1111111');
  assert.match(i1.wazeUrl, /^https:\/\/waze\.com\/ul\?ll=32\.0,34\.7/);
  assert.match(i1.mapsUrl, /place_abc/);
  assert.equal(i1.selfieStart, true);
  assert.equal(i1.selfieEnd, false);

  const i2 = data.items[1];
  // i2 has no attendance for THIS worker (a2 belongs to another worker) — must be null, not leaked.
  assert.equal(i2.attendance, null);
  assert.equal(i2.role, 'Cleaner');
  assert.equal(i2.instructions, 'Bring badge');
  assert.equal(i2.address, '456 Oak Ave');
  assert.equal(i2.selfieStart, false);
  assert.equal(i2.selfieEnd, true);
  // Place has no place_id — mapsUrl must omit the query_place_id param.
  assert.doesNotMatch(i2.mapsUrl, /query_place_id/);
});

test('loadCheckinData: no assigned instances today -> empty items', async () => {
  const gw = createMemoryGateway({
    ShiftTemplates: [TEMPLATES_HEADER],
    ShiftInstances: [INSTANCES_HEADER],
    ShiftAssignments: [ASSIGN_HEADER],
    Places: [PLACES_HEADER],
    Attendance: [ATTENDANCE_HEADER],
  });

  const data = await loadCheckinData(gw, worker);

  assert.deepEqual(data.items, []);
});

test('loadCheckinData: closed attendance preferred when no open record exists for the instance', async () => {
  const gw = createMemoryGateway({
    ShiftTemplates: [
      TEMPLATES_HEADER,
      ['tpl_1', 'Site A', 'Guard', 'Mon,Tue,Wed,Thu,Fri', '08:00', '16:00', '2', '', '', 'yes', '', '', '', '', ''],
    ],
    ShiftInstances: [
      INSTANCES_HEADER,
      ['i1', 'tpl_1', 'Site A', TODAY, '08:00', '16:00', '2', 'scheduled', ''],
    ],
    ShiftAssignments: [
      ASSIGN_HEADER,
      ['i1', worker.phone, 'manual', 'assigned', '', '', ''],
    ],
    Places: [PLACES_HEADER],
    Attendance: [
      ATTENDANCE_HEADER,
      attendanceRow({ id: 'a1', instanceId: 'i1', phone: worker.phone, date: TODAY, checkInAt: `${TODAY}T08:00:00.000Z`, checkOutAt: `${TODAY}T16:00:00.000Z`, hours: '8', status: 'closed' }),
    ],
  });

  const data = await loadCheckinData(gw, worker);

  assert.equal(data.items.length, 1);
  assert.equal(data.items[0].attendance?.status, 'closed');
  assert.equal(data.items[0].attendance?.id, 'a1');
});

test('loadCheckinData: yesterday\'s shift shows while it is still running or still checked in; finished ones drop off', async () => {
  const { yesterdayISO } = await import('@scourage/worklog-core');
  const Y = yesterdayISO(COMPANY_TZ);
  const gw = createMemoryGateway({
    ShiftTemplates: [TEMPLATES_HEADER],
    ShiftInstances: [
      INSTANCES_HEADER,
      ['running', '', 'Site A', Y, '00:01', '23:59', '1', 'scheduled', ''], // day shift, ended yesterday → hidden
      ['night', '', 'Site A', Y, '23:59', '23:58', '1', 'scheduled', ''], // overnight: ends today 23:58 → still running
      ['over', '', 'Site B', Y, '08:00', '16:00', '1', 'scheduled', ''], // ended yesterday → hidden
      ['forgot', '', 'Site B', Y, '09:00', '10:00', '1', 'scheduled', ''], // ended, but still checked in → shown
    ],
    ShiftAssignments: [
      ASSIGN_HEADER,
      ...['running', 'night', 'over', 'forgot'].map((id) => [id, worker.phone, 'manual', 'assigned', '', '', '']),
    ],
    Places: [PLACES_HEADER],
    Attendance: [
      ATTENDANCE_HEADER,
      attendanceRow({ id: 'a1', instanceId: 'forgot', phone: worker.phone, date: Y, checkInAt: `${Y}T07:00:00.000Z`, checkOutAt: '', hours: '', status: 'open' }),
    ],
  });
  const ids = (await loadCheckinData(gw, worker)).items.map((i) => i.instance.id).sort();
  assert.deepEqual(ids, ['forgot', 'night']);
});

test('loadCheckinData: an old shift still checked in shows as stale, not as a card', async () => {
  const gw = createMemoryGateway({
    ShiftTemplates: [TEMPLATES_HEADER],
    ShiftInstances: [INSTANCES_HEADER, ['old', '', 'Site A', '2026-06-29', '08:00', '16:00', '1', 'scheduled', '']],
    ShiftAssignments: [ASSIGN_HEADER, ['old', worker.phone, 'manual', 'assigned', '', '', '']],
    Places: [PLACES_HEADER],
    Attendance: [ATTENDANCE_HEADER,
      attendanceRow({ id: 'a1', instanceId: 'old', phone: worker.phone, date: '2026-06-29', checkInAt: '2026-06-29T05:00:00.000Z', checkOutAt: '', hours: '', status: 'open' })],
  });
  const data = await loadCheckinData(gw, worker);
  assert.deepEqual(data.items, []);
  assert.deepEqual(data.stale, [{ instanceId: 'old', date: '2026-06-29', location: 'Site A' }]);
});

test('loadCheckinData: currentShift is true only while a shift today is still to do or checked in', async () => {
  const gwWith = (status: string, checkOutAt: string) => createMemoryGateway({
    ShiftTemplates: [TEMPLATES_HEADER],
    ShiftInstances: [INSTANCES_HEADER, ['i1', '', 'Site A', TODAY, '00:00', '23:59', '1', 'scheduled', '']],
    ShiftAssignments: [ASSIGN_HEADER, ['i1', worker.phone, 'manual', 'assigned', '', '', '']],
    Places: [PLACES_HEADER],
    Attendance: status ? [ATTENDANCE_HEADER, attendanceRow({ id: 'a1', instanceId: 'i1', phone: worker.phone, date: TODAY, checkInAt: `${TODAY}T00:01:00.000Z`, checkOutAt, hours: '', status })] : [ATTENDANCE_HEADER],
  });
  assert.equal((await loadCheckinData(gwWith('', ''), worker)).currentShift, true); // not started yet
  assert.equal((await loadCheckinData(gwWith('open', ''), worker)).currentShift, true); // checked in
  assert.equal((await loadCheckinData(gwWith('closed', `${TODAY}T00:02:00.000Z`), worker)).currentShift, false); // done
  const empty = createMemoryGateway({ ShiftTemplates: [TEMPLATES_HEADER], ShiftInstances: [INSTANCES_HEADER], ShiftAssignments: [ASSIGN_HEADER], Places: [PLACES_HEADER], Attendance: [ATTENDANCE_HEADER] });
  assert.equal((await loadCheckinData(empty, worker)).currentShift, false);
});

test('loadCheckinData: the place contact (name, phone) and arrive-early reach the shift card and the stale entry', async () => {
  const placesHeader = [...PLACES_HEADER, 'contact_name', 'contact_phone', 'arrive_early_mins'];
  const gw = createMemoryGateway({
    ShiftTemplates: [TEMPLATES_HEADER],
    ShiftInstances: [
      INSTANCES_HEADER,
      ['now', '', 'Site A', TODAY, '08:00', '16:00', '1', 'scheduled', ''],
      ['old', '', 'Site B', '2026-06-29', '08:00', '16:00', '1', 'scheduled', ''],
    ],
    ShiftAssignments: [ASSIGN_HEADER, ['now', worker.phone, 'manual', 'assigned', '', '', ''], ['old', worker.phone, 'manual', 'assigned', '', '', '']],
    Places: [
      placesHeader,
      ['Site A', 'yes', '32.0', '34.7', '', '', '', '100', '', '', '', '', '', 'Dana', '050-123-4567', '15'],
      ['Site B', 'yes', '32.0', '34.7', '', '', '', '100', '', '', '', '', '', 'Moshe', '052-000-1111', ''],
    ],
    Attendance: [ATTENDANCE_HEADER,
      attendanceRow({ id: 'a1', instanceId: 'old', phone: worker.phone, date: '2026-06-29', checkInAt: '2026-06-29T05:00:00.000Z', checkOutAt: '', hours: '', status: 'open' })],
  });
  const data = await loadCheckinData(gw, worker);
  const [card] = data.items;
  assert.deepEqual([card.contactName, card.contactPhone, card.arriveEarlyMins], ['Dana', '050-123-4567', 15]);
  assert.deepEqual(data.stale, [{ instanceId: 'old', date: '2026-06-29', location: 'Site B', contactName: 'Moshe', contactPhone: '052-000-1111' }]);
});

test('loadCheckinData: the shifts after today come soonest first, with address, navigation, contact and instructions', async () => {
  const gw = createMemoryGateway({
    ShiftTemplates: [TEMPLATES_HEADER, ['tpl_1', 'Site A', 'Guard', 'Mon', '08:00', '16:00', '1', '', '', 'yes', '', 'Wear vest', '', '', '']],
    ShiftInstances: [
      INSTANCES_HEADER,
      ['later', '', 'Site B', addDaysISO(TODAY, 5), '08:00', '16:00', '1', 'scheduled', ''],
      ['next', 'tpl_1', 'Site A', addDaysISO(TODAY, 2), '08:00', '16:00', '1', 'scheduled', ''],
      ['cancelled', 'tpl_1', 'Site A', addDaysISO(TODAY, 1), '08:00', '16:00', '1', 'cancelled', ''],
      ['not-mine', 'tpl_1', 'Site A', addDaysISO(TODAY, 1), '08:00', '16:00', '1', 'scheduled', ''],
    ],
    ShiftAssignments: [ASSIGN_HEADER, ...['later', 'next', 'cancelled'].map((id) => [id, worker.phone, 'manual', 'assigned', '', '', ''])],
    Places: [
      ['place_name', 'active', 'lat', 'lng', 'address', 'contact_name', 'contact_phone', 'arrive_early_mins'],
      ['Site A', 'yes', '32.0', '34.7', '1 A St', 'Dana', '050-0000100', '15'],
      ['Site B', 'yes', '', '', '2 B St', '', '', ''],
    ],
    Attendance: [ATTENDANCE_HEADER],
  });
  const { items, upcoming } = await loadCheckinData(gw, worker);
  assert.deepEqual(items, []);
  assert.deepEqual(upcoming.map((s) => s.instanceId), ['next', 'later']);
  const [next, later] = upcoming;
  assert.deepEqual(
    [next.location, next.address, next.contactName, next.contactPhone, next.arriveEarlyMins, next.role, next.instructions],
    ['Site A', '1 A St', 'Dana', '050-0000100', 15, 'Guard', 'Wear vest'],
  );
  assert.match(next.wazeUrl, /32\.0,34\.7/);
  assert.deepEqual([later.wazeUrl, later.mapsUrl], ['', ''], 'no navigation links to a place without coordinates');
});

test('loadCheckinData: with no shift today, the contact is the one of the place the worker guards', async () => {
  const CONTACT_PLACES = ['place_name', 'active', 'contact_name', 'contact_phone'];
  const load = async (o: { next?: string; last?: string; places?: string[] }) => {
    const shifts = [
      ...(o.next ? [['next', '', o.next, addDaysISO(TODAY, 3), '08:00', '16:00', '1', 'scheduled', '']] : []),
      ...(o.last ? [
        ['old', '', 'Site Assigned', addDaysISO(TODAY, -90), '08:00', '16:00', '1', 'scheduled', ''],
        ['last', '', o.last, addDaysISO(TODAY, -40), '08:00', '16:00', '1', 'scheduled', ''],
      ] : []),
    ];
    const gw = createMemoryGateway({
      ShiftTemplates: [TEMPLATES_HEADER],
      ShiftInstances: [INSTANCES_HEADER, ...shifts],
      ShiftAssignments: [ASSIGN_HEADER, ...shifts.map(([id]) => [id, worker.phone, 'manual', 'assigned', '', '', ''])],
      Places: [CONTACT_PLACES,
        ['Site Next', 'yes', 'Dana', '050-1'], ['Site Last', 'yes', 'Moshe', '050-2'], ['Site Assigned', 'yes', 'Yael', '050-3'],
        ['Site Empty', 'yes', '', ''], ['Site Name Only', 'yes', 'Avi', ''], ['Site Closed', 'no', 'Gone', '050-9']],
      Attendance: [ATTENDANCE_HEADER, ...(o.last ? [
        attendanceRow({ id: 'a1', instanceId: 'last', phone: worker.phone, date: addDaysISO(TODAY, -40), checkInAt: `${addDaysISO(TODAY, -40)}T08:00:00.000Z`, checkOutAt: `${addDaysISO(TODAY, -40)}T16:00:00.000Z`, hours: '8', status: 'closed' }),
        attendanceRow({ id: 'a0', instanceId: 'old', phone: worker.phone, date: addDaysISO(TODAY, -90), checkInAt: `${addDaysISO(TODAY, -90)}T08:00:00.000Z`, checkOutAt: `${addDaysISO(TODAY, -90)}T16:00:00.000Z`, hours: '8', status: 'closed' }),
      ] : [])],
    });
    return (await loadCheckinData(gw, { ...worker, places: o.places ?? [] })).siteContact;
  };
  assert.deepEqual(await load({ next: 'Site Next', last: 'Site Last', places: ['Site Assigned'] }), { name: 'Dana', phone: '050-1' }, 'the next shift comes first');
  assert.deepEqual(await load({ last: 'Site Last', places: ['Site Assigned'] }), { name: 'Moshe', phone: '050-2' }, 'then the place of the latest shift worked');
  assert.deepEqual(await load({ places: ['Site Empty', 'Site Assigned'] }), { name: 'Yael', phone: '050-3' }, 'then a place on the worker card');
  assert.deepEqual(await load({ next: 'Site Empty', last: 'Site Last' }), { name: 'Moshe', phone: '050-2' }, 'a place without a contact is skipped');
  assert.deepEqual(await load({ next: 'Site Name Only', last: 'Site Last' }), { name: 'Moshe', phone: '050-2' }, 'someone who can be called beats a name without a phone');
  assert.deepEqual(await load({ next: 'Site Name Only' }), { name: 'Avi', phone: '' }, 'a name alone is still better than nobody');
  assert.equal(await load({ last: 'Site Closed', places: ['Site Empty'] }), null, 'a closed place or no contact anywhere: the company number is used');
});
