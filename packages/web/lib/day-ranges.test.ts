import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayRanges } from './day-ranges';

test('dayRanges: three or more days in a row become a range, all seven "Every day"', () => {
  assert.equal(dayRanges(['Sun', 'Mon', 'Tue', 'Wed', 'Thu']), 'Sun–Thu');
  assert.equal(dayRanges(['Mon', 'Tue', 'Wed']), 'Mon–Wed');
  assert.equal(dayRanges(['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']), 'Every day');
});

test('dayRanges: other days stay a list', () => {
  assert.equal(dayRanges(['Fri']), 'Fri');
  assert.equal(dayRanges(['Fri', 'Sat']), 'Fri, Sat');
  assert.equal(dayRanges(['Mon', 'Wed', 'Fri']), 'Mon, Wed, Fri');
  assert.equal(dayRanges(['Sun', 'Mon', 'Tue', 'Fri']), 'Sun–Tue, Fri');
});

test('dayRanges: the order they were saved in does not matter, and a run may go over the weekend', () => {
  assert.equal(dayRanges(['Thu', 'Sun', 'Wed', 'Mon', 'Tue']), 'Sun–Thu');
  assert.equal(dayRanges(['Sun', 'Fri', 'Sat']), 'Fri–Sun');
  assert.equal(dayRanges(['Sun', 'Wed', 'Sat']), 'Wed, Sat, Sun');
});

test('dayRanges: nothing is hidden when a day is written in an unknown way', () => {
  assert.equal(dayRanges(['Sun', 'Mon', 'Tue', 'Holiday']), 'Sun, Mon, Tue, Holiday');
  assert.equal(dayRanges([]), '');
});
