import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReportShifts, createShiftCalculator, dayBlockHeight, monthDays, reportPeriodError, reportPhoneKey, MAX_REPORT_DAYS } from './hours-report.ts';
import { DEFAULT_REST, type PlaceRest } from './place-rest.ts';
import type { Attendance } from './attendance.ts';
import type { ShiftInstance } from './shift-instances.ts';
import type { Place } from './places.ts';
import type { Worker } from './workers.ts';
import { EMPTY_BRIEFING } from './site-briefing.ts';
import { localWallClockToUTC } from '../time/dates.ts';

const TZ = 'Asia/Jerusalem';
const at = (date: string, hhmm: string) => localWallClockToUTC(date, hhmm, TZ);

const place = (name: string, extra: Partial<Place> = {}): Place => ({
  name, active: true, lat: '', lng: '', placeId: '', address: '', client: '', geofenceRadiusM: '100', contact: '', contactName: '',
  contactPhone: '', arriveEarlyMins: '', roundShiftTimes: false, roundMaxMins: '', rest: { ...DEFAULT_REST, days: [] }, briefing: EMPTY_BRIEFING, baseRate: '', requiredAttributes: [], notes: '', graceMins: '', ...extra,
});
/** A place that counts Shabbat hours (Fri 16:00 – Sun 04:00 at 150% unless said otherwise). */
const shabbatPlace = (name: string, over: Partial<PlaceRest> = {}): Place => place(name, { rest: { ...DEFAULT_REST, shabbat: true, holidays: true, days: [], ...over } });
const worker = (phone: string, name: string, extra: Partial<Worker> = {}): Worker => ({ phone, name, greeting: '', places: [], active: true, teudatZeut: '', ...extra });
const inst = (id: string, location: string, date: string, start: string, end: string): ShiftInstance =>
  ({ id, templateId: '', location, date, start, end, headcount: 1, status: 'scheduled' });
const att = (id: string, instanceId: string, phone: string, date: string, checkIn: string, checkOut: string, status = 'closed'): Attendance => ({
  id, instanceId, employeePhone: phone, date, checkInAt: checkIn, checkInLat: '', checkInLng: '', checkInPhoto: '', checkInInGeofence: true,
  checkOutAt: checkOut, checkOutLat: '', checkOutLng: '', checkOutPhoto: '', checkOutInGeofence: true, hours: '0', status,
});

const base = {
  instancesById: new Map([
    ['i1', inst('i1', 'Site A', '2026-12-16', '15:00', '22:00')],
    ['i2', inst('i2', 'Site A', '2026-12-19', '22:00', '06:00')],
  ]),
  workers: [worker('972501', 'Dana'), worker('972502', 'Moshe', { roundMode: 'off' })],
  range: { from: '2026-12-01', to: '2026-12-31' },
  tz: TZ,
};

test('buildReportShifts: effective times in company wall-clock, hours and the Shabbat split', () => {
  const rows = buildReportShifts({
    ...base,
    places: [shabbatPlace('Site A')],
    attendance: [
      att('a1', 'i1', '972501', '2026-12-16', at('2026-12-16', '15:04'), at('2026-12-16', '22:06')),
      // Saturday night shift 22:00-06:00: Shabbat until Sunday 04:00 at this place
      att('a2', 'i2', '972501', '2026-12-19', at('2026-12-19', '22:00'), at('2026-12-20', '06:00')),
    ],
  });
  assert.equal(rows.length, 2);
  assert.deepEqual([rows[0].date, rows[0].site, rows[0].workerName, rows[0].start, rows[0].end, rows[0].hours], ['2026-12-16', 'Site A', 'Dana', '15:04', '22:06', 7.03]);
  assert.deepEqual([rows[1].start, rows[1].end, rows[1].hours, rows[1].regularHours, rows[1].premiumHours, rows[1].paidHours], ['22:00', '06:00', 8, 2, 6, 11]);
});

test('buildReportShifts: Shabbat hours are not counted until the place turns them on, and each place has its own', () => {
  const instancesById = new Map([
    ['i2', inst('i2', 'Site A', '2026-12-19', '22:00', '06:00')],
    ['i3', inst('i3', 'Site B', '2026-12-19', '22:00', '06:00')],
    ['i4', inst('i4', 'Site C', '2026-12-19', '22:00', '06:00')],
  ]);
  const checkIn = at('2026-12-19', '22:00');
  const checkOut = at('2026-12-20', '06:00');
  const rows = buildReportShifts({
    ...base,
    instancesById,
    places: [
      place('Site A'), // box off (the starting state of every place)
      shabbatPlace('Site B', { multiplier: 2 }),
      shabbatPlace('Site C', { weeklyStart: 'Sat 23:00', weeklyEnd: 'Sun 01:00' }),
    ],
    attendance: [
      att('a2', 'i2', '972501', '2026-12-19', checkIn, checkOut),
      att('a3', 'i3', '972501', '2026-12-19', checkIn, checkOut),
      att('a4', 'i4', '972501', '2026-12-19', checkIn, checkOut),
    ],
  });
  const bySite = Object.fromEntries(rows.map((r) => [r.site, [r.hours, r.regularHours, r.premiumHours, r.paidHours]]));
  assert.deepEqual(bySite['Site A'], [8, 8, 0, 8], 'not counted: all regular');
  assert.deepEqual(bySite['Site B'], [8, 2, 6, 14], 'own coefficient: 2 h + 6 h at 200%');
  assert.deepEqual(bySite['Site C'], [8, 6, 2, 9], 'own hours: only 23:00-01:00 is premium');
});

test("a shift's own Shabbat/holiday setting beats its place: off removes the premium, on makes every hour premium", () => {
  const night = (id: string, location: string, premium: string): ShiftInstance => ({ ...inst(id, location, '2026-12-19', '22:00', '06:00'), premium });
  const instancesById = new Map([
    ['i1', night('i1', 'Shabbat place', 'off')],      // Saturday night at a place that counts Shabbat, switched off
    ['i2', night('i2', 'Shabbat place', '')],         // the same, following the place
    ['i3', night('i3', 'Plain place', 'on:2')],       // a place that counts nothing, every hour premium at 200%
    ['i4', night('i4', 'Plain place', '')],           // the same, following the place
    ['i5', night('i5', 'Shabbat place', 'on:1.75')],  // on at a Shabbat place: every hour, at the shift's coefficient (not the place's)
  ]);
  const checkIn = at('2026-12-19', '22:00');
  const checkOut = at('2026-12-20', '06:00');
  const rows = buildReportShifts({
    ...base,
    instancesById,
    places: [shabbatPlace('Shabbat place'), place('Plain place')],
    attendance: ['i1', 'i2', 'i3', 'i4', 'i5'].map((i) => att(`a_${i}`, i, '972501', '2026-12-19', checkIn, checkOut)),
  });
  const byShift = Object.fromEntries(rows.map((r, n) => [n, [r.regularHours, r.premiumHours, r.paidHours]]));
  // Rows come back sorted by date, start and worker name, which is stable for equal rows: i1..i5 in order.
  assert.deepEqual(byShift, {
    0: [8, 0, 8],     // off: all regular
    1: [2, 6, 11],    // follow the place: 6 h premium at 150%, 2 regular
    2: [0, 8, 16],    // on:2 at a plain place: all 8 h at 200%
    3: [8, 0, 8],     // follow a plain place: nothing
    4: [0, 8, 14],    // on:1.75: all 8 h at 175%
  });
});

/** Saturday 08:00–16:00 with a special day at 200% from 12:00: 4 hours of Shabbat, then 4 that are both. [regular, Shabbat, holiday, paid] */
function saturday(rest: Partial<PlaceRest>, premium = '', known = true): number[] {
  const days = [{ label: 'Election day', start: '2026-12-19 12:00', end: '2026-12-19 20:00', multiplier: 2 }];
  const [r] = buildReportShifts({
    ...base, instancesById: new Map([['i1', { ...inst('i1', 'Site A', '2026-12-19', '08:00', '16:00'), premium }]]),
    places: known ? [shabbatPlace('Site A', { days, ...rest })] : [],
    attendance: [att('a1', 'i1', '972501', '2026-12-19', at('2026-12-19', '08:00'), at('2026-12-19', '16:00'))],
  });
  assert.equal(r.regularHours + r.shabbatHours + r.holidayHours, r.hours, 'the three add up to the total');
  assert.equal(r.shabbatHoursExact + r.holidayHoursExact, r.premiumHoursExact);
  return [r.regularHours, r.shabbatHours, r.holidayHours, r.paidHours];
}

test('a place counts Shabbat and holidays apart; an hour that is both is a holiday hour while holidays count', () => {
  assert.deepEqual(saturday({ shabbat: true, holidays: true }), [0, 4, 4, 14]);
  assert.deepEqual(saturday({ shabbat: true, holidays: false }), [0, 8, 0, 12]);
  assert.deepEqual(saturday({ shabbat: false, holidays: true }), [4, 0, 4, 12]);
  assert.deepEqual(saturday({ shabbat: false, holidays: false }), [8, 0, 0, 8]);
});

test("a shift's choice wins over the box of its place, for Shabbat and holidays apart, at the times and coefficients of the place", () => {
  const both = { shabbat: true, holidays: true }, none = { shabbat: false, holidays: false };
  assert.deepEqual(saturday(both, 'shabbat:off'), [4, 0, 4, 12]);
  assert.deepEqual(saturday(both, 'holidays:off'), [0, 8, 0, 12]);
  assert.deepEqual(saturday(both, 'off'), [8, 0, 0, 8]);
  assert.deepEqual(saturday(none, 'shabbat:on'), [0, 8, 0, 12]);
  assert.deepEqual(saturday({ ...none, multiplier: 1.75, weeklyEnd: 'Sat 10:00' }, 'shabbat:on'), [6, 2, 0, 9.5], 'the saved times and coefficient');
  assert.deepEqual(saturday(none, 'holidays:on'), [4, 0, 4, 12]);
  assert.deepEqual(saturday(none, 'shabbat:on,holidays:on'), [0, 4, 4, 14]);
  assert.deepEqual(saturday(none, 'on:1.5'), [0, 0, 8, 12], 'every hour of the shift');
  assert.deepEqual(saturday({}, 'shabbat:on', false), [0, 8, 0, 12], 'a place that is gone: the usual times');
});

test('shifts of one place with different settings do not mix', () => {
  const day = (id: string, premium: string): [string, ShiftInstance] => [id, { ...inst(id, 'Site A', '2026-12-19', '08:00', '16:00'), premium }];
  const rows = buildReportShifts({
    ...base, instancesById: new Map([day('i1', ''), day('i2', 'shabbat:off'), day('i3', '')]), places: [shabbatPlace('Site A')],
    attendance: ['i1', 'i2', 'i3'].map((i) => att(`a_${i}`, i, '972501', '2026-12-19', at('2026-12-19', '08:00'), at('2026-12-19', '16:00'))),
  });
  assert.deepEqual(rows.map((r) => r.shabbatHours), [8, 0, 8]);
});

test('a shift setting does not touch hours typed by hand, and an unreadable value follows the place', () => {
  const instancesById = new Map([['i1', { ...inst('i1', 'Shabbat place', '2026-12-19', '22:00', '06:00'), premium: 'on:2' }], ['i2', { ...inst('i2', 'Shabbat place', '2026-12-19', '22:00', '06:00'), premium: 'gibberish' }]]);
  const typed = att('a1', 'i1', '972501', '2026-12-19', at('2026-12-19', '22:00'), at('2026-12-20', '06:00'), 'corrected');
  typed.hours = '6.5';
  const rows = buildReportShifts({
    ...base, instancesById, places: [shabbatPlace('Shabbat place')],
    attendance: [typed, att('a2', 'i2', '972502', '2026-12-19', at('2026-12-19', '22:00'), at('2026-12-20', '06:00'))],
  });
  const dana = rows.find((r) => r.workerName === 'Dana')!;
  const moshe = rows.find((r) => r.workerName === 'Moshe')!;
  assert.deepEqual([dana.hours, dana.premiumHours, dana.paidHours], [6.5, 0, 6.5], 'the typed hours stay as typed');
  assert.deepEqual([moshe.regularHours, moshe.premiumHours], [2, 6], 'gibberish follows the place');
});

test('createShiftCalculator gives the same rows as buildReportShifts, one visit at a time', () => {
  const places = [shabbatPlace('Site A')];
  const a2 = att('a2', 'i2', '972501', '2026-12-19', at('2026-12-19', '22:00'), at('2026-12-20', '06:00'));
  const calc = createShiftCalculator({ ...base, places });
  assert.deepEqual(calc(a2), buildReportShifts({ ...base, places, attendance: [a2] })[0]);
  assert.equal(calc(att('a3', 'i1', '972502', '2026-12-16', at('2026-12-16', '15:00'), '', 'open')), null, 'an open visit is not a row');
  assert.equal(calc({ ...a2, date: '2027-02-01' }), null, 'outside the period');
});

test('buildReportShifts: hours are always the difference of the Start and End a row shows, seconds or not', () => {
  const rows = buildReportShifts({
    ...base,
    places: [place('Site A')],
    attendance: [
      // 15:04:40 → 22:06:10 shows as 15:05 → 22:06 (7h01m), not 7h01m30s
      att('a1', 'i1', '972501', '2026-12-16', `${at('2026-12-16', '15:04').slice(0, 17)}40.000Z`, `${at('2026-12-16', '22:06').slice(0, 17)}10.000Z`),
    ],
  });
  assert.deepEqual([rows[0].start, rows[0].end, rows[0].hours], ['15:05', '22:06', 7.02]);
  const mins = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3));
  assert.equal(rows[0].hours, Math.round(((mins(rows[0].end) - mins(rows[0].start)) / 60) * 100) / 100);
  assert.equal(rows[0].regularHours + rows[0].premiumHours, rows[0].hours, 'the split adds up to the same hours');
});

test('buildReportShifts: place rounding snaps start/end to the schedule; a worker "off" overrides the place', () => {
  const places = [place('Site A', { roundShiftTimes: true, roundMaxMins: '10' })];
  const attendance = [
    att('a1', 'i1', '972501', '2026-12-16', at('2026-12-16', '15:04'), at('2026-12-16', '22:06')),
    att('a2', 'i1', '972502', '2026-12-16', at('2026-12-16', '15:04'), at('2026-12-16', '22:06')),
  ];
  const rows = buildReportShifts({ ...base, places, attendance });
  const dana = rows.find((r) => r.workerName === 'Dana')!;
  const moshe = rows.find((r) => r.workerName === 'Moshe')!;
  assert.deepEqual([dana.start, dana.end, dana.hours], ['15:00', '22:00', 7]);
  assert.deepEqual([moshe.start, moshe.end, moshe.hours], ['15:04', '22:06', 7.03]);
});

test('buildReportShifts: only closed visits inside the range, rows sorted by date then start', () => {
  const rows = buildReportShifts({
    ...base,
    places: [place('Site A')],
    attendance: [
      att('a2', 'i2', '972501', '2026-12-19', at('2026-12-19', '22:00'), at('2026-12-20', '06:00')),
      att('a1', 'i1', '972501', '2026-12-16', at('2026-12-16', '15:00'), at('2026-12-16', '22:00')),
      att('a3', 'i1', '972502', '2026-12-16', at('2026-12-16', '15:00'), '', 'open'),
      att('a4', 'i1', '972502', '2027-01-05', at('2027-01-05', '15:00'), at('2027-01-05', '22:00')),
    ],
  });
  assert.deepEqual(rows.map((r) => r.date), ['2026-12-16', '2026-12-19']);
});

test('buildReportShifts: an old row without usable times keeps its stored hours as regular hours', () => {
  const old = att('a1', 'i1', '972501', '2026-12-16', '', '');
  old.hours = '7.5';
  const [row] = buildReportShifts({ ...base, places: [place('Site A')], attendance: [old] });
  assert.deepEqual([row.start, row.end, row.hours, row.regularHours, row.premiumHours], ['', '', 7.5, 7.5, 0]);
});

test('buildReportShifts: hours an admin typed in on a correction are kept as typed, not worked out again from the times', () => {
  const typed = att('a1', 'i1', '972501', '2026-12-16', at('2026-12-16', '15:00'), at('2026-12-16', '22:00'), 'corrected');
  typed.hours = '6.5'; // the admin's own number; the times alone would give 7
  const fromTimes = att('a2', 'i1', '972502', '2026-12-16', at('2026-12-16', '15:00'), at('2026-12-16', '22:00'), 'corrected');
  fromTimes.hours = '7'; // a correction of the times: worked out as usual
  const rows = buildReportShifts({ ...base, places: [shabbatPlace('Site A')], attendance: [typed, fromTimes] });
  const dana = rows.find((r) => r.workerName === 'Dana')!;
  const moshe = rows.find((r) => r.workerName === 'Moshe')!;
  assert.deepEqual([dana.start, dana.end, dana.hours, dana.regularHours, dana.paidHours], ['', '', 6.5, 6.5, 6.5]);
  assert.deepEqual([moshe.start, moshe.end, moshe.hours], ['15:00', '22:00', 7]);
});

test('dayBlockHeight: every day gets the height of the busiest day (at least 1)', () => {
  assert.equal(dayBlockHeight(['2026-12-01', '2026-12-01', '2026-12-02'].map((date) => ({ date }))), 2);
  assert.equal(dayBlockHeight(['2026-12-01', ...Array(6).fill('2026-12-02')].map((date) => ({ date }))), 6);
  assert.equal(dayBlockHeight([]), 1);
});

test('monthDays lists every calendar day from..to', () => {
  assert.deepEqual(monthDays('2026-12-30', '2027-01-02'), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  assert.equal(monthDays('2026-12-01', '2026-12-31').length, 31);
});

test('reportPhoneKey: the same worker typed 050… or 9725… is one worker; other ids are left alone', () => {
  assert.equal(reportPhoneKey('0501234567'), reportPhoneKey('972501234567'));
  assert.equal(reportPhoneKey('972501234567'), '972501234567');
  assert.equal(reportPhoneKey('w-1'), 'w-1');
});

test('reportPeriodError: a period the day-block sheets cannot cover is refused instead of being cut short', () => {
  assert.equal(reportPeriodError('2026-12-01', '2026-12-31'), null);
  assert.equal(reportPeriodError('2026-12-01', '2026-12-01'), null, 'one day is fine');
  assert.equal(monthDays('2025-01-01', '2026-12-31').length, MAX_REPORT_DAYS, 'the sheet itself would stop at the limit');
  assert.match(reportPeriodError('2025-01-01', '2026-12-31') ?? '', /730 days.*at most 400/);
  assert.equal(reportPeriodError('2026-01-01', '2027-02-04'), null, 'exactly 400 days is allowed');
  assert.match(reportPeriodError('2026-01-01', '2027-02-05') ?? '', /401 days/);
  assert.match(reportPeriodError('2026-12-31', '2026-12-01') ?? '', /after the end/);
  assert.match(reportPeriodError('', '2026-12-01') ?? '', /two dates/);
  assert.match(reportPeriodError('2026-13-45', '2026-12-01') ?? '', /two dates/);
});
