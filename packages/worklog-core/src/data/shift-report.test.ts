import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reportLines, type LineTimes, type ReportLine, type ReportLinesContext } from './shift-report.ts';
import { buildReportShifts } from './hours-report.ts';
import { hoursBySiteTable, hoursByWorkerTable, payrollRows } from './hours-tables.ts';
import { formatHM } from '../time/hours-text.ts';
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

type Over = Partial<ReportLinesContext>;
function context(instances: ShiftInstance[], attendance: Attendance[], over: Over = {}): ReportLinesContext {
  return {
    attendance, instancesById: new Map(instances.map((i) => [i.id, i])), places: [place('Site A'), place('Site B')], workers: [worker(DANA, 'Dana'), worker(MOSHE, 'Moshe')],
    range: { from: '2026-12-01', to: '2026-12-31' }, tz: TZ, basis: 'actual', rounding: 'off', assignments: instances.map((i) => ({ instanceId: i.id, employeePhone: DANA })), manual: [], sites: [], phones: [],
    now: Date.parse(at('2026-12-20', '12:00')), ...over,
  };
}
const report = (instances: ShiftInstance[], attendance: Attendance[], over: Over = {}): ReportLine[] => reportLines(context(instances, attendance, over));
/** "15:00–23:00 8:00"; times that do not count end with "–", a side the report does not have is null. */
const show = (t: LineTimes | null) => t && `${t.start}–${t.end} ${t.hours === null ? '–' : formatHM(t.hours)}`;
const sides = (l: ReportLine) => [show(l.planned), show(l.actual)];
const was = (l: ReportLine) => [l.startWas, l.endWas];
const ROUND: Over = { rounding: 'half-hour' };

test("Roman's example: 15:00–23:00, in 15:03, out 23:27, by check-ins, by plan and side by side", () => {
  const run = (over: Over) => report([inst('i1')], [att('i1', '15:03', '23:27')], over)[0];
  assert.deepEqual(run({}), {
    date: DAY, site: 'Site A', workerPhone: DANA, workerName: 'Dana', kind: 'visit', planned: null, actual: { start: '15:03', end: '23:27', hours: 8.4 }, startWas: '', endWas: '',
  });
  assert.deepEqual(sides(run(ROUND)), [null, '15:00–23:30 8:30']);
  assert.deepEqual(was(run(ROUND)), ['15:03', '23:27']);
  assert.deepEqual(sides(run({ basis: 'planned', ...ROUND })), ['15:00–23:00 8:00', null]);
  assert.deepEqual(was(run({ basis: 'planned', ...ROUND })), ['', ''], 'nothing to round by plan');
  assert.deepEqual(sides(run({ basis: 'both' })), ['15:00–23:00 8:00', '15:03–23:27 8:24']);
  assert.deepEqual(sides(run({ basis: 'both', ...ROUND })), ['15:00–23:00 8:00', '15:00–23:30 8:30']);
});

test('coming early counts from the planned start; with rounding the recorded time is kept next to it', () => {
  const run = (over: Over) => report([inst('i1')], [att('i1', '14:35', '23:00')], over)[0];
  assert.deepEqual([sides(run({}))[1], ...was(run({}))], ['15:00–23:00 8:00', '', '']);
  assert.deepEqual([sides(run(ROUND))[1], ...was(run(ROUND))], ['15:00–23:00 8:00', '14:35', ''], 'the end was not changed');
});

test('night shifts: overtime is counted for the place or the shift that is switched on, by the times of each side', () => {
  const next = '2026-12-15';
  const night = (extra: Partial<ShiftInstance> = {}) => inst('n1', { start: '23:00', end: '07:00', ...extra });
  const came = [att('n1', '23:00', '', { checkOutAt: at(next, '05:00'), status: 'closed' })];
  const on = { places: [place('Site A', { countNight: true })] };
  const overtime = (shift: ShiftInstance, over: Over) => { const [l] = report([shift], came, { basis: 'both', ...over }); return [l.planned?.overtime, l.actual?.overtime]; };
  assert.deepEqual(overtime(night(), {}), [undefined, undefined], 'off by default');
  assert.deepEqual(overtime(night(), on), [1, 0], '8 hours by plan, 6 by check-ins');
  assert.deepEqual(overtime(night({ night: 'off' }), on), [undefined, undefined], 'the shift wins over the place');
  assert.deepEqual(overtime(night({ night: 'on' }), {}), [1, 0], 'the shift wins over the place');
  assert.deepEqual(overtime(night({ start: '15:00', end: '23:00' }), on), [undefined, 0], 'an hour of night by plan, seven by check-ins');
});

test('rounded times decide whether a shift is a night shift', () => {
  const on: Over = { places: [place('Site A', { countNight: true })] };
  const late = [att('i1', '15:00', '23:46')];
  assert.equal(report([inst('i1')], late, on)[0].actual?.overtime, undefined, 'until 23:46: less than two hours of night');
  assert.equal(report([inst('i1')], late, { ...on, ...ROUND })[0].actual?.overtime, 2, 'until 00:00: 9 hours, 7 of them regular');
});

test('counting night shifts changes no hours and no pay', () => {
  const shift = inst('n1', { start: '23:00', end: '07:00' });
  const came = [att('n1', '23:00', '', { checkOutAt: at('2026-12-15', '07:00'), status: 'closed', hours: '8' })];
  const pay = (countNight: boolean) => {
    const c = context([shift], came, { places: [place('Site A', { countNight, baseRate: '40' })] });
    const { overtime: _, ...visit } = buildReportShifts(c)[0];
    return { visit, pay: payrollRows({ ...c, templates: [], assignments: [], adjustments: [] }).map((r) => [r.hours, r.gross, r.net]), site: hoursBySiteTable(c) };
  };
  assert.deepEqual(pay(true), pay(false));
  assert.deepEqual(pay(true).pay[0], [8, 320, 320]);
});

test('a planned shift nobody checked in to is "no-record": its planned times, the guard it was given to, no hours', () => {
  const instances = [inst('i1'), inst('i2', { date: '2026-12-15' })];
  const came = [att('i1', '15:00', '23:00')];
  for (const basis of ['planned', 'both'] as const) {
    const lines = report(instances, came, { basis });
    assert.deepEqual(lines.map((l) => [l.date, l.workerName, l.kind]), [[DAY, 'Dana', 'visit'], ['2026-12-15', 'Dana', 'no-record']]);
    assert.deepEqual(sides(lines[1]), ['15:00–23:00 –', null]);
  }
  assert.equal(report(instances, came).length, 1, 'by check-ins only the visit');
});

test('shifts that have not started, cancelled shifts and shifts nobody was put on are not listed', () => {
  const lines = report([inst('on'), inst('later', { start: '17:00' }), inst('off', { status: 'cancelled' }), inst('empty')], [], {
    basis: 'planned', now: Date.parse(at(DAY, '16:00')), assignments: ['on', 'later', 'off'].map((instanceId) => ({ instanceId, employeePhone: DANA })),
  });
  assert.deepEqual(lines.map((l) => [l.kind, l.planned!.start]), [['no-record', '15:00']]);
});

test('a visit without a check-out counts by plan; side by side it has a start only; by check-ins it is not listed yet', () => {
  const visit = [att('i1', '15:20', '')];
  assert.equal(report([inst('i1')], visit).length, 0);
  assert.deepEqual(sides(report([inst('i1')], visit, { basis: 'planned' })[0]), ['15:00–23:00 8:00', null]);
  const both = report([inst('i1')], visit, { basis: 'both' })[0];
  assert.deepEqual([...sides(both), both.open], ['15:00–23:00 8:00', '15:20– –', 'no-checkout']);
  const rounded = report([inst('i1')], visit, { basis: 'both', ...ROUND })[0];
  assert.deepEqual([sides(rounded)[1], ...was(rounded)], ['15:30– –', '15:20', '']);
  assert.equal(report([inst('i1')], visit, { basis: 'both', now: Date.parse(at(DAY, '16:00')) })[0].open, 'on-shift');
  assert.equal(sides(report([inst('i1')], [att('i1', '14:40', '')], { basis: 'both' })[0])[1], '15:00– –', 'early is never shown as worked');
});

test('a shift saved without a readable end does not break the report', () => {
  const both = report([inst('i1', { end: '' })], [att('i1', '15:20', '')], { basis: 'both', ...ROUND })[0];
  assert.deepEqual(sides(both), [null, '15:30– –']);
});

test('a check-in without a planned shift is in Actual and Both, not in Planned, and is not rounded', () => {
  const stray = [att('gone', '15:07', '23:07')];
  assert.equal(report([], stray, { basis: 'planned' }).length, 0);
  const both = report([], stray, { basis: 'both', ...ROUND })[0];
  assert.deepEqual([both.site, ...sides(both), ...was(both)], ['—', null, '15:07–23:07 8:00', '', '']);
  // Somebody came to a shift that was cancelled later: the visit counts, the plan does not.
  assert.deepEqual(sides(report([inst('i1', { status: 'cancelled' })], [att('i1', '15:00', '23:00')], { basis: 'both' })[0]), [null, '15:00–23:00 8:00']);
});

test('night shifts: hours an admin set on a correction are judged by the recorded times, or by the plan without them', () => {
  const on = { places: [place('Site A', { countNight: true })] };
  const night = inst('i1', { start: '23:00', end: '07:00' });
  const times = { checkInAt: at('2026-12-14', '23:00'), checkOutAt: at('2026-12-15', '07:00') };
  const actual = (shift: ShiftInstance, a: Partial<Attendance>, over: Over = on) => {
    const t = report([shift], [att('i1', '23:00', '23:00', { ...times, status: 'corrected', ...a })], over)[0].actual;
    return [t?.hours, t?.overtime];
  };
  assert.deepEqual(actual(night, { hours: '9' }), [9, 2]);
  assert.deepEqual(actual(night, { hours: '5' }), [5, 0]);
  assert.deepEqual(actual(night, { hours: '9', checkInAt: '', checkOutAt: '' }), [9, 2], 'no recorded times: the plan');
  assert.deepEqual(actual(inst('i1', { start: '08:00', end: '16:00' }), { hours: '9', checkInAt: '', checkOutAt: '' }), [9, undefined], 'a day shift');
  assert.deepEqual(actual(night, { hours: '9' }, {}), [9, undefined], 'off by default');
});

test('hours typed by hand: a shift with typed hours keeps the name; a corrected number of hours stays as set', () => {
  const manual = [{ id: 'm1', phone: DANA, date: DAY, place: 'Site A', start: '15:00', end: '23:00', hours: '8' }];
  const typed = report([inst('i1')], [], { basis: 'planned', manual });
  assert.deepEqual(typed.map((l) => [l.workerName, l.kind, ...sides(l)]), [['Dana', 'typed', '15:00–23:00 –', null]]);
  assert.equal(report([], [], { basis: 'both', manual }).length, 0, 'typed hours without a planned shift are left to their own task');
  const corrected = report([inst('i1')], [att('i1', '15:03', '23:27', { status: 'corrected', hours: '6' })], ROUND)[0];
  assert.deepEqual([sides(corrected)[1], ...was(corrected)], ['– 6:00', '', '']);
});

test('a second record of the same worker for the same shift does not count the plan twice, however the phone is written', () => {
  const lines = report([inst('i1')], [att('i1', '15:00', '18:00'), att('i1', '19:00', '23:00', { employeePhone: '0501234567' })], { basis: 'both' });
  assert.deepEqual(lines.map((l) => [l.workerName, ...sides(l)]), [['Dana', '15:00–23:00 8:00', '15:00–18:00 3:00'], ['Dana', null, '19:00–23:00 4:00']]);
});

test('a shift somebody else came to is covered: no "no-record" row, whichever worker is chosen', () => {
  const assignments = [{ instanceId: 'i1', employeePhone: DANA }, { instanceId: 'i2', employeePhone: DANA }, { instanceId: 'i2', employeePhone: MOSHE }];
  const instances = [inst('i1'), inst('i2', { date: '2026-12-15', headcount: 2 })];
  const rows = (over: Over) => report(instances, [att('i1', '15:00', '23:00', { employeePhone: MOSHE })], { basis: 'planned', assignments, ...over }).map((l) => `${l.date.slice(8)} ${l.workerName} ${l.kind}`);
  assert.deepEqual(rows({}), ['14 Moshe visit', '15 Dana no-record', '15 Moshe no-record'], 'two guards missing on the 15th, nobody on the 14th');
  assert.deepEqual(rows({ phones: [DANA] }), ['15 Dana no-record']);
});

test('chosen places and workers narrow the visits and the shifts without a check-in', () => {
  const instances = [inst('i1'), inst('i2', { location: 'Site B' }), inst('i3', { location: 'Site B', date: '2026-12-15' })];
  const assignments = [{ instanceId: 'i1', employeePhone: DANA }, { instanceId: 'i2', employeePhone: MOSHE }, { instanceId: 'i3', employeePhone: DANA }];
  const rows = (over: Over) => report(instances, [att('i3', '15:00', '23:00', { date: '2026-12-15', checkInAt: at('2026-12-15', '15:00'), checkOutAt: at('2026-12-15', '23:00') })], { basis: 'both', assignments, ...over }).map((l) => `${l.site} ${l.workerName}`);
  assert.deepEqual(rows({}), ['Site A Dana', 'Site B Moshe', 'Site B Dana']);
  assert.deepEqual(rows({ sites: ['Site B'] }), ['Site B Moshe', 'Site B Dana']);
  assert.deepEqual(rows({ phones: ['0501234567'] }), ['Site A Dana', 'Site B Dana']);
});

test('a shift through midnight, and on the night the clocks change, has its real length', () => {
  const night = (date: string) => sides(report([inst('n', { date, start: '22:00', end: '06:00' })], [att('n', '22:00', '22:00', { date, checkInAt: at(date, '22:00'), checkOutAt: at(nextDay(date), '06:00') })], {
    basis: 'both', range: { from: '2027-01-01', to: '2027-12-31' }, now: Date.parse('2028-01-01T00:00:00Z'),
  })[0]);
  assert.deepEqual(night('2027-01-12'), ['22:00–06:00 8:00', '22:00–06:00 8:00']);
  assert.deepEqual(night('2027-03-25'), ['22:00–06:00 7:00', '22:00–06:00 7:00'], 'the clocks go forward');
  assert.deepEqual(night('2027-10-30'), ['22:00–06:00 9:00', '22:00–06:00 9:00'], 'the clocks go back');
});
const nextDay = (date: string) => new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

test('a very short visit never gives negative hours', () => {
  for (const [a, b] of [['15:20', '15:21'], ['14:00', '14:30'], ['15:29', '15:46'], ['23:50', '23:55']]) {
    const [line] = report([inst('i1', { end: '23:10' })], [att('i1', a, b)], ROUND);
    assert.ok(line.actual!.hours! >= 0, `${a}–${b}`);
  }
});

test('the rows add up to the hours by worker and by site, by every basis', () => {
  const instances = [inst('i1'), inst('i2', { location: 'Site B' }), inst('i3', { date: '2026-12-15' }), inst('i4', { date: '2026-12-16' })];
  const attendance = [att('i1', '15:03', '23:27'), att('i2', '14:40', '22:44', { employeePhone: MOSHE }), att('i3', '15:20', '', { date: '2026-12-15', checkInAt: at('2026-12-15', '15:20') })];
  const mins = (hours: number | null | undefined) => Math.round((hours ?? 0) * 60);
  for (const rounding of ['off', 'half-hour'] as const) {
    const ctx = context(instances, attendance, { basis: 'both', rounding });
    const lines = reportLines(ctx);
    const total = (side: 'planned' | 'actual') => formatHM(lines.reduce((t, l) => t + mins(l[side]?.hours), 0) / 60);
    for (const table of [hoursByWorkerTable(ctx), hoursBySiteTable(ctx)]) {
      const column = (c: number) => formatHM(table.rows.reduce((t, r) => t + Number(r[c].split(':')[0]) * 60 + Number(r[c].split(':')[1]), 0) / 60);
      assert.deepEqual([column(1), column(2)], [total('planned'), total('actual')], `${table.header[0]}, rounding ${rounding}`);
    }
  }
  const both = hoursByWorkerTable(context(instances, attendance, { basis: 'both' }));
  assert.deepEqual(both.header.slice(0, 5), ['Worker', 'Planned hours', 'Actual hours', 'Difference', 'Shifts not compared']);
  assert.deepEqual(both.rows.map((r) => r.slice(0, 5)), [['Dana', '16:00', '8:24', '+0:24', '1'], ['Moshe', '8:00', '7:44', '-0:16', '0']]);
  assert.deepEqual(hoursByWorkerTable(context(instances, attendance, { basis: 'planned' })).rows, [['Dana', '16:00', '0:00', '0:00'], ['Moshe', '8:00', '0:00', '0:00']]);
});

test('Shabbat hours follow the times of the chosen basis, rounded ones included', () => {
  const friday = '2026-12-18'; // the place counts Shabbat from Friday 16:00
  const shabbat = [{ ...place('Site A'), rest: { ...DEFAULT_REST, shabbat: true, holidays: true, days: [] } }];
  const visit = [att('f', '08:00', '16:40', { date: friday, checkInAt: at(friday, '08:00'), checkOutAt: at(friday, '16:40') })];
  const run = (over: Over) => hoursByWorkerTable(context([inst('f', { date: friday, start: '08:00', end: '16:00' })], visit, { places: shabbat, basis: 'both', ...over })).rows[0].slice(5);
  assert.deepEqual(run({}), ['0:00', '0:40', '0:00', '0:00']);
  assert.deepEqual(run(ROUND), ['0:00', '0:30', '0:00', '0:00']);
});

test('a row carries its Shabbat and holiday hours, each side by its own times, and nothing when there are none', () => {
  const friday = '2026-12-18'; // Shabbat from 16:00, a special day from 20:00
  const rest = { ...DEFAULT_REST, shabbat: true, holidays: true, days: [{ label: 'X', start: '2026-12-18 20:00', end: '2026-12-19 08:00', multiplier: 2 }] };
  const [line] = report([inst('f', { date: friday })], [att('f', '15:03', '23:27', { date: friday, checkInAt: at(friday, '15:03'), checkOutAt: at(friday, '23:27') })], { places: [{ ...place('Site A'), rest }], basis: 'both', ...ROUND });
  assert.deepEqual([line.planned?.shabbat, line.planned?.holiday], [4, 3]);
  assert.deepEqual([line.actual?.shabbat, line.actual?.holiday], [4, 3.5]);
  const [plain] = report([inst('i1')], [att('i1', '15:00', '23:00')], { places: [{ ...place('Site A'), rest }], basis: 'both' });
  assert.deepEqual([Object.keys(plain.planned!), Object.keys(plain.actual!)], [['start', 'end', 'hours'], ['start', 'end', 'hours']], 'a Monday');
});

test('the choice in a report replaces the rounding of the place; payroll and the pivot keep it', () => {
  const places = [place('Site A', { roundShiftTimes: true, roundMaxMins: '30' })];
  const ctx = context([inst('i1')], [att('i1', '15:10', '23:25')], { places });
  assert.equal(sides(reportLines(ctx)[0])[1], '15:10–23:25 8:15', 'rounding off: the recorded times');
  assert.equal(hoursByWorkerTable(ctx).rows[0][1], '8:15');
  assert.equal(hoursByWorkerTable({ ...ctx, ...ROUND }).rows[0][1], '8:30');
  const pay = payrollRows({ ...ctx, rounding: undefined, basis: undefined, templates: [], assignments: [], adjustments: [] });
  assert.equal(pay.find((p) => p.phone === DANA)?.hours, 8);
  assert.equal(buildReportShifts({ ...ctx, rounding: undefined } as Parameters<typeof buildReportShifts>[0])[0].hours, 8);
});
