import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hoursByWorkerTable, hoursBySiteTable, payrollRows, payrollTable, summarySheet, type PayrollContext } from './hours-tables.ts';
import { DEFAULT_REST } from './place-rest.ts';
import { EMPTY_BRIEFING } from './site-briefing.ts';
import { localWallClockToUTC } from '../time/dates.ts';
import type { Attendance } from './attendance.ts';
import type { ShiftInstance } from './shift-instances.ts';
import type { Place } from './places.ts';
import type { Worker } from './workers.ts';
import type { Adjustment } from './payroll.ts';
import type { ShiftAssignment } from './shift-assignments.ts';

const TZ = 'Asia/Jerusalem';
const at = (date: string, hhmm: string) => localWallClockToUTC(date, hhmm, TZ);

const place = (name: string, extra: Partial<Place> = {}): Place => ({
  name, active: true, lat: '', lng: '', placeId: '', address: '', client: '', geofenceRadiusM: '100', contact: '', contactName: '',
  contactPhone: '', arriveEarlyMins: '', roundShiftTimes: false, roundMaxMins: '', rest: { ...DEFAULT_REST, days: [] }, briefing: EMPTY_BRIEFING,
  baseRate: '', requiredAttributes: [], notes: '', graceMins: '', ...extra,
});
/** A place that counts every hour of the week as Shabbat at 150%: easy to calculate by hand. */
const allWeek = (name: string) => place(name, { rest: { ...DEFAULT_REST, shabbat: true, holidays: true, weeklyStart: 'Sun 00:00', weeklyEnd: 'Sat 23:59', days: [] } });
const worker = (phone: string, name: string, extra: Partial<Worker> = {}): Worker => ({ phone, name, greeting: '', places: [], active: true, teudatZeut: '', ...extra });
const inst = (id: string, location: string, date: string): ShiftInstance => ({ id, templateId: '', location, date, start: '09:00', end: '16:00', headcount: 1, status: 'scheduled' });
const att = (id: string, instanceId: string, phone: string, date: string, checkOutHm: string): Attendance => ({
  id, instanceId, employeePhone: phone, date, checkInAt: at(date, '09:00'), checkInLat: '', checkInLng: '', checkInPhoto: '', checkInInGeofence: true,
  checkOutAt: at(date, checkOutHm), checkOutLat: '', checkOutLng: '', checkOutPhoto: '', checkOutInGeofence: true, hours: '0', status: 'closed',
});

const base = {
  range: { from: '2026-12-01', to: '2026-12-31' },
  tz: TZ,
  templates: [],
  assignments: [] as ShiftAssignment[],
  adjustments: [] as Adjustment[],
};

test('payroll: pay is worked out from exact minutes and rounded once (3 shifts of 7h07m at 150% and 50 per hour)', () => {
  const ctx: PayrollContext = {
    ...base,
    places: [allWeek('Site A')],
    workers: [worker('972501234567', 'Dana', { payRate: '50' })],
    instancesById: new Map([['i1', inst('i1', 'Site A', '2026-12-14')], ['i2', inst('i2', 'Site A', '2026-12-15')], ['i3', inst('i3', 'Site A', '2026-12-16')]]),
    attendance: [
      att('a1', 'i1', '972501234567', '2026-12-14', '16:07'),
      att('a2', 'i2', '972501234567', '2026-12-15', '16:07'),
      att('a3', 'i3', '972501234567', '2026-12-16', '16:07'),
    ],
  };
  const { header, rows } = payrollTable(ctx);
  assert.deepEqual(header, ['Worker', 'Structure', 'Hours', 'Shabbat hours', 'Holiday hours', 'Gross', 'Bonuses', 'Penalties', 'Net']);
  // 3 × 427 minutes = 21.35 h; paid at 150% = 32.025 h; × 50 = 1601.25. Rounding each shift's paid hours first would give 1602.
  assert.deepEqual(rows, [['Dana', 'hourly', '21:21', '21:21', '0:00', '1601.25', '0', '0', '1601.25']]);
});

test('payroll: a visit, an assignment rate and a bonus saved as 050… belong to the worker saved as 9725…', () => {
  const adjustment: Adjustment = { id: 'x1', employeePhone: '0501234567', date: '2026-12-14', type: 'bonus', amount: 100, reason: 'night' };
  const ctx: PayrollContext = {
    ...base,
    places: [place('Site A')],
    workers: [worker('972501234567', 'Dana', { payRate: '50' })],
    instancesById: new Map([['i1', inst('i1', 'Site A', '2026-12-14')]]),
    attendance: [att('a1', 'i1', '0501234567', '2026-12-14', '16:00')],
    assignments: [{ instanceId: 'i1', employeePhone: '0501234567', source: 'manual', status: 'assigned', rate: '60' }],
    adjustments: [adjustment],
  };
  const same = payrollTable({
    ...ctx,
    attendance: [att('a1', 'i1', '972501234567', '2026-12-14', '16:00')],
    assignments: [{ instanceId: 'i1', employeePhone: '972501234567', source: 'manual', status: 'assigned', rate: '60' }],
    adjustments: [{ ...adjustment, employeePhone: '972501234567' }],
  });
  const other = payrollTable(ctx);
  assert.deepEqual(other.rows, [['Dana', 'hourly', '7:00', '0:00', '0:00', '420', '100', '0', '520']], '7 h at the assignment rate of 60, plus the bonus');
  assert.deepEqual(other.rows, same.rows, 'the same as when every phone is written the same way');
  // One worker by any phone format.
  assert.equal(payrollTable({ ...ctx, onlyPhone: '050-123-4567' }).rows.length, 1);
  assert.equal(payrollTable({ ...ctx, onlyPhone: '0509999999' }).rows.length, 0);
});

test('payroll: inactive workers are left out, a worker with no visits is listed with zeros', () => {
  const ctx: PayrollContext = {
    ...base,
    places: [place('Site A')],
    workers: [worker('972501', 'Dana'), worker('972502', 'Gone', { active: false })],
    instancesById: new Map(),
    attendance: [],
  };
  assert.deepEqual(payrollTable(ctx).rows, [['Dana', 'hourly', '0:00', '0:00', '0:00', '0', '0', '0', '0']]);
});

test('compare: the stored hours and the difference are added only when asked, in the hours tables and the payroll', () => {
  const visit = { ...att('a1', 'i1', '972501234567', '2026-12-14', '16:07'), hours: '7.25' }; // saved at check-out as 7.25 h
  const ctx: PayrollContext = {
    ...base,
    places: [place('Site A')],
    workers: [worker('972501234567', 'Dana', { payRate: '50' })],
    instancesById: new Map([['i1', inst('i1', 'Site A', '2026-12-14')]]),
    attendance: [visit],
  };
  // As before when not asked.
  assert.deepEqual(hoursByWorkerTable(ctx).header, ['Worker', 'Hours', 'Shabbat hours', 'Holiday hours']);
  assert.equal(payrollTable(ctx).header.length, 9);

  const withCompare = { ...ctx, compare: true };
  const byWorker = hoursByWorkerTable(withCompare);
  assert.deepEqual(byWorker.header, ['Worker', 'Hours', 'Shabbat hours', 'Holiday hours', 'Stored hours', 'Difference']);
  assert.deepEqual(byWorker.rows, [['Dana', '7:07', '0:00', '0:00', '7:15', '-0:08']], 'new − stored, both as shown');
  assert.deepEqual(hoursBySiteTable(withCompare).rows, [['Site A', '7:07', '0:00', '0:00', '7:15', '-0:08']]);

  const pay = payrollTable(withCompare);
  assert.deepEqual(pay.header.slice(9), ['Stored hours', 'Difference', 'Gross by stored hours', 'Gross difference']);
  // New: 427 min = 7.1167 h × 50 = 355.83. Before: 7.25 h × 50 = 362.5.
  assert.deepEqual(pay.rows, [['Dana', 'hourly', '7:07', '0:00', '0:00', '355.83', '0', '0', '355.83', '7:15', '-0:08', '362.5', '-6.67']]);
});

test('compare: with nothing changed the difference is zero (hours saved at check-out equal the effective hours)', () => {
  const visit = { ...att('a1', 'i1', '972501234567', '2026-12-14', '16:00'), hours: '7' };
  const ctx: PayrollContext = {
    ...base,
    compare: true,
    places: [place('Site A')],
    workers: [worker('972501234567', 'Dana', { payRate: '50' })],
    instancesById: new Map([['i1', inst('i1', 'Site A', '2026-12-14')]]),
    attendance: [visit],
  };
  assert.deepEqual(payrollTable(ctx).rows, [['Dana', 'hourly', '7:00', '0:00', '0:00', '350', '0', '0', '350', '7:00', '0:00', '350', '0']]);
});

test('summary table: the client pays the premium only at the coefficient set for the client (100% unless set)', () => {
  const rest = (billingMultiplier: number) => ({ ...DEFAULT_REST, shabbat: true, holidays: true, weeklyStart: 'Sun 00:00', weeklyEnd: 'Sat 23:59', billingMultiplier, days: [] });
  const ctxFor = (p: Place) => ({
    ...base,
    places: [p],
    workers: [worker('972501234567', 'Dana')],
    instancesById: new Map([['i1', inst('i1', 'Site A', '2026-12-14')]]),
    attendance: [att('a1', 'i1', '972501234567', '2026-12-14', '16:07')], // 7h07m, all of it premium (150% for the worker)
  });
  const header = ['Date', 'Place', 'Hours', 'Shabbat hours', 'Holiday hours', 'Billable hours', 'Rate', 'Total amount'];

  const plain = summarySheet(ctxFor(place('Site A', { baseRate: '40', rest: rest(1) })));
  assert.deepEqual(plain.header, header);
  // The client does not pay the premium: 7.1167 h × 40 = 284.67, although the worker is paid 150%.
  assert.deepEqual(plain.rows[0], ['2026-12', 'Site A', '7:07', '7:07', '0:00', '7:07', '40', '284.67']);
  assert.deepEqual(plain.rows.slice(1), [['Site A', '', '', '', '', '', '', '284.67'], ['Total', '', '', '', '', '', '', '284.67']]);

  const billed = summarySheet(ctxFor(place('Site A', { baseRate: '40', rest: rest(1.75) })));
  // Premium hours billed at 175%: 7.1167 × 1.75 = 12.4542 h × 40 = 498.17.
  assert.deepEqual(billed.rows[0], ['2026-12', 'Site A', '7:07', '7:07', '0:00', '12:27', '40', '498.17']);
  assert.equal(billed.rows.at(-1)?.[7], '498.17');
});

test('summary table: a place with Shabbat off bills its effective hours; months in order; roll-up and grand total add up', () => {
  const ctx = {
    ...base,
    range: { from: '2026-11-01', to: '2026-12-31' },
    places: [place('Site A', { baseRate: '40' }), place('Site B', { baseRate: '' })],
    workers: [worker('972501234567', 'Dana')],
    instancesById: new Map([['i1', inst('i1', 'Site A', '2026-12-01')], ['i2', inst('i2', 'Site A', '2026-11-30')], ['i3', inst('i3', 'Site B', '2026-12-02')]]),
    attendance: [att('a1', 'i1', '972501234567', '2026-12-01', '16:00'), att('a2', 'i2', '972501234567', '2026-11-30', '16:00'), att('a3', 'i3', '972501234567', '2026-12-02', '16:00')],
  };
  const { rows } = summarySheet(ctx);
  assert.deepEqual(rows, [
    ['2026-11', 'Site A', '7:00', '0:00', '0:00', '7:00', '40', '280'],
    ['2026-12', 'Site A', '7:00', '0:00', '0:00', '7:00', '40', '280'],
    ['2026-12', 'Site B', '7:00', '0:00', '0:00', '7:00', '', '0'],
    ['Site A', '', '', '', '', '', '', '560'],
    ['Site B', '', '', '', '', '', '', '0'],
    ['Total', '', '', '', '', '', '', '560'],
  ]);
});

test('hours tables: one row per worker (phones in two formats are one worker) and per site, rounded once from exact minutes', () => {
  const ctx = {
    ...base,
    places: [allWeek('Site A'), place('Site B')],
    workers: [worker('972501234567', 'Dana')],
    instancesById: new Map([['i1', inst('i1', 'Site A', '2026-12-14')], ['i2', inst('i2', 'Site B', '2026-12-15')]]),
    attendance: [att('a1', 'i1', '0501234567', '2026-12-14', '16:07'), att('a2', 'i2', '972501234567', '2026-12-15', '16:07')],
  };
  assert.deepEqual(hoursByWorkerTable(ctx).rows, [['Dana', '14:14', '7:07', '0:00']]);
  assert.deepEqual(hoursBySiteTable(ctx).rows, [['Site A', '7:07', '7:07', '0:00'], ['Site B', '7:07', '0:00', '0:00']]);
});

test('totals add up the minutes each visit shows, as the spreadsheets do, also for hours typed by hand with two decimals', () => {
  // Every visit reads 8:20, saved as 8.33. Adding the decimals would give 24.99 h, that is 24:59.
  const days = ['2026-12-14', '2026-12-15', '2026-12-16'];
  const ctx: PayrollContext = {
    ...base,
    compare: true,
    places: [place('Site A')],
    workers: [worker('972501234567', 'Dana', { payRate: '50' })],
    instancesById: new Map(days.map((d, n) => [`i${n}`, inst(`i${n}`, 'Site A', d)])),
    attendance: days.map((d, n) => ({ ...att(`a${n}`, `i${n}`, '972501234567', d, '16:00'), hours: '8.33', status: 'corrected' })),
  };
  assert.deepEqual(hoursByWorkerTable(ctx).rows, [['Dana', '25:00', '0:00', '0:00', '25:00', '0:00']]);
  assert.deepEqual(hoursBySiteTable(ctx).rows, [['Site A', '25:00', '0:00', '0:00', '25:00', '0:00']]);
  assert.equal(payrollRows(ctx)[0].hours, 25);
  assert.equal(payrollRows(ctx)[0].gross, 1249.5, 'the pay still goes by the saved hours');
});

test('payroll rows: the numbers behind the Payroll page are the ones the Payroll report prints', () => {
  const ctx: PayrollContext = {
    ...base,
    places: [allWeek('Site A')],
    workers: [worker('972501234567', 'Dana', { payRate: '50' }), worker('972502', 'Idle')],
    instancesById: new Map([['i1', inst('i1', 'Site A', '2026-12-14')]]),
    // Saved at check-out as 1 h: the page used to pay this value, whatever the times and the place's coefficient say.
    attendance: [{ ...att('a1', 'i1', '0501234567', '2026-12-14', '16:00'), hours: '1' }],
    adjustments: [{ id: 'x1', employeePhone: '0501234567', date: '2026-12-14', type: 'penalty', amount: 25, reason: 'late' }],
  };
  const [dana, idle] = payrollRows(ctx);
  // 7 h at 150% and 50 per hour.
  assert.deepEqual(
    { phone: dana.phone, name: dana.name, hours: dana.hours, shabbatHours: dana.shabbatHours, holidayHours: dana.holidayHours, gross: dana.gross, bonuses: dana.bonuses, penalties: dana.penalties, net: dana.net },
    { phone: '972501234567', name: 'Dana', hours: 7, shabbatHours: 7, holidayHours: 0, gross: 525, bonuses: 0, penalties: 25, net: 500 },
  );
  assert.deepEqual([idle.name, idle.hours, idle.net], ['Idle', 0, 0], 'a worker with no shifts is listed');
  assert.deepEqual(payrollTable(ctx).rows, [
    ['Dana', 'hourly', '7:00', '7:00', '0:00', '525', '0', '25', '500'],
    ['Idle', 'hourly', '0:00', '0:00', '0:00', '0', '0', '0', '0'],
  ]);
});

test('a Shabbat hour and a holiday hour are in different columns, and with the regular ones they make the total', () => {
  // Friday 18.12: Shabbat from 16:00, a special day at 200% from 14:00 to 18:00. 09:00-20:00 = 5 regular, 4 holiday, 2 Shabbat.
  const rest = { ...DEFAULT_REST, shabbat: true, holidays: true, billingMultiplier: 1.5, days: [{ label: 'X', start: '2026-12-18 14:00', end: '2026-12-18 18:00', multiplier: 2 }] };
  const ctx = {
    ...base, places: [place('Site A', { baseRate: '40', rest })], workers: [worker('972501234567', 'Dana', { payRate: '50' })],
    instancesById: new Map([['i1', inst('i1', 'Site A', '2026-12-18')]]), attendance: [att('a1', 'i1', '972501234567', '2026-12-18', '20:00')],
  };
  assert.deepEqual(hoursByWorkerTable(ctx).rows, [['Dana', '11:00', '2:00', '4:00']]);
  assert.deepEqual(hoursBySiteTable({ ...ctx, basis: 'both' }).header.slice(5), ['Planned Shabbat hours', 'Actual Shabbat hours', 'Planned Holiday hours', 'Actual Holiday hours']);
  assert.deepEqual(summarySheet(ctx).rows[0].slice(2, 6), ['11:00', '2:00', '4:00', '14:00'], '11 hours and half of the 6 for the client');
  const [dana] = payrollRows({ ...ctx, templates: [], assignments: [], adjustments: [] });
  assert.deepEqual([dana.hours, dana.shabbatHours, dana.holidayHours, dana.gross], [11, 2, 4, 800], '5 + 2 at 150% + 4 at 200% = 16 hours of 50');
});
