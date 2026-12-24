import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fmtMeters, fmtMins, g, plain } from './strings';

const nb = (s: string) => s.replace(/\u00a0/g, ' ');

test('durations and distances read naturally', () => {
  assert.equal(nb(fmtMins(276, 'en')), '4 h 36 min');
  assert.equal(nb(fmtMins(480, 'ru')), '8 ч');
  assert.equal(nb(fmtMins(0, 'en')), '0 min');
  assert.equal(nb(fmtMeters(243, 'en')), '240 m');
  assert.equal(nb(fmtMeters(3, 'en')), '10 m');
  assert.equal(nb(fmtMeters(1187, 'ru')), '1,2 км');
  assert.equal(nb(fmtMeters(23_400, 'en')), '23 km');
});

test('texts fill their values and drop emoji', () => {
  assert.equal(g('sincePaid', 'en', { s: '08:52', p: '09:00' }), 'Started 08:52. Paid from 09:00');
  assert.equal(plain('✅ You confirmed. Thank you!'), 'You confirmed. Thank you!');
  assert.equal(plain('Shift finished ✓'), 'Shift finished');
  assert.equal(plain('Hours count from 09:00 #1'), 'Hours count from 09:00 #1');
});
