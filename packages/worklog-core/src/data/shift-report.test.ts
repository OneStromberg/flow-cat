import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shiftReportTable, type ShiftReport, type ShiftReportContext } from './shift-report.ts';
import { hoursBySiteTable, hoursByWorkerTable, payrollRows } from './hours-tables.ts';
import { DEFAULT_REST } from './place-rest.ts';
import { EMPTY_BRIEFING } from './site-briefing.ts';
import { localWallClockToUTC } from '../time/dates.ts';
import type { Attendance } from './attendance.ts';
import type { ShiftInstance } from './shift-instances.ts';
import type { Place } from './places.ts';
import type { Worker } from './workers.ts';

const TZ = 'Asia/Jerusalem';
const at = (date: string, hhmm: string) => localWallClockToUTC(date, hhmm, TZ);
const place = (name: string, extra: Partial<Place> = {}): Place => ({
  name, active: true, lat: '', lng: '', placeId: '', address: '', client: '', geofenceRadiusM: '100', contact: '', contactName: '',
  contactPhone: '', arriveEarlyMins: '', roundShiftTimes: false, roundMaxMins: '', rest: { ...DEFAULT_REST, days: [] }, briefing: EMPTY_BRIEFING,
  baseRate: '', requiredAttributes: [], notes: '', graceMins: '', ...extra,
});
const worker = (phone: string, name: string, extra: Partial<Worker> = {}): Worker => ({ phone, name, greeting: '', places: [], active: true, teudatZeut: '', ...extra });
const DANA = '972501234567', MOSHE = '972507654321';
const DAY = '2026-12-14'; // a Monday
const inst = (id: string, extra: Partial<ShiftInstance> = {}): ShiftInstance => ({ id, templateId: '', location: 'Site A', date: DAY, start: '15:00', end: '23:00', headcount: 1, status: 'scheduled', ...extra });
const att = (instanceId: string, checkIn: string, checkOut: string, extra: Partial<Attendance> = {}): Attendance => ({
  id: `att_${instanceId}_${checkIn}`, instanceId, employeePhone: DANA, date: DAY, checkInAt: at(DAY, checkIn), checkInLat: '', checkInLng: '', checkInPhoto: '', checkInInGeofence: true,
  checkOutAt: checkOut ? at(DAY, checkOut) : '', checkOutLat: '', checkOutLng: '', checkOutPhoto: '', checkOutInGeofence: true, hours: '0', status: checkOut ? 'closed' : 'open', ...extra,
});

function report(instances: ShiftInstance[], attendance: Attendance[], over: Partial<ShiftReportContext> = {}): ShiftReport {
  return shiftReportTable(context(instances, attendance, over));
}
function context(instances: ShiftInstance[], attendance: Attendance[], over: Partial<ShiftReportContext> = {}): ShiftReportContext {
  return {
    attendance, instancesById: new Map(instances.map((i) => [i.id, i])), places: [place('Site A'), place('Site B')], workers: [worker(DANA, 'Dana'), worker(MOSHE, 'Moshe')],
    range: { from: '2026-12-01', to: '2026-12-31' }, tz: TZ, rounding: 'off', assignments: instances.map((i) => ({ instanceId: i.id, employeePhone: DANA })), manual: [], sites: [], phones: [],
    now: Date.parse(at('2026-12-20', '12:00')), ...over,
  };
}
/** The cells of a row by column title. */
const cells = (r: ShiftReport, row: number): Record<string, string> => Object.fromEntries(r.header.map((h, i) => [h, r.rows[row][i]]));
const pick = (r: ShiftReport, row: number, titles: string[]) => titles.map((t) => cells(r, row)[t]);

const PLAN = ['Planned start', 'Planned end', 'Planned hours'];
const ACTUAL = ['Actual start', 'Actual end', 'Actual hours', 'Difference'];

test("Roman's example: 15:00–23:00, in 15:03, out 23:27, by check-ins, by plan and side by side", () => {
  const visit = [[inst('i1')], [att('i1', '15:03', '23:27')]] as const;
  const run = (over: Partial<ShiftReportContext>) => report([...visit[0]], [...visit[1]], over);

  const actual = run({});
  assert.deepEqual(actual.header, ['Date', 'Worker', 'Location', 'Start', 'End', 'Hours', 'Shabbat/holiday hours', 'Notes']);
  assert.deepEqual(actual.rows, [[DAY, 'Dana', 'Site A', '15:03', '23:27', '8:24', '0:00', ''], ['Total', '', '', '', '', '8:24', '0:00', '']]);
  assert.deepEqual(actual.rounded, []);

  const rounded = run({ rounding: 'half-hour' });
  assert.deepEqual(rounded.rows[0], [DAY, 'Dana', 'Site A', '15:00', '23:30', '8:30', '0:00', 'start 15:03, end 23:27', '']);
  assert.deepEqual(rounded.rounded, [[0, 3], [0, 4]]);

  const planned = run({ basis: 'planned', rounding: 'half-hour' });
  assert.deepEqual(planned.header, ['Date', 'Worker', 'Location', ...PLAN, 'Shabbat/holiday hours', 'Notes'], 'nothing to round by plan');
  assert.deepEqual(planned.rows[0], [DAY, 'Dana', 'Site A', '15:00', '23:00', '8:00', '0:00', '']);

  assert.deepEqual(pick(run({ basis: 'both' }), 0, [...PLAN, ...ACTUAL]), ['15:00', '23:00', '8:00', '15:03', '23:27', '8:24', '+0:24']);
  const bothRounded = run({ basis: 'both', rounding: 'half-hour' });
  assert.deepEqual(pick(bothRounded, 0, ACTUAL), ['15:00', '23:30', '8:30', '+0:30']);
  assert.deepEqual(bothRounded.rounded, [[0, 6], [0, 7]]);
});

test('early arrival is shown as recorded and never counted; rounding shows the planned start', () => {
  const early = [att('i1', '14:35', '23:00')];
  const off = report([inst('i1')], early);
  assert.deepEqual(pick(off, 0, ['Start', 'End', 'Hours', 'Notes']), ['14:35', '23:00', '8:00', 'Came early, counted from 15:00']);
  const on = report([inst('i1')], early, { rounding: 'half-hour' });
  assert.deepEqual(pick(on, 0, ['Start', 'Hours', 'Rounded from', 'Notes']), ['15:00', '8:00', 'start 14:35', '']);
  assert.deepEqual(on.rounded, [[0, 3]], 'the end was not changed');
});

test('a planned shift nobody checked in to is "No record", without hours and outside the totals', () => {
  const instances = [inst('i1'), inst('i2', { date: '2026-12-15' })];
  const came = [att('i1', '15:00', '23:00')];
  const planned = report(instances, came, { basis: 'planned' });
  assert.deepEqual(planned.rows, [
    [DAY, 'Dana', 'Site A', '15:00', '23:00', '8:00', '0:00', ''],
    ['2026-12-15', 'No record', 'Site A', '15:00', '23:00', '', '', ''],
    ['Total', '', '', '', '', '8:00', '0:00', 'No record: 1, not counted'],
  ]);
  assert.deepEqual(planned.noRecord, [1]);
  const both = report(instances, came, { basis: 'both' });
  assert.deepEqual(pick(both, 1, ['Worker', ...PLAN, ...ACTUAL]), ['No record', '15:00', '23:00', '', '', '', '', '']);
  assert.equal(report(instances, came).rows.length, 2, 'by check-ins only the visit and the total');
});

test('shifts that have not started, cancelled shifts and shifts nobody was put on are not listed', () => {
  const now = Date.parse(at(DAY, '16:00'));
  const r = report([inst('on'), inst('later', { start: '17:00' }), inst('off', { status: 'cancelled' }), inst('empty')], [], {
    basis: 'planned', now, assignments: ['on', 'later', 'off'].map((instanceId) => ({ instanceId, employeePhone: DANA })),
  });
  assert.deepEqual(r.rows.map((row) => [row[1], row[row.length - 1]]), [['No record', 'Shift is still on'], ['', 'No record: 1, not counted']]);
});

test('a visit without a check-out counts by plan only: no actual hours and no difference', () => {
  const instances = [inst('i1'), inst('i2', { date: '2026-12-15' })];
  const visits = [att('i1', '15:20', ''), att('i2', '15:00', '22:00', { date: '2026-12-15', checkInAt: at('2026-12-15', '15:00'), checkOutAt: at('2026-12-15', '22:00') })];
  const both = report(instances, visits, { basis: 'both' });
  assert.deepEqual(pick(both, 0, [...PLAN, ...ACTUAL, 'Notes']), ['15:00', '23:00', '8:00', '15:20', '', '', '', 'No check-out']);
  assert.deepEqual(pick(both, 2, ['Planned hours', 'Actual hours', 'Difference', 'Notes']), ['16:00', '7:00', '-1:00', 'Difference leaves out 1 without both times']);
  const rounded = report(instances, visits, { rounding: 'half-hour' });
  assert.deepEqual(pick(rounded, 0, ['Start', 'End', 'Hours', 'Rounded from', 'Notes']), ['15:30', '', '', 'start 15:20', 'No check-out']);
  assert.equal(cells(report(instances, visits, { now: Date.parse(at(DAY, '16:00')) }), 0).Notes, 'On shift now');
});

test('a check-in without a planned shift is in Actual and Both, not in Planned, and is not rounded', () => {
  const stray = [att('gone', '15:07', '23:07')];
  assert.equal(report([], stray, { basis: 'planned' }).rows.length, 0);
  const both = report([], stray, { basis: 'both', rounding: 'half-hour' });
  assert.deepEqual(pick(both, 0, [...PLAN, ...ACTUAL, 'Notes']), ['', '', '', '15:07', '23:07', '8:00', '', 'No planned shift']);
  assert.deepEqual(both.rounded, []);
  // Somebody came to a shift that was cancelled later: the visit counts, the plan does not.
  const cancelled = report([inst('i1', { status: 'cancelled' })], [att('i1', '15:00', '23:00')], { basis: 'both' });
  assert.deepEqual(pick(cancelled, 0, ['Planned hours', 'Actual hours', 'Notes']), ['', '8:00', 'Cancelled shift']);
});

test('hours typed by hand: a shift with typed hours keeps the name; a corrected number of hours stays as set', () => {
  const manual = [{ id: 'm1', phone: DANA, date: DAY, place: 'Site A', start: '15:00', end: '23:00', hours: '8' }];
  const planned = report([inst('i1')], [], { basis: 'planned', manual });
  assert.deepEqual(planned.rows[0], [DAY, 'Dana', 'Site A', '15:00', '23:00', '', '', 'Hours typed by hand, not counted here']);
  assert.equal(report([], [], { basis: 'both', manual }).rows.length, 0, 'typed hours without a planned shift are left to their own task');
  const corrected = report([inst('i1')], [att('i1', '15:03', '23:27', { status: 'corrected', hours: '6' })], { rounding: 'half-hour' });
  assert.deepEqual(pick(corrected, 0, ['Start', 'End', 'Hours', 'Rounded from', 'Notes']), ['', '', '6:00', '', 'Hours set by hand']);
});

test('a second record of the same worker for the same shift does not count the plan twice, however the phone is written', () => {
  const r = report([inst('i1')], [att('i1', '15:00', '18:00'), att('i1', '19:00', '23:00', { employeePhone: '0501234567' })], { basis: 'both' });
  assert.deepEqual(r.rows.map((row) => row[5]), ['8:00', '', '8:00']);
  assert.equal(cells(r, 1).Notes, 'Second record for this shift');
});

test('a shift somebody else came to is covered: no "No record" row, whichever worker is chosen', () => {
  const assignments = [{ instanceId: 'i1', employeePhone: DANA }, { instanceId: 'i2', employeePhone: DANA }, { instanceId: 'i2', employeePhone: MOSHE }];
  const instances = [inst('i1'), inst('i2', { date: '2026-12-15', headcount: 2 })];
  const names = (over: Partial<ShiftReportContext>) => report(instances, [att('i1', '15:00', '23:00', { employeePhone: MOSHE })], { basis: 'planned', assignments, ...over }).rows.slice(0, -1).map((row) => `${row[0].slice(8)} ${row[1]}`);
  assert.deepEqual(names({}), ['14 Moshe', '15 No record', '15 No record'], 'two guards missing on the 15th, nobody on the 14th');
  assert.deepEqual(names({ phones: [DANA] }), ['15 No record']);
});

test('chosen places and workers narrow the shifts without a check-in too', () => {
  const instances = [inst('i1'), inst('i2', { location: 'Site B' })];
  const assignments = [{ instanceId: 'i1', employeePhone: DANA }, { instanceId: 'i2', employeePhone: MOSHE }];
  const sites = (over: Partial<ShiftReportContext>) => report(instances, [], { basis: 'planned', assignments, ...over }).rows.slice(0, -1).map((row) => row[2]);
  assert.deepEqual(sites({}), ['Site A', 'Site B']);
  assert.deepEqual(sites({ sites: ['Site B'] }), ['Site B']);
  assert.deepEqual(sites({ phones: ['0501234567'] }), ['Site A']);
});

test('a shift through midnight, and on the night the clocks change, has its real length', () => {
  const night = (date: string) => report([inst('n', { date, start: '22:00', end: '06:00' })], [att('n', '22:00', '22:00', { date, checkInAt: at(date, '22:00'), checkOutAt: at(nextDay(date), '06:00') })], {
    basis: 'both', range: { from: '2027-01-01', to: '2027-12-31' }, now: Date.parse('2028-01-01T00:00:00Z'),
  });
  assert.deepEqual(pick(night('2027-01-12'), 0, ['Planned hours', 'Actual hours']), ['8:00', '8:00']);
  assert.deepEqual(pick(night('2027-03-25'), 0, ['Planned hours', 'Actual hours']), ['7:00', '7:00'], 'the clocks go forward');
  assert.deepEqual(pick(night('2027-10-30'), 0, ['Planned hours', 'Actual hours']), ['9:00', '9:00'], 'the clocks go back');
});
const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

test('Shabbat hours follow the times of the chosen basis, rounded ones included', () => {
  const friday = '2026-12-18'; // the place counts Shabbat from Friday 16:00
  const shabbat = [{ ...place('Site A'), rest: { ...DEFAULT_REST, enabled: true, days: [] } }];
  const visit = [att('f', '08:00', '16:40', { date: friday, checkInAt: at(friday, '08:00'), checkOutAt: at(friday, '16:40') })];
  const run = (over: Partial<ShiftReportContext>) => report([inst('f', { date: friday, start: '08:00', end: '16:00' })], visit, { places: shabbat, basis: 'both', ...over });
  assert.deepEqual(pick(run({}), 0, ['Planned Shabbat/holiday hours', 'Actual Shabbat/holiday hours']), ['0:00', '0:40']);
  assert.deepEqual(pick(run({ rounding: 'half-hour' }), 0, ['Actual Shabbat/holiday hours']), ['0:30']);
});

test('a shift saved without a readable end does not break the report', () => {
  const r = report([inst('i1', { end: '' })], [att('i1', '15:20', '')], { basis: 'both', rounding: 'half-hour' });
  assert.deepEqual(pick(r, 0, ['Planned hours', 'Actual start', 'Actual end']), ['', '15:30', '']);
});

test('a very short visit never gives negative hours', () => {
  for (const [a, b] of [['15:20', '15:21'], ['14:00', '14:30'], ['15:29', '15:46'], ['23:50', '23:55']]) {
    const r = report([inst('i1', { end: '23:10' })], [att('i1', a, b)], { rounding: 'half-hour' });
    assert.match(cells(r, 0).Hours, /^\d+:\d\d$/, `${a}–${b}`);
  }
});

test('hours by worker and by site add up to the same totals as the shift report, by every basis', () => {
  const instances = [inst('i1'), inst('i2', { location: 'Site B' }), inst('i3', { date: '2026-12-15' }), inst('i4', { date: '2026-12-16' })];
  const attendance = [att('i1', '15:03', '23:27'), att('i2', '14:40', '22:44', { employeePhone: MOSHE }), att('i3', '15:20', '', { date: '2026-12-15', checkInAt: at('2026-12-15', '15:20') })];
  for (const rounding of ['off', 'half-hour'] as const) {
    const ctx = context(instances, attendance, { basis: 'both', rounding });
    const total = pick(shiftReportTable(ctx), 4, ['Planned hours', 'Actual hours', 'Difference']);
    const mins = (hm: string) => { const [, sign, h, m] = /^([-+]?)(\d+):(\d\d)$/.exec(hm)!; return (sign === '-' ? -1 : 1) * (Number(h) * 60 + Number(m)); };
    for (const table of [hoursByWorkerTable(ctx), hoursBySiteTable(ctx)]) {
      assert.deepEqual([1, 2, 3].map((c) => table.rows.reduce((t, r) => t + mins(r[c]), 0)), total.map(mins), `${table.header[0]}, rounding ${rounding}`);
    }
  }
  const both = hoursByWorkerTable(context(instances, attendance, { basis: 'both' }));
  assert.deepEqual(both.header.slice(0, 5), ['Worker', 'Planned hours', 'Actual hours', 'Difference', 'Shifts not compared']);
  assert.deepEqual(both.rows.map((r) => r.slice(0, 5)), [['Dana', '16:00', '8:24', '+0:24', '1'], ['Moshe', '8:00', '7:44', '-0:16', '0']]);
  assert.deepEqual(hoursByWorkerTable(context(instances, attendance, { basis: 'planned' })).rows, [['Dana', '16:00', '0:00'], ['Moshe', '8:00', '0:00']]);
});

test('the choice in a report replaces the rounding of the place; payroll keeps it', () => {
  const places = [place('Site A', { roundShiftTimes: true, roundMaxMins: '30' })];
  const ctx = context([inst('i1')], [att('i1', '15:10', '23:25')], { places });
  assert.equal(hoursByWorkerTable(ctx).rows[0][1], '8:15', 'rounding off: the recorded times');
  assert.equal(hoursByWorkerTable({ ...ctx, rounding: 'half-hour' }).rows[0][1], '8:30');
  const pay = payrollRows({ ...ctx, rounding: undefined, basis: undefined, templates: [], assignments: [], adjustments: [] });
  assert.equal(pay.find((p) => p.phone === DANA)?.hours, 8);
});
