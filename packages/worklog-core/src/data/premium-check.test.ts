import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { premiumCheck } from './premium-check.ts';
import { copyPlaceRest, listPlaces } from './places.ts';
import { DEFAULT_REST, serializeRest } from './place-rest.ts';
import { EMPTY_BRIEFING } from './site-briefing.ts';
import { localWallClockToUTC } from '../time/dates.ts';
import type { Attendance } from './attendance.ts';
import type { ShiftInstance } from './shift-instances.ts';
import type { Place } from './places.ts';
import type { Worker } from './workers.ts';

const TZ = 'Asia/Jerusalem';
const at = (date: string, hhmm: string) => localWallClockToUTC(date, hhmm, TZ);
const place = (name: string, on = false): Place => ({
  name, active: true, lat: '', lng: '', placeId: '', address: '', client: '', geofenceRadiusM: '100', contact: '', contactName: '',
  contactPhone: '', arriveEarlyMins: '', roundShiftTimes: false, roundMaxMins: '', rest: { ...DEFAULT_REST, shabbat: on, holidays: on, days: [] }, briefing: EMPTY_BRIEFING,
  baseRate: '', requiredAttributes: [], notes: '', graceMins: '',
});
const worker = (phone: string, name: string): Worker => ({ phone, name, greeting: '', places: [], active: true, teudatZeut: '' });
const inst = (id: string, location: string, premium = ''): ShiftInstance => ({ id, templateId: '', location, date: '2026-12-18', start: '12:00', end: '20:00', headcount: 1, status: 'scheduled', premium });
const att = (id: string, instanceId: string): Attendance => ({
  id, instanceId, employeePhone: '972501', date: '2026-12-18', checkInAt: at('2026-12-18', '12:00'), checkInLat: '', checkInLng: '', checkInPhoto: '', checkInInGeofence: true,
  checkOutAt: at('2026-12-18', '20:00'), checkOutLat: '', checkOutLng: '', checkOutPhoto: '', checkOutInGeofence: true, hours: '0', status: 'closed',
});

test('Shabbat check: lists a place that counts nothing but has Friday-evening hours, with hours and visits', () => {
  const rows = premiumCheck({
    attendance: [att('a1', 'i1'), att('a2', 'i2'), att('a3', 'i3'), att('a4', 'i4'), att('a5', 'i5')],
    instancesById: new Map([
      ['i1', inst('i1', 'Forgotten')],            // Friday 12:00-20:00 at a place that counts nothing: 4 h in the window
      ['i2', inst('i2', 'Forgotten')],            // a second visit there
      ['i3', inst('i3', 'Counted')],              // the box is on: not listed
      ['i4', inst('i4', 'Forgotten', 'off')],     // someone already decided "don't count": not listed
      ['i5', inst('i5', 'Forgotten', 'on:2')],    // someone already decided "count all": not listed
    ]),
    places: [place('Forgotten'), place('Counted', true)],
    workers: [worker('972501', 'Dana')],
    range: { from: '2026-12-01', to: '2026-12-31' },
    tz: TZ,
  });
  assert.deepEqual(rows, [{ site: 'Forgotten', hours: 8, visits: 2 }]);
});

test('Shabbat check: nothing when no visit falls in the window, and the check never changes the places it looks at', () => {
  const weekday = { ...inst('i1', 'Quiet'), date: '2026-12-16' };
  const visit = { ...att('a1', 'i1'), date: '2026-12-16', checkInAt: at('2026-12-16', '12:00'), checkOutAt: at('2026-12-16', '20:00') };
  const places = [place('Quiet')];
  const rows = premiumCheck({ attendance: [visit], instancesById: new Map([['i1', weekday]]), places, workers: [worker('972501', 'Dana')], range: { from: '2026-12-01', to: '2026-12-31' }, tz: TZ });
  assert.deepEqual(rows, []);
  assert.equal(places[0].rest.shabbat, false, 'the probe works on copies');
});

test('Shabbat check: only the Shabbat box and the Shabbat choice of a shift matter, and holiday hours that are counted are not listed', () => {
  const holidays = { ...DEFAULT_REST, holidays: true, days: [{ label: 'Eve', start: '2026-12-18 18:00', end: '2026-12-18 20:00', multiplier: 2 }] };
  const listed = (premium: string, rest = holidays) => premiumCheck({
    attendance: [att('a1', 'i1')], instancesById: new Map([['i1', inst('i1', 'Site', premium)]]), places: [{ ...place('Site'), rest }],
    workers: [worker('972501', 'Dana')], range: { from: '2026-12-01', to: '2026-12-31' }, tz: TZ,
  }).map((r) => r.hours);
  assert.deepEqual(listed(''), [2], '16:00-18:00; the two hours after that are paid as a holiday');
  assert.deepEqual(listed('holidays:off'), [4], 'a choice about holidays decides nothing about Shabbat');
  assert.deepEqual(listed('shabbat:off'), []);
  assert.deepEqual(listed('shabbat:on'), []);
  assert.deepEqual(listed('', { ...holidays, shabbat: true, holidays: false }), [], 'Shabbat is counted here');
});

const PLACES = ['place_name', 'active', 'lat', 'lng', 'rest_json'];
const withDays = serializeRest({ ...DEFAULT_REST, shabbat: true, holidays: false, weeklyStart: 'Fri 17:00', weeklyEnd: 'Sat 20:00', multiplier: 1.75, billingMultiplier: 1.25, days: [{ label: 'Election day', start: '2027-03-02 07:00', end: '2027-03-02 22:00', multiplier: 2 }] });
const ownDays = serializeRest({ ...DEFAULT_REST, days: [{ label: 'Own day', start: '2027-04-01 08:00', end: '2027-04-01 18:00', multiplier: 1.5 }] });

test('copyPlaceRest: only the Shabbat setting of the targets changes; special days only when asked; a target keeps its own days otherwise', async () => {
  const g = createMemoryGateway({ Places: [PLACES, ['Source', 'yes', '32', '34', withDays], ['A', 'yes', '31', '35', ownDays], ['B', 'yes', '30', '36', '']] });
  assert.deepEqual(await copyPlaceRest(g, 'Source', ['A', 'B'], { includeDays: false }), { ok: true, updated: 2 });
  let [src, a, b] = await listPlaces(g);
  assert.deepEqual([a.rest.shabbat, a.rest.holidays, a.rest.weeklyStart, a.rest.weeklyEnd, a.rest.multiplier, a.rest.billingMultiplier], [true, false, 'Fri 17:00', 'Sat 20:00', 1.75, 1.25]);
  assert.deepEqual(a.rest.days.map((d) => d.label), ['Own day'], 'its own special days stay');
  assert.deepEqual(b.rest.days, [], 'a target without days stays without');
  assert.deepEqual([a.lat, a.lng, a.name], ['31', '35', 'A'], 'nothing else changes');
  assert.deepEqual(src.rest.days.map((d) => d.label), ['Election day'], 'the source is untouched');

  await copyPlaceRest(g, 'Source', ['A'], { includeDays: true });
  [src, a, b] = await listPlaces(g);
  assert.deepEqual(a.rest.days.map((d) => d.label), ['Election day'], 'asked: the source days replace the target days');
  assert.deepEqual(b.rest.days, []);
});

test('copyPlaceRest: an unknown or missing name changes nothing; the source itself and repeats are ignored; an old sheet gets the column', async () => {
  const g = createMemoryGateway({ Places: [['place_name', 'active', 'lat', 'lng'], ['Source', 'yes', '32', '34'], ['A', 'yes', '31', '35']] });
  const before = JSON.stringify(g.dump().Places);
  const unknown = await copyPlaceRest(g, 'Source', ['A', 'Nowhere'], { includeDays: true });
  assert.deepEqual(unknown, { ok: false, error: 'Place not found: Nowhere' });
  assert.equal(JSON.stringify(g.dump().Places), before, 'nothing written, not even the header');
  assert.equal((await copyPlaceRest(g, 'Ghost', ['A'], { includeDays: true })).ok, false);
  assert.equal((await copyPlaceRest(g, 'Source', ['Source'], { includeDays: true })).ok, false, 'only itself: nothing to do');
  assert.equal((await copyPlaceRest(g, 'Source', [], { includeDays: true })).ok, false);

  // An old sheet without the column: copying still works (the source has no setting, so the targets get none) and adds it.
  const g2 = createMemoryGateway({ Places: [['place_name', 'active', 'lat', 'lng'], ['Source', 'yes', '32', '34'], ['A', 'yes', '31', '35']] });
  const done = await copyPlaceRest(g2, 'Source', ['A', 'A'], { includeDays: false });
  assert.deepEqual(done, { ok: true, updated: 1 }, 'a repeated name counts once');
  assert.ok(g2.dump().Places[0].includes('rest_json'));
});
