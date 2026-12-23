import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway, rowsToObjects } from '@scourage/sheets-helper';
import { addHoliday, listAssignments, listAttendance, listInstances, listWorkers, setShiftConfirmation } from '@scourage/worklog-core';
import { approvePay, loadPay, monthRange, payTable, settlePremium } from './pay';
import { addHours, loadRecords, recordTimes } from './records';
import { loadReport } from './report';
import { reportWorkbook } from './report-xlsx';

const ANN = '972500000001', BOB = '972500000002', OLD = '972500000003', DANA = '972500000009';
const NOW = Date.parse('2026-12-22T10:00:00Z'); // a Tuesday
const world = () => createMemoryGateway({
  Workers: [['phone', 'name', 'places', 'active', 'role', 'pay_rate', 'hours_approved_until', 'round_shift_times', 'round_max_mins'],
    [ANN, 'Ann', 'Mall', 'yes', 'worker', '50', '', '', ''], [BOB, 'Bob', '', 'yes', 'worker', '40', '2026-12-31', '', ''], [OLD, 'Old Guard', '', 'no', 'worker', '40', '', '', ''], [DANA, 'Dana', '', 'yes', 'admin', '', '', '', '']],
  Places: [['place_name', 'active', 'base_rate', 'round_shift_times', 'round_max_mins'], ['Mall', 'yes', '', '', ''], ['Tower', 'yes', '', 'yes', '5']],
  ShiftTemplates: [['id', 'location', 'label', 'active']],
  ShiftInstances: [['id', 'template_id', 'location', 'date', 'start', 'end', 'headcount', 'status', 'premium'],
    ['fri', '', 'Mall', '2026-12-18', '08:00', '16:00', '1', 'scheduled', ''],
    ['sat', '', 'Mall', '2026-12-19', '08:00', '16:00', '1', 'scheduled', ''],
    ['sun', '', 'Mall', '2026-12-20', '08:00', '16:00', '1', 'scheduled', ''],
    ['mon', '', 'Tower', '2026-12-21', '08:00', '16:00', '1', 'scheduled', ''],
    ['night', '', 'Tower', '2026-12-21', '23:00', '07:00', '1', 'scheduled', ''],
    ['now', '', 'Mall', '2026-12-22', '08:00', '16:00', '2', 'scheduled', ''],
    ['old', '', 'Mall', '2026-12-10', '08:00', '16:00', '1', 'scheduled', ''],
  ],
  ShiftAssignments: [['instance_id', 'employee_phone', 'source', 'status', 'assigned_at', 'assigned_by', 'rate', 'confirmed', 'confirmed_at'],
    ...[['fri', ANN], ['sat', ANN], ['sun', ANN], ['mon', ANN], ['night', BOB], ['now', ANN], ['now', BOB], ['old', OLD]].map(([i, p]) => [i, p, '', 'assigned', '', '', '', '', ''])],
  Attendance: [['id', 'instance_id', 'employee_phone', 'date', 'check_in_at', 'check_out_at', 'hours', 'status'],
    ['a1', 'fri', ANN, '2026-12-18', '2026-12-18T07:52:00Z', '2026-12-18T16:07:00Z', '8.12', 'closed'],
    ['a2', 'sat', ANN, '2026-12-19', '2026-12-19T08:22:00Z', '2026-12-19T15:55:00Z', '7.55', 'closed'],
    ['a4', 'mon', ANN, '2026-12-21', '2026-12-21T08:04:00Z', '', '', 'open'],
    ['a5', 'night', BOB, '2026-12-21', '2026-12-21T23:00:00Z', '2026-12-22T07:00:00Z', '8', 'closed'],
    ['a6', 'now', ANN, '2026-12-22', '2026-12-22T08:00:00Z', '', '', 'open'],
    ['a7', 'old', OLD, '2026-12-10', '2026-12-10T08:00:00Z', '2026-12-10T16:00:00Z', '8', 'closed'],
  ],
  WorkLogs: [['id', 'phone', 'date', 'place', 'start', 'end', 'hours'], ['w1', '0500000002', '2026-12-20', 'Tower', '10:00', '12:00', '2']],
  Adjustments: [['id', 'employee_phone', 'date', 'type', 'amount', 'reason'], ['j', ANN, '2026-12-19', 'bonus', '100', '']],
});
const week = { from: '2026-12-18', to: '2026-12-22' };

test('typed times: next day, nights, and mistakes', () => {
  const t = (o: object) => recordTimes({ date: '2026-12-20', in: '08:00', out: '16:00', tz: 'UTC', now: NOW, ...o });
  assert.deepEqual(t({ in: '23:00', out: '07:00' }), { ok: true, checkInAt: '2026-12-20T23:00:00.000Z', checkOutAt: '2026-12-21T07:00:00.000Z' });
  assert.deepEqual(t({ planned: '23:00', in: '00:10', out: '07:00' }), { ok: true, checkInAt: '2026-12-21T00:10:00.000Z', checkOutAt: '2026-12-21T07:00:00.000Z' });
  assert.deepEqual(t({ planned: '06:00', in: '05:40' }), { ok: true, checkInAt: '2026-12-20T05:40:00.000Z', checkOutAt: '2026-12-20T16:00:00.000Z' });
  for (const bad of [{ in: '8:00' }, { out: '08:00' }, { in: '16:00', out: '15:00' }, { date: '2026-12-22', in: '09:00', out: '11:00' }]) assert.equal(t(bad).ok, false);
});

test('records: every ended shift has a line, with its state', async () => {
  const d = await loadRecords(world(), week, 'UTC', NOW);
  assert.deepEqual(Object.fromEntries(d.rows.map((r) => [`${r.date} ${r.name} ${r.location}`, r.state])), {
    '2026-12-18 Ann Mall': 'ok', '2026-12-19 Ann Mall': 'ok', '2026-12-20 Ann Mall': 'missing', '2026-12-20 Bob Tower': 'typed',
    '2026-12-21 Ann Tower': 'noOut', '2026-12-21 Bob Tower': 'ok', '2026-12-22 Ann Mall': 'open', // Bob is late today: still time, so not here
  });
  const fri = d.rows.find((r) => r.date === '2026-12-18')!;
  assert.deepEqual([fri.in, fri.out, fri.hours, fri.approved], ['07:52', '16:07', 8.12, false]); // counted from 08:00
  assert.equal(d.rows.find((r) => r.name === 'Bob')!.approved, true);
  assert.equal((await loadRecords(world(), { from: '2020-01-01', to: '2099-01-01' }, 'UTC', NOW)).shortened, true);
});

test('add hours: fills the planned shift, otherwise makes a one-day one, and warns about an overlap', async () => {
  const gw = world();
  const add = (o: object) => addHours(gw, { phone: '050-0000001', location: 'Mall', date: '2026-12-20', in: '08:10', out: '15:50', by: DANA, force: false, tz: 'UTC', now: NOW, ...o });
  assert.ok((await add({})).ok);
  assert.equal((await listAttendance(gw, { instanceId: 'sun' }))[0].editedBy, DANA);
  const again = await add({ in: '10:00', out: '12:00', location: 'Tower' });
  assert.deepEqual(!again.ok && again.overlap, { location: 'Mall', date: '2026-12-20', in: '08:10', out: '15:50' });
  assert.ok((await add({ in: '10:00', out: '12:00', location: 'Tower', force: true })).ok);
  const made = (await listInstances(gw, { from: '2026-12-20', to: '2026-12-20', location: 'Tower' }))[0];
  assert.deepEqual([made.templateId, made.start, made.end], ['', '10:00', '12:00']);
  assert.ok((await listAssignments(gw, { instanceId: made.id })).length === 1);
  for (const bad of [{ phone: '1' }, { location: 'Nope' }, { in: '16:00', out: '16:00' }]) assert.equal((await add(bad)).ok, false);
  assert.equal((await add({ in: '15:50', out: '17:00' })).ok, true); // right after the other one is fine
});

test('report: rounding pulls near times to the plan and keeps the rest', async () => {
  const gw = world();
  await addHoliday(gw, { date: '2026-12-21', name: 'Company day', by: DANA });
  const ask = { phone: ANN, ...week, mode: 'both' as const, round: 10 };
  const d = await loadReport(gw, ask, 'UTC', NOW);
  assert.deepEqual(d.rows.map((r) => [r.date, r.in.text, r.in.look, r.in.was, r.out.text, r.out.look, r.hours, r.note, r.special]), [
    ['2026-12-18', '08:00', 'rounded', '07:52', '16:00', 'rounded', 8, '', true],
    ['2026-12-19', '08:22', 'off', '', '16:00', 'rounded', 7.63, '', true],
    ['2026-12-20', '–', '', '', '–', '', 0, 'No record', false],
    ['2026-12-21', '08:00', 'rounded', '08:04', '–', '', 0, 'No check-out', true],
  ]);
  assert.equal(d.total, 15.63);
  const off = await loadReport(gw, { ...ask, round: 0 }, 'UTC', NOW);
  assert.deepEqual(off.rows.slice(0, 2).map((r) => [r.in.text, r.in.look, r.hours]), [['07:52', '', 8.12], ['08:22', '', 7.55]]);
  assert.equal((await loadReport(gw, { ...ask, mode: 'planned' }, 'UTC', NOW)).total, 16); // only shifts that have a record
  assert.equal((await loadReport(gw, { ...ask, round: 7 }, 'UTC', NOW)).total, off.total); // an unknown limit rounds nothing
  const site = await loadReport(gw, { site: 'Tower', ...week, mode: 'both', round: 0 }, 'UTC', NOW);
  assert.deepEqual([site.rows.map((r) => r.name), site.payRounding], [['Ann', 'Bob'], ['Tower: 5 min']]);
});

test('report: the spreadsheet has the same numbers and colours', async () => {
  const gw = world();
  const ask = { phone: ANN, ...week, mode: 'both' as const, round: 10 };
  const ws = reportWorkbook(await loadReport(gw, ask, 'UTC', NOW), { ...ask, by: 'guard' }).worksheets[0];
  assert.deepEqual((ws.getRow(3).values as unknown[]).slice(1), ['Date', 'Day', 'Site', 'Planned', 'Arrived', 'Left', 'Hours', 'Note']);
  const fri = ws.getRow(4), color = (c: number) => (fri.getCell(c).fill as { fgColor: { argb: string } }).fgColor.argb;
  assert.deepEqual([fri.getCell(2).value, fri.getCell(5).value, fri.getCell(7).value], ['Fri', '08:00', 8]);
  assert.deepEqual([color(1), color(5)], ['FFEFE7FF', 'FFCBD6FF']);
  assert.equal(ws.getRow(8).getCell(7).value, 15.63);
});

test('month: ends yesterday while it runs', () => {
  assert.deepEqual(monthRange('2026-12', '2026-12-22'), { from: '2026-12-01', until: '2026-12-21' });
  assert.deepEqual(monthRange('2026-11', '2026-12-22'), { from: '2026-11-01', until: '2026-11-30' });
  assert.deepEqual(monthRange('2026-12', '2026-12-01'), { from: '2026-12-01', until: '' });
  assert.deepEqual(monthRange('2028-02', '2028-04-01'), { from: '2028-02-01', until: '2028-02-29' });
});

test('pay: what to fix first, archived guards still paid, approvals only for those with nothing left', async () => {
  const gw = world();
  const d = await loadPay(gw, '2026-12', 'UTC', NOW);
  assert.deepEqual(d.fix.map((r) => [r.date, r.state]), [['2026-12-20', 'missing'], ['2026-12-21', 'noOut']]);
  assert.deepEqual(Object.fromEntries(d.people.map((p) => [p.name, [p.hours, p.pay, p.state]])), { Ann: [15.67, 883.33, 'fix'], Bob: [8, 320, 'approved'], 'Old Guard': [8, 320, 'ready'] });
  assert.deepEqual(d.premium, [{ site: 'Mall', hours: 7.67, visits: 2 }]);

  assert.deepEqual(await approvePay(gw, '2026-12', [ANN, BOB, OLD], 'UTC', NOW), { approved: 2, skipped: ['Ann'] });
  const until = new Map((await listWorkers(gw)).map((w) => [w.name, w.hoursApprovedUntil]));
  assert.deepEqual([until.get('Ann'), until.get('Bob'), until.get('Old Guard')], ['', '2026-12-31', '2026-12-21']); // Bob's later date stays

  await setShiftConfirmation(gw, 'sun', ANN, 'no'); // "didn't work"
  assert.deepEqual((await loadPay(gw, '2026-12', 'UTC', NOW)).fix.map((r) => r.date), ['2026-12-21']);
  assert.equal((await loadRecords(gw, week, 'UTC', NOW)).rows.find((r) => r.date === '2026-12-20' && r.name === 'Ann')!.state, 'absent');

  assert.equal(await settlePremium(gw, '2026-12', 'Mall', 'UTC', NOW), 2);
  assert.deepEqual((await loadPay(gw, '2026-12', 'UTC', NOW)).premium, []);
  assert.deepEqual(rowsToObjects(await gw.readTab('ShiftInstances')).filter((o) => o.premium === 'off').map((o) => o.id), ['fri', 'sat']);
  assert.equal((await payTable(gw, '2026-12', 'UTC', NOW)).rows.length, 4);
});
