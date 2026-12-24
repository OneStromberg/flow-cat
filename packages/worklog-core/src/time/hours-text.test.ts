import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatHM, parseHM } from './hours-text.ts';

test('formatHM: decimal hours read as hours and minutes, to the nearest minute', () => {
  assert.equal(formatHM(8.07), '8:04');
  assert.equal(formatHM('8.07'), '8:04');
  assert.equal(formatHM(427 / 60), '7:07');
  assert.equal(formatHM(8), '8:00');
  assert.equal(formatHM(0.25), '0:15');
  assert.equal(formatHM(0), '0:00');
  assert.equal(formatHM(48.13), '48:08', 'totals go past 24 hours');
  assert.equal(formatHM(7.999), '8:00', 'never 7:60');
});

test('formatHM: a negative difference keeps its sign; a rounding remainder is not "-0:00"', () => {
  assert.equal(formatHM(-0.13), '-0:08');
  assert.equal(formatHM(-1.5), '-1:30');
  assert.equal(formatHM(-0.001), '0:00');
});

test('formatHM: nothing to show gives an empty string', () => {
  assert.equal(formatHM(''), '');
  assert.equal(formatHM('  '), '');
  assert.equal(formatHM('abc'), '');
  assert.equal(formatHM(NaN), '');
});

test('parseHM: H:MM or whole hours; a decimal is refused, because 8.30 could mean 8:30 or 8:18', () => {
  assert.equal(parseHM('8:30'), 8.5);
  assert.equal(parseHM(' 08:15 '), 8.25);
  assert.equal(parseHM('8'), 8);
  assert.equal(parseHM('0:00'), 0);
  for (const bad of ['', '8.5', '8,5', '8:60', '8:5', ':30', '-1:00', '8:30:00', '1000:00', 'x']) assert.equal(parseHM(bad), null, bad);
});

test('every whole minute survives being stored as decimal hours with two digits', () => {
  for (let m = 0; m <= 24 * 60; m++) {
    const text = `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;
    const stored = String(Math.round(parseHM(text)! * 100) / 100);
    assert.equal(formatHM(stored), text);
  }
});
