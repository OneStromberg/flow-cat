import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HOURS, MINUTES, joinDateTime, joinTime, splitDateTime, splitTime, timeOnDay } from './time24';

test('hours run 00–23 and minutes 00–59', () => {
  assert.equal(HOURS.length, 24);
  assert.equal(HOURS[0], '00');
  assert.equal(HOURS[23], '23');
  assert.equal(MINUTES.length, 60);
  assert.equal(MINUTES[59], '59');
});

test('splitTime reads HH:MM and pads a single digit hour', () => {
  assert.deepEqual(splitTime('16:05'), { h: '16', m: '05' });
  assert.deepEqual(splitTime('7:30'), { h: '07', m: '30' });
  assert.deepEqual(splitTime('07:30:15'), { h: '07', m: '30' });
});

test('splitTime gives empty parts for empty or impossible values', () => {
  assert.deepEqual(splitTime(''), { h: '', m: '' });
  assert.deepEqual(splitTime('24:00'), { h: '', m: '' });
  assert.deepEqual(splitTime('12:60'), { h: '', m: '' });
  assert.deepEqual(splitTime('noon'), { h: '', m: '' });
});

test('joinTime completes a half-chosen time with 00 and keeps empty empty', () => {
  assert.equal(joinTime('16', '05'), '16:05');
  assert.equal(joinTime('16', ''), '16:00');
  assert.equal(joinTime('', '30'), '00:30');
  assert.equal(joinTime('', ''), '');
});

test('date-time split and join round-trip', () => {
  assert.deepEqual(splitDateTime('2026-12-20T17:45'), { date: '2026-12-20', time: '17:45' });
  assert.deepEqual(splitDateTime(''), { date: '', time: '' });
  assert.equal(joinDateTime('2026-12-20', '17:45'), '2026-12-20T17:45');
  assert.equal(joinDateTime('2026-12-20', ''), '2026-12-20T00:00');
  assert.equal(joinDateTime('', '17:45'), '');
});

test('timeOnDay: just the time on the row day, a note on another day', () => {
  assert.deepEqual(timeOnDay('2026-12-20T23:03', '2026-12-20'), { time: '23:03', note: '' });
  assert.deepEqual(timeOnDay('2026-12-21T07:02', '2026-12-20'), { time: '07:02', note: 'next day' });
  assert.deepEqual(timeOnDay('2027-01-01T07:02', '2026-12-31'), { time: '07:02', note: 'next day' }, 'over the new year');
  assert.deepEqual(timeOnDay('2026-12-23T07:02', '2026-12-20'), { time: '07:02', note: '2026-12-23' });
  assert.deepEqual(timeOnDay('', '2026-12-20'), { time: '', note: '' });
  assert.deepEqual(timeOnDay('2026-12-20T', '2026-12-21'), { time: '', note: '' }, 'typed hours without a time');
});
