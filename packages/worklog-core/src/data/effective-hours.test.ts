import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveRounding, effectiveWorkedTimes, roundCheckIn, roundCheckOut, splitPremiumHours, NO_ROUNDING } from './effective-hours.ts';
import { placeRestIntervals, DEFAULT_REST, type PlaceRest } from './place-rest.ts';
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

test('effectiveWorkedTimes: times are rounded to the nearest minute, so the hours match the Start and End a sheet shows', () => {
  const w = effectiveWorkedTimes({ ...sched, checkIn: '2026-12-16T15:04:40.000Z', checkOut: '2026-12-16T22:06:10.000Z', rounding: NO_ROUNDING });
  assert.deepEqual([w.start, w.end, w.hours], ['2026-12-16T15:05:00.000Z', '2026-12-16T22:06:00.000Z', 7.02]);
  const late = effectiveWorkedTimes({ scheduledStart: '2026-12-16T08:00:00.000Z', scheduledEnd: '2026-12-16T16:00:00.000Z', checkIn: '2026-12-16T08:10:50.000Z', checkOut: '2026-12-16T16:05:20.000Z', rounding: NO_ROUNDING });
  assert.deepEqual([late.start, late.end, late.hours], ['2026-12-16T08:11:00.000Z', '2026-12-16T16:05:00.000Z', 7.9]);
});

test('effectiveWorkedTimes: 29 seconds round down, exactly 30 round up', () => {
  const at = (hms: string) => effectiveWorkedTimes({ ...sched, checkIn: `2026-12-16T15:04:${hms}.000Z`, checkOut: '2026-12-16T22:00:00.000Z', rounding: NO_ROUNDING }).start;
  assert.equal(at('29'), '2026-12-16T15:04:00.000Z');
  assert.equal(at('30'), '2026-12-16T15:05:00.000Z');
  assert.equal(at('59'), '2026-12-16T15:05:00.000Z');
  const out = (hms: string) => effectiveWorkedTimes({ ...sched, checkIn: '2026-12-16T15:00:00.000Z', checkOut: `2026-12-16T21:59:${hms}.000Z`, rounding: NO_ROUNDING }).end;
  assert.equal(out('29'), '2026-12-16T21:59:00.000Z');
  assert.equal(out('30'), '2026-12-16T22:00:00.000Z', 'a check-out at 21:59:30 counts as 22:00');
});

test('effectiveWorkedTimes: a check-out that rounds up never ends before the start, and the exact hours are kept unrounded', () => {
  const zero = effectiveWorkedTimes({ ...sched, checkIn: '2026-12-16T15:00:10.000Z', checkOut: '2026-12-16T15:00:20.000Z', rounding: NO_ROUNDING });
  assert.deepEqual([zero.start, zero.end, zero.hours], ['2026-12-16T15:00:00.000Z', '2026-12-16T15:00:00.000Z', 0]);
  const w = effectiveWorkedTimes({ ...sched, checkIn: '2026-12-16T15:00:00.000Z', checkOut: '2026-12-16T22:07:00.000Z', rounding: NO_ROUNDING });
  assert.equal(w.hours, 7.12);
  assert.equal(w.hoursExact, 427 / 60, 'unrounded: whole minutes divided by 60');
});

test('effectiveWorkedTimes: an unreadable check-in or check-out gives no hours', () => {
  assert.deepEqual(effectiveWorkedTimes({ ...sched, checkIn: '', checkOut: '2026-12-16T22:00:00.000Z', rounding: ten }), { start: '', end: '', hours: 0, hoursExact: 0 });
});

// 2026-12-18 is a Friday (Asia/Jerusalem is UTC+2 in winter).
const rest = (over: Partial<PlaceRest> = {}): PlaceRest => ({ ...DEFAULT_REST, shabbat: true, holidays: true, days: [], ...over });
const windowsFor = (from: string, to: string, r: PlaceRest) => placeRestIntervals(r, Date.parse(from), Date.parse(to), TZ);
const day = (start: string, end: string, multiplier = 1.5) => ({ label: 'Day', start, end, multiplier });

test('a place with the box off counts nothing, even when it has special days saved', () => {
  const s = at('2026-12-18', '12:00');
  const e = at('2026-12-18', '20:00');
  const off = rest({ shabbat: false, holidays: false, days: [day('2026-12-18 10:00', '2026-12-18 22:00')] });
  assert.deepEqual(windowsFor(s, e, off), []);
  const r = splitPremiumHours(s, e, windowsFor(s, e, off));
  assert.deepEqual([r.totalHours, r.regularHours, r.premiumHours, r.paidHours], [8, 8, 0, 8]);
});

test('Friday 12:00-20:00 with the starting hours: 4 regular hours and 4 inside Shabbat, paid at 150%', () => {
  const s = at('2026-12-18', '12:00');
  const e = at('2026-12-18', '20:00');
  const r = splitPremiumHours(s, e, windowsFor(s, e, rest()));
  assert.deepEqual([r.totalHours, r.regularHours, r.premiumHours, r.paidHours], [8, 4, 4, 10]);
});

test('Saturday 23:00 to Sunday 06:00: premium until the window ends at 04:00', () => {
  const s = at('2026-12-19', '23:00');
  const e = at('2026-12-20', '06:00');
  const r = splitPremiumHours(s, e, windowsFor(s, e, rest()));
  assert.deepEqual([r.totalHours, r.regularHours, r.premiumHours, r.shabbatHours, r.holidayHours, r.paidHours], [7, 2, 5, 5, 0, 9.5]);
});

test("a place's own hours and coefficient: Friday 17:00 to Saturday 20:00 at 200%", () => {
  const own = rest({ weeklyStart: 'Fri 17:00', weeklyEnd: 'Sat 20:00', multiplier: 2 });
  const s = at('2026-12-18', '12:00');
  const e = at('2026-12-18', '20:00');
  const r = splitPremiumHours(s, e, windowsFor(s, e, own));
  assert.deepEqual([r.regularHours, r.premiumHours, r.paidHours], [5, 3, 11]);
  // The same shift at a place with no setting stays plain.
  assert.equal(splitPremiumHours(s, e, windowsFor(s, e, rest({ shabbat: false, holidays: false }))).paidHours, 8);
});

test('a special day on a weekday counts as premium, as holiday hours, at its own coefficient', () => {
  const s = at('2026-12-21', '20:00');
  const e = at('2026-12-22', '02:00');
  const r = splitPremiumHours(s, e, windowsFor(s, e, rest({ days: [day('2026-12-21 18:00', '2026-12-22 06:00', 2)] })));
  assert.deepEqual([r.premiumHours, r.holidayHours, r.shabbatHours, r.regularHours, r.paidHours], [6, 6, 0, 0, 12]);
});

test('a special day inside Shabbat is counted once, as holiday, at the higher coefficient', () => {
  const s = at('2026-12-19', '08:00');
  const e = at('2026-12-19', '16:00');
  const higherDay = splitPremiumHours(s, e, windowsFor(s, e, rest({ days: [day('2026-12-19 00:00', '2026-12-19 12:00', 2)] })));
  assert.deepEqual([higherDay.premiumHours, higherDay.holidayHours, higherDay.shabbatHours, higherDay.regularHours], [8, 4, 4, 0]);
  assert.equal(higherDay.paidHours, 14, '4 h at 200% + 4 h at 150%');
  const higherWeekly = splitPremiumHours(s, e, windowsFor(s, e, rest({ multiplier: 2, days: [day('2026-12-19 00:00', '2026-12-19 12:00', 1.5)] })));
  assert.equal(higherWeekly.paidHours, 16, 'where they overlap the higher coefficient wins');
});

test('the parts always add up, even when each is rounded to two decimals', () => {
  const s = '2026-12-18T13:50:00.000Z'; // Friday 15:50 local: 10 minutes before the window starts
  const e = '2026-12-18T14:55:00.000Z';
  const r = splitPremiumHours(s, e, windowsFor(s, e, rest()));
  const cents = (n: number) => Math.round(n * 100);
  assert.deepEqual([r.totalHours, r.regularHours, r.premiumHours], [1.08, 0.16, 0.92], '10 + 55 minutes; the plain rounding of 0.17 + 0.92 would give 1.09');
  assert.equal(cents(r.regularHours) + cents(r.premiumHours), cents(r.totalHours));
  assert.equal(cents(r.shabbatHours) + cents(r.holidayHours), cents(r.premiumHours));
});

test('the weekly window is wall-clock time, so it holds across the Israeli clock changes (a Friday in March, a Sunday in October)', () => {
  // 2027-03-26 (Friday): the clocks go forward at 02:00, so Friday 12:00-20:00 is still 4 h before and 4 h inside the window.
  const marchStart = at('2027-03-26', '12:00');
  const marchEnd = at('2027-03-26', '20:00');
  const march = splitPremiumHours(marchStart, marchEnd, windowsFor(marchStart, marchEnd, rest()));
  assert.deepEqual([march.totalHours, march.regularHours, march.premiumHours], [8, 4, 4]);
  // The night after: Saturday 22:00 to Sunday 06:00 is 8 h; premium until 04:00 (6 h).
  const nightStart = at('2027-03-27', '22:00');
  const nightEnd = at('2027-03-28', '06:00');
  const night = splitPremiumHours(nightStart, nightEnd, windowsFor(nightStart, nightEnd, rest()));
  assert.deepEqual([night.totalHours, night.regularHours, night.premiumHours], [8, 2, 6]);
  // 2027-10-31 (Sunday): the clocks go back at 02:00, so the night Saturday 22:00 to Sunday 06:00 is 9 real hours;
  // the window still ends at 04:00 wall-clock, which is 7 real hours after the start.
  const octStart = at('2027-10-30', '22:00');
  const octEnd = at('2027-10-31', '06:00');
  const oct = splitPremiumHours(octStart, octEnd, windowsFor(octStart, octEnd, rest()));
  assert.deepEqual([oct.totalHours, oct.regularHours, oct.premiumHours], [9, 2, 7]);
});

test('splitPremiumHours: empty or reversed times give zero', () => {
  assert.equal(splitPremiumHours('', '2026-12-18T10:00:00Z', []).totalHours, 0);
  assert.equal(splitPremiumHours('2026-12-18T10:00:00Z', '2026-12-18T09:00:00Z', []).totalHours, 0);
});

// Roman's own examples for a shift 15:00–23:00 (plan of 2026-12-29, section 5.1), plus 23:46 → midnight (2026-12-31).
const IN: Record<string, string> = {
  '12:00': '15:00', '14:35': '15:00', '15:00': '15:00', '15:03': '15:00', '15:15': '15:00', '15:16': '15:30', '15:31': '15:30', '15:41': '15:30', '15:45': '15:30', '15:46': '16:00', '15:47': '16:00',
};
const OUT: Record<string, string> = {
  '22:14': '22:00', '22:15': '22:30', '22:44': '22:30', '22:45': '23:00', '23:00': '23:00', '23:15': '23:00', '23:20': '23:00', '23:21': '23:30', '23:27': '23:30', '23:45': '23:30', '23:46': '00:00',
};
const hm = (iso: string) => iso.slice(11, 16);
const utc = (time: string) => `2026-12-14T${time}:00.000Z`;

test('roundCheckIn: early is the planned start, late goes to the nearest half hour (15 minutes ignored, 16 count)', () => {
  for (const [at, want] of Object.entries(IN)) assert.equal(hm(roundCheckIn(utc('15:00'), utc(at))), want, `in ${at}`);
});

test('roundCheckOut: up to 20 minutes over is the planned end, more goes to the nearest half hour and counts', () => {
  for (const [at, want] of Object.entries(OUT)) assert.equal(hm(roundCheckOut(utc('23:00'), utc(at))), want, `out ${at}`);
});

test('rounding counts half hours from the plan, not from the clock', () => {
  const start = utc('15:10');
  assert.deepEqual(['15:25', '15:26', '15:55', '15:56'].map((t) => hm(roundCheckIn(start, utc(t)))), ['15:10', '15:40', '15:40', '16:10']);
});

test('rounding looks at whole minutes, like the times on screen, and leaves a time without a plan alone', () => {
  assert.equal(hm(roundCheckIn(utc('15:00'), '2026-12-14T15:15:29.000Z')), '15:00', '15:15:29 is shown as 15:15');
  assert.equal(hm(roundCheckIn(utc('15:00'), '2026-12-14T15:15:30.000Z')), '15:30', '15:15:30 is shown as 15:16');
  assert.equal(roundCheckIn('', '2026-12-14T15:16:10.000Z'), '2026-12-14T15:16:10.000Z');
  assert.equal(roundCheckOut(utc('23:00'), ''), '');
});
