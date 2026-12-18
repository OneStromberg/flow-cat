import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveRounding, effectiveWorkedTimes, splitPremiumHours, NO_ROUNDING } from './effective-hours.ts';
import { expandRestWindows, effectiveRestWindows, DEFAULT_WEEKLY, type RestWindow } from './rest-windows.ts';
import { localWallClockToUTC } from '../time/dates.ts';

const TZ = 'Asia/Jerusalem';
const at = (date: string, hhmm: string) => localWallClockToUTC(date, hhmm, TZ);

test('resolveRounding: the place decides unless the worker has an explicit on/off', () => {
  assert.deepEqual(resolveRounding({ roundShiftTimes: true, roundMaxMins: '10' }, undefined), { enabled: true, maxMins: 10 });
  assert.deepEqual(resolveRounding({ roundShiftTimes: true, roundMaxMins: '10' }, { roundMode: '' }), { enabled: true, maxMins: 10 });
  assert.deepEqual(resolveRounding({ roundShiftTimes: true, roundMaxMins: '10' }, { roundMode: 'off' }), NO_ROUNDING);
  assert.deepEqual(resolveRounding({ roundShiftTimes: false, roundMaxMins: '10' }, { roundMode: '' }), NO_ROUNDING);
  assert.deepEqual(resolveRounding(undefined, undefined), NO_ROUNDING);
});

test('resolveRounding: a worker set to "on" uses their own minutes, else the place minutes; no threshold = off', () => {
  assert.deepEqual(resolveRounding({ roundShiftTimes: false, roundMaxMins: '10' }, { roundMode: 'on', roundMaxMins: '5' }), { enabled: true, maxMins: 5 });
  assert.deepEqual(resolveRounding({ roundShiftTimes: false, roundMaxMins: '10' }, { roundMode: 'on' }), { enabled: true, maxMins: 10 });
  assert.deepEqual(resolveRounding({ roundShiftTimes: false }, { roundMode: 'on' }), NO_ROUNDING);
  assert.deepEqual(resolveRounding({ roundShiftTimes: true, roundMaxMins: '0' }, undefined), NO_ROUNDING);
  assert.deepEqual(resolveRounding({ roundShiftTimes: true, roundMaxMins: 'abc' }, undefined), NO_ROUNDING);
});

const sched = { scheduledStart: '2026-12-16T15:00:00.000Z', scheduledEnd: '2026-12-16T22:00:00.000Z' };
const ten = { enabled: true, maxMins: 10 };

test('effectiveWorkedTimes with N=10: starts and ends within 10 minutes snap to the schedule', () => {
  const a = effectiveWorkedTimes({ ...sched, checkIn: '2026-12-16T15:07:00.000Z', checkOut: '2026-12-16T22:08:00.000Z', rounding: ten });
  assert.deepEqual([a.start, a.end, a.hours], ['2026-12-16T15:00:00.000Z', '2026-12-16T22:00:00.000Z', 7]);
  const b = effectiveWorkedTimes({ ...sched, checkIn: '2026-12-16T15:12:00.000Z', checkOut: '2026-12-16T21:49:00.000Z', rounding: ten });
  assert.deepEqual([b.start, b.end], ['2026-12-16T15:12:00.000Z', '2026-12-16T21:49:00.000Z']);
  assert.equal(b.hours, 6.62);
});

test('effectiveWorkedTimes: with rounding off the actual times count, and early arrival is still not paid', () => {
  const off = effectiveWorkedTimes({ ...sched, checkIn: '2026-12-16T15:07:00.000Z', checkOut: '2026-12-16T22:08:00.000Z', rounding: NO_ROUNDING });
  assert.deepEqual([off.start, off.end, off.hours], ['2026-12-16T15:07:00.000Z', '2026-12-16T22:08:00.000Z', 7.02]);
  const early = effectiveWorkedTimes({ ...sched, checkIn: '2026-12-16T14:30:00.000Z', checkOut: '2026-12-16T22:00:00.000Z', rounding: NO_ROUNDING });
  assert.deepEqual([early.start, early.hours], ['2026-12-16T15:00:00.000Z', 7]);
  const earlyRounded = effectiveWorkedTimes({ ...sched, checkIn: '2026-12-16T14:55:00.000Z', checkOut: '2026-12-16T22:00:00.000Z', rounding: ten });
  assert.equal(earlyRounded.start, '2026-12-16T15:00:00.000Z');
});

test('effectiveWorkedTimes: times count in whole minutes, so the hours match the Start and End a sheet shows', () => {
  const w = effectiveWorkedTimes({ ...sched, checkIn: '2026-12-16T15:04:40.000Z', checkOut: '2026-12-16T22:06:10.000Z', rounding: NO_ROUNDING });
  assert.deepEqual([w.start, w.end, w.hours], ['2026-12-16T15:04:00.000Z', '2026-12-16T22:06:00.000Z', 7.03]);
});

test('effectiveWorkedTimes: an unreadable check-in or check-out gives no hours', () => {
  assert.deepEqual(effectiveWorkedTimes({ ...sched, checkIn: '', checkOut: '2026-12-16T22:00:00.000Z', rounding: ten }), { start: '', end: '', hours: 0 });
});

// 2026-12-18 is a Friday (Asia/Jerusalem is UTC+2 in winter).
const weekly = effectiveRestWindows([]);
const windowsFor = (from: string, to: string, extra: RestWindow[] = []) =>
  expandRestWindows([...weekly, ...extra], Date.parse(from), Date.parse(to), TZ);

test('the default weekly rest is Friday 16:00 to Sunday 04:00 until a weekly window is saved', () => {
  assert.deepEqual(weekly, [DEFAULT_WEEKLY]);
  assert.deepEqual(effectiveRestWindows([{ ...DEFAULT_WEEKLY, active: false }]), []);
});

test('Friday 12:00-20:00: 4 regular hours before the rest starts and 4 inside it', () => {
  const s = at('2026-12-18', '12:00');
  const e = at('2026-12-18', '20:00');
  const r = splitPremiumHours(s, e, windowsFor(s, e));
  assert.deepEqual([r.totalHours, r.regularHours, r.premiumHours], [8, 4, 4]);
});

test('Saturday 23:00 to Sunday 06:00: premium until the rest ends at 04:00', () => {
  const s = at('2026-12-19', '23:00');
  const e = at('2026-12-20', '06:00');
  const r = splitPremiumHours(s, e, windowsFor(s, e));
  assert.deepEqual([r.totalHours, r.regularHours, r.premiumHours, r.shabbatHours, r.holidayHours], [7, 2, 5, 5, 0]);
});

test('a shift outside every window is entirely regular', () => {
  const s = at('2026-12-16', '08:00');
  const e = at('2026-12-16', '16:00');
  const r = splitPremiumHours(s, e, windowsFor(s, e));
  assert.deepEqual([r.regularHours, r.premiumHours], [8, 0]);
});

const holiday = (start: string, end: string): RestWindow => ({ id: 'h1', kind: 'holiday', label: 'Holiday', start, end, multiplier: 1.5, active: true });

test('a manually entered holiday window on a weekday counts as premium, as holiday hours', () => {
  const s = at('2026-12-21', '20:00');
  const e = at('2026-12-22', '02:00');
  const r = splitPremiumHours(s, e, windowsFor(s, e, [holiday('2026-12-21 18:00', '2026-12-22 06:00')]));
  assert.deepEqual([r.premiumHours, r.holidayHours, r.shabbatHours, r.regularHours], [6, 6, 0, 0]);
});

test('a holiday inside Shabbat is counted once, as holiday', () => {
  const s = at('2026-12-19', '08:00');
  const e = at('2026-12-19', '16:00');
  const r = splitPremiumHours(s, e, windowsFor(s, e, [holiday('2026-12-19 00:00', '2026-12-19 12:00')]));
  assert.deepEqual([r.premiumHours, r.holidayHours, r.shabbatHours, r.regularHours], [8, 4, 4, 0]);
});

test('a switched-off holiday window is ignored', () => {
  const s = at('2026-12-21', '20:00');
  const e = at('2026-12-22', '02:00');
  const off = { ...holiday('2026-12-21 18:00', '2026-12-22 06:00'), active: false };
  assert.equal(splitPremiumHours(s, e, windowsFor(s, e, [off])).premiumHours, 0);
});

test('splitPremiumHours: empty or reversed times give zero', () => {
  assert.equal(splitPremiumHours('', '2026-12-18T10:00:00Z', []).totalHours, 0);
  assert.equal(splitPremiumHours('2026-12-18T10:00:00Z', '2026-12-18T09:00:00Z', []).totalHours, 0);
});
