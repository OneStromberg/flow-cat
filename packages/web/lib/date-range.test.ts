import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDaysISO, daysInclusive, isIsoDate, rangePresets, resolveRange } from './date-range';

test('isIsoDate accepts real calendar dates only', () => {
  assert.equal(isIsoDate('2026-12-21'), true);
  assert.equal(isIsoDate('2026-13-01'), false);
  assert.equal(isIsoDate('21.12.2026'), false);
  assert.equal(isIsoDate(undefined), false);
});

test('addDaysISO crosses months, years and the March DST change without drifting', () => {
  assert.equal(addDaysISO('2026-12-31', 1), '2027-01-01');
  assert.equal(addDaysISO('2027-03-01', -1), '2027-02-28');
  assert.equal(addDaysISO('2027-03-26', 1), '2027-03-27');
});

test('daysInclusive counts both ends', () => {
  assert.equal(daysInclusive('2026-12-21', '2026-12-21'), 1);
  assert.equal(daysInclusive('2026-12-01', '2026-12-31'), 31);
});

test('resolveRange defaults to the last 31 days up to today', () => {
  assert.deepEqual(resolveRange(undefined, undefined, '2026-12-21'), { from: '2026-11-21', to: '2026-12-21', shortened: false });
});

test('resolveRange keeps a valid request, swaps a backwards one, ignores junk', () => {
  assert.deepEqual(resolveRange('2026-11-01', '2026-11-30', '2026-12-21'), { from: '2026-11-01', to: '2026-11-30', shortened: false });
  assert.deepEqual(resolveRange('2026-11-30', '2026-11-01', '2026-12-21'), { from: '2026-11-01', to: '2026-11-30', shortened: false });
  assert.deepEqual(resolveRange('nope', '2026-12-10', '2026-12-21'), { from: '2026-11-10', to: '2026-12-10', shortened: false });
});

test('resolveRange with only "from" runs to today', () => {
  assert.deepEqual(resolveRange('2026-12-01', undefined, '2026-12-21'), { from: '2026-12-01', to: '2026-12-21', shortened: false });
});

test('resolveRange shortens a range over the cap from the start', () => {
  const r = resolveRange('2024-01-01', '2026-12-21', '2026-12-21', { maxDays: 400 });
  assert.equal(r.to, '2026-12-21');
  assert.equal(daysInclusive(r.from, r.to), 400);
  assert.equal(r.shortened, true);
});

test('rangePresets: weeks start on Sunday; last month is the whole previous month', () => {
  // 2026-12-21 is a Monday.
  const p = Object.fromEntries(rangePresets('2026-12-21').map((x) => [x.label, [x.from, x.to]]));
  assert.deepEqual(p['This week'], ['2026-12-20', '2026-12-21']);
  assert.deepEqual(p['Last week'], ['2026-12-13', '2026-12-19']);
  assert.deepEqual(p['This month'], ['2026-12-01', '2026-12-21']);
  assert.deepEqual(p['Last month'], ['2026-11-01', '2026-11-30']);
  assert.deepEqual(rangePresets('2027-01-05').find((x) => x.label === 'Last month'), { label: 'Last month', from: '2026-12-01', to: '2026-12-31' });
});
