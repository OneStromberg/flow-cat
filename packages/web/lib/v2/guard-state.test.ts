import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CheckinData, InstanceWithAttendance } from '../data/worker-checkin';
import { guardView, metersBetween, type Loc } from './guard-state';

const at = (hhmm: string) => Date.parse(`2026-12-22T${hhmm}:00Z`);
const SITE = { lat: 32.1663, lng: 34.8436, radiusM: 120 };
const HERE: Loc = { kind: 'fix', lat: 32.1664, lng: 34.8436, at: 0 };
const FAR: Loc = { kind: 'fix', lat: 32.1763, lng: 34.8436, at: 0 }; // about 1.1 km north

function item(over: Partial<InstanceWithAttendance> = {}, attendance: Partial<InstanceWithAttendance['attendance']> = null): InstanceWithAttendance {
  return {
    instance: { id: 'i1', templateId: 't', location: 'Tech Park', date: '2026-12-22', start: '09:00', end: '17:00', headcount: 1, status: 'scheduled' },
    attendance: attendance as InstanceWithAttendance['attendance'],
    role: '', instructions: '', contact: '', selfieStart: false, selfieEnd: false, site: SITE, graceMins: 10,
    address: '', contactName: '', contactPhone: '', arriveEarlyMins: 0, wazeUrl: '', mapsUrl: '',
    startAt: '2026-12-22T09:00:00.000Z', endAt: '2026-12-22T17:00:00.000Z', ...over,
  };
}
const data = (items: InstanceWithAttendance[], upcoming: unknown[] = []): CheckinData =>
  ({ items, upcoming, today: '2026-12-22', tz: 'UTC', stale: [], siteContact: null, managerPhone: '' }) as unknown as CheckinData;

test('metersBetween: about 111 m per 0.001 degree of latitude', () => {
  assert.ok(Math.abs(metersBetween(32, 34, 32.001, 34) - 111.2) < 1);
});

test('no shift today: off, with the next shift when there is one', () => {
  assert.deepEqual(guardView(data([]), at('08:00'), { kind: 'ask' }), { kind: 'off', next: null });
  const v = guardView(data([], [{ instanceId: 'n' }]), at('08:00'), { kind: 'ask' });
  assert.equal(v.kind === 'off' && v.next?.instanceId, 'n');
});

test('to do: far away long before the start is just the countdown', () => {
  const v = guardView(data([item()]), at('08:12'), FAR);
  assert.ok(v.kind === 'todo');
  assert.equal(v.where, 'far');
  assert.equal(v.soon, false);
  assert.equal(v.startsInMins, 48);
  assert.ok(v.meters! > 1000 && v.meters! < 1200);
});

test('to do: far away when it is time to be there counts as too far', () => {
  const v = guardView(data([item()]), at('08:50'), FAR);
  assert.equal(v.kind === 'todo' && v.soon, true);
  // The place can ask people to come earlier than the usual 15 minutes.
  const early = guardView(data([item({ arriveEarlyMins: 30 })]), at('08:35'), FAR);
  assert.equal(early.kind === 'todo' && early.soon, true);
});

test('to do: inside the zone the shift can start, and lateness is counted', () => {
  const v = guardView(data([item()]), at('09:12'), HERE);
  assert.ok(v.kind === 'todo');
  assert.equal(v.where, 'here');
  assert.equal(v.startsInMins, -12);
});

test('to do: a place without coordinates needs a position but no distance', () => {
  assert.equal((guardView(data([item({ site: null })]), at('08:50'), FAR) as { where: string }).where, 'here');
  assert.equal((guardView(data([item({ site: null })]), at('08:50'), { kind: 'denied' }) as { where: string }).where, 'denied');
});

test('to do: every reason the location is not known is passed on', () => {
  for (const kind of ['ask', 'checking', 'denied', 'nosignal'] as const) {
    const v = guardView(data([item()]), at('08:50'), { kind });
    assert.equal(v.kind === 'todo' && v.where, kind);
  }
});

test('on shift: time left, progress, and the time after the planned end', () => {
  const open = { status: 'open', checkInAt: '2026-12-22T08:52:00.000Z' };
  const v = guardView(data([item({}, open)]), at('13:00'), HERE);
  assert.ok(v.kind === 'on');
  assert.equal(v.leftMins, 240);
  assert.equal(v.progress, 0.5);
  const over = guardView(data([item({}, open)]), at('17:20'), HERE);
  assert.ok(over.kind === 'on');
  assert.equal(over.leftMins, -20);
  assert.equal(over.progress, 1);
  const before = guardView(data([item({}, open)]), at('08:55'), HERE);
  assert.ok(before.kind === 'on');
  assert.equal(before.progress, 0);
  assert.equal(before.leftMins, 480); // paid time starts at 09:00, so waiting is not counted as "left"
});

test('finished, missed and cancelled shifts', () => {
  assert.equal(guardView(data([item({}, { status: 'closed', checkInAt: 'x', checkOutAt: 'y' })]), at('17:03'), HERE).kind, 'done');
  assert.equal(guardView(data([item({}, { status: 'corrected' })]), at('17:03'), HERE).kind, 'done');
  assert.equal(guardView(data([item()]), at('17:01'), HERE).kind, 'missed');
  const cancelled = item();
  cancelled.instance.status = 'cancelled';
  assert.equal(guardView(data([cancelled]), at('08:00'), HERE).kind, 'cancelled');
});
