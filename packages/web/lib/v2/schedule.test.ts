import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { addHoliday, type ShiftTemplate } from '@scourage/worklog-core';
import { eligibleForNew } from './cover';
import { loadSchedule, siteOptions, weekStart } from './schedule';
import { isTime, spanMins, typeTime } from './time';

test('weeks start on Sunday, whatever is in the address', () => {
  assert.equal(weekStart('2026-12-23', '2026-01-01'), '2026-12-20');
  assert.equal(weekStart('2026-12-20', '2026-01-01'), '2026-12-20');
  for (const bad of [undefined, '', 'x', '2026-99-99']) assert.equal(weekStart(bad, '2026-12-23'), '2026-12-20');
});

test('typing a time on a number pad', () => {
  assert.deepEqual(['0805', '805', '08:05', '8', '1', '23', '2330', '23301', 'ab'].map(typeTime), ['08:05', '08:05', '08:05', '08', '1', '23', '23:30', '23:30', '']);
  assert.deepEqual(['08:05', '24:00', '8:05', '08:60'].map(isTime), [true, false, false, false]);
  assert.equal(spanMins('23:00', '07:00'), 480);
});

test('sites: the busiest first, with their usual times in order of the day', () => {
  const tpl = (location: string, times: string[], active = true) => ({ location, active, dayTimes: times.map((x, i) => ({ day: 'Mon', start: x.slice(0, 5), end: x.slice(6), i })) }) as unknown as ShiftTemplate;
  const r = siteOptions(['Mall', 'Tower', 'New'], [tpl('Mall', ['16:00-23:00', '08:00-16:00', '08:00-16:00']), tpl('Tower', ['07:00-15:00'], false)], [{ location: 'Tower' }, { location: 'Mall' }, { location: 'Mall' }]);
  assert.deepEqual(r, [{ name: 'Mall', times: [{ start: '08:00', end: '16:00' }, { start: '16:00', end: '23:00' }] }, { name: 'Tower', times: [] }, { name: 'New', times: [] }]);
});

const NOW = Date.parse('2026-12-23T10:00:00Z');
const world = () => createMemoryGateway({
  Workers: [['phone', 'name', 'places', 'active', 'role'], ['972500000001', 'Ann', 'Mall', 'yes', 'worker'], ['972500000002', 'Bob', '', 'yes', 'worker'], ['972500000003', 'Boss', 'Mall', 'yes', 'admin']],
  Places: [['place_name', 'active'], ['Mall', 'yes'], ['Old', 'no']],
  ShiftInstances: [['id', 'template_id', 'location', 'date', 'start', 'end', 'headcount', 'status'],
    ['a', '', 'Mall', '2026-12-23', '08:00', '16:00', '2', 'scheduled'], ['b', '', 'Mall', '2026-12-24', '08:00', '16:00', '1', 'cancelled'], ['c', '', 'Mall', '2026-12-28', '08:00', '16:00', '1', 'scheduled']],
  ShiftAssignments: [['instance_id', 'employee_phone', 'status'], ['a', '972500000001', 'assigned']],
  Attendance: [['id', 'instance_id', 'employee_phone', 'date', 'check_in_at', 'status'], ['x', 'a', '972500000001', '2026-12-23', '2026-12-23T08:01:00Z', 'open']],
});

test('schedule: one week, open places shown, cancelled shifts left out, holidays from the list', async () => {
  const gw = world();
  await addHoliday(gw, { date: '2026-12-25', name: 'Company day', by: 'a' });
  const d = await loadSchedule(gw, 'UTC', undefined, NOW);
  assert.deepEqual(d.days.map((x) => x.date), ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26']);
  assert.deepEqual(d.days.map((x) => x.shifts.length), [0, 0, 0, 1, 0, 0, 0]);
  assert.deepEqual(d.days[3].shifts[0].slots.map((s) => [s.person?.name ?? null, s.state]), [['Ann', 'on'], [null, 'open']]);
  assert.deepEqual(d.days.slice(4).map((x) => [x.look, x.mark]), [['', ''], ['spc', 'Company day'], ['sat', '']]);
  assert.deepEqual(d.sites.map((s) => s.name), ['Mall']);
  assert.equal((await loadSchedule(gw, 'UTC', '2026-12-28', NOW)).days[1].shifts[0].id, 'c');
});

test('planning a new shift lists only guards free at that time', async () => {
  const at = (start: string, end: string) => eligibleForNew(world(), { location: 'Mall', date: '2026-12-23', start, end }, 'UTC', NOW);
  assert.deepEqual((await at('15:00', '20:00')).map((p) => p.name), ['Bob']);
  assert.deepEqual((await at('16:00', '20:00')).map((p) => [p.name, p.knows]), [['Ann', true], ['Bob', false]]);
});
