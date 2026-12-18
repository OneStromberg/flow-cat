import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReportShifts, dayBlockHeight, monthDays, reportPeriodError, reportPhoneKey, MAX_REPORT_DAYS } from './hours-report.ts';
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
  contactPhone: '', arriveEarlyMins: '', roundShiftTimes: false, roundMaxMins: '', briefing: EMPTY_BRIEFING, baseRate: '', requiredAttributes: [], notes: '', graceMins: '', ...extra,
});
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
  restWindows: [],
  range: { from: '2026-12-01', to: '2026-12-31' },
  tz: TZ,
};

test('buildReportShifts: effective times in company wall-clock, hours and the Shabbat split', () => {
  const rows = buildReportShifts({
    ...base,
    places: [place('Site A')],
    attendance: [
      att('a1', 'i1', '972501', '2026-12-16', at('2026-12-16', '15:04'), at('2026-12-16', '22:06')),
      // Saturday night shift 22:00-06:00: Shabbat until Sunday 04:00 (default weekly window)
      att('a2', 'i2', '972501', '2026-12-19', at('2026-12-19', '22:00'), at('2026-12-20', '06:00')),
    ],
  });
  assert.equal(rows.length, 2);
  assert.deepEqual([rows[0].date, rows[0].site, rows[0].workerName, rows[0].start, rows[0].end, rows[0].hours], ['2026-12-16', 'Site A', 'Dana', '15:04', '22:06', 7.03]);
  assert.deepEqual([rows[1].start, rows[1].end, rows[1].hours, rows[1].regularHours, rows[1].premiumHours], ['22:00', '06:00', 8, 2, 6]);
});

test('buildReportShifts: hours are always the difference of the Start and End a row shows, seconds or not', () => {
  const rows = buildReportShifts({
    ...base,
    places: [place('Site A')],
    attendance: [
      // 15:04:40 → 22:06:10 shows as 15:04 → 22:06 (7h02m), not 7h01m30s
      att('a1', 'i1', '972501', '2026-12-16', `${at('2026-12-16', '15:04').slice(0, 17)}40.000Z`, `${at('2026-12-16', '22:06').slice(0, 17)}10.000Z`),
    ],
  });
  assert.deepEqual([rows[0].start, rows[0].end, rows[0].hours], ['15:04', '22:06', 7.03]);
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
