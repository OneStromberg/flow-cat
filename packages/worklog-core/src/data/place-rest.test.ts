import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWeeklyTime, parseLocalDateTime, parseRest, serializeRest, validateRest, placeRestIntervals, DEFAULT_REST } from './place-rest.ts';
import { localWallClockToUTC } from '../time/dates.ts';

const TZ = 'Asia/Jerusalem';

test('parseWeeklyTime / parseLocalDateTime accept the stored formats and refuse the rest', () => {
  assert.deepEqual(parseWeeklyTime('Fri 16:00'), { dow: 5, hhmm: '16:00' });
  assert.deepEqual(parseWeeklyTime('Sun 4:00'), { dow: 0, hhmm: '04:00' });
  assert.equal(parseWeeklyTime('Friday 16:00'), null);
  assert.equal(parseWeeklyTime('Fri 25:00'), null);
  assert.deepEqual(parseLocalDateTime('2026-12-25 16:00'), { date: '2026-12-25', hhmm: '16:00' });
  assert.deepEqual(parseLocalDateTime('2026-12-25T16:00'), { date: '2026-12-25', hhmm: '16:00' });
  assert.equal(parseLocalDateTime('25.12.2026 16:00'), null);
  assert.equal(parseLocalDateTime('2026-13-45 16:00'), null);
});

test('a place that was never set up counts nothing: the box is off', () => {
  assert.equal(parseRest('').shabbat, false);
  assert.equal(parseRest(undefined).holidays, false);
  assert.equal(parseRest('not json').shabbat, false);
  assert.deepEqual(parseRest(''), DEFAULT_REST);
  assert.equal(serializeRest(DEFAULT_REST), '', 'an untouched setting is not stored');
});

test("the client's coefficient: 100% unless set, kept when saved, 100–200% only, and a setting saved before it existed reads as 100%", () => {
  assert.equal(DEFAULT_REST.billingMultiplier, 1);
  const ok = { shabbat: true, holidays: true, weeklyStart: 'Fri 16:00', weeklyEnd: 'Sun 04:00', multiplier: 1.5, days: [] };
  const left = validateRest(ok);
  assert.equal(left.ok && left.value.billingMultiplier, 1, 'left out = the client does not pay the premium');
  const set = validateRest({ ...ok, billingMultiplier: 1.75 });
  assert.equal(set.ok && set.value.billingMultiplier, 1.75);
  assert.equal(set.ok && parseRest(serializeRest(set.value)).billingMultiplier, 1.75);
  for (const billingMultiplier of [0.99, 2.01, 3, 'x']) {
    const r = validateRest({ ...ok, billingMultiplier });
    assert.equal(r.ok, false, String(billingMultiplier));
    if (!r.ok) assert.match(r.errors.restBillingMultiplier, /100% to 200%/);
  }
  assert.equal(validateRest({ ...ok, billingMultiplier: 1 }).ok, true);
  assert.equal(validateRest({ ...ok, billingMultiplier: 2 }).ok, true);
  // Stored before the field existed:
  const old = parseRest(JSON.stringify({ enabled: true, weeklyStart: 'Fri 16:00', weeklyEnd: 'Sun 04:00', multiplier: 1.5, days: [] }));
  assert.equal(old.billingMultiplier, 1);
});

test('validateRest: a setting round-trips through the sheet cell, special days sorted by date', () => {
  const r = validateRest({
    shabbat: true, holidays: true, weeklyStart: 'Fri 17:30', weeklyEnd: 'Sat 20:00', multiplier: 1.75, billingMultiplier: 1.5,
    days: [
      { label: 'Election day', start: '2027-03-02 07:00', end: '2027-03-02 22:00', multiplier: 2 },
      { label: ' Memorial eve ', start: '2027-04-20 18:00', end: '2027-04-21 18:00', multiplier: 1.5 },
    ].reverse(),
  });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.deepEqual(r.value.days.map((d) => d.label), ['Election day', 'Memorial eve']);
  assert.deepEqual(parseRest(serializeRest(r.value)), r.value);
});

test('validateRest: the coefficient must be 150% to 200% and the hours must make sense', () => {
  const ok = { shabbat: true, holidays: true, weeklyStart: 'Fri 16:00', weeklyEnd: 'Sun 04:00', multiplier: 1.5, days: [] };
  assert.equal(validateRest(ok).ok, true);
  assert.equal(validateRest({ ...ok, multiplier: 2 }).ok, true);
  for (const multiplier of [1.49, 2.01, 3, 0, 'x', undefined]) {
    const r = validateRest({ ...ok, multiplier });
    assert.equal(r.ok, false, String(multiplier));
    if (!r.ok) assert.match(r.errors.restMultiplier, /150% to 200%/);
  }
  const bad = validateRest({ ...ok, weeklyStart: 'soon', weeklyEnd: 'soon' });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.deepEqual(Object.keys(bad.errors).sort(), ['restWeeklyEnd', 'restWeeklyStart']);
  const same = validateRest({ ...ok, weeklyStart: 'Fri 16:00', weeklyEnd: 'Fri 16:00' });
  assert.equal(same.ok, false);
});

test('validateRest: every special day needs a start before its end and a coefficient in range', () => {
  const ok = { shabbat: true, holidays: true, weeklyStart: 'Fri 16:00', weeklyEnd: 'Sun 04:00', multiplier: 1.5 };
  const day = { label: 'X', start: '2027-03-02 07:00', end: '2027-03-02 22:00', multiplier: 1.5 };
  const messageFor = (d: unknown) => {
    const r = validateRest({ ...ok, days: [d] });
    return r.ok ? '' : r.errors.restDays;
  };
  assert.match(messageFor({ ...day, end: '2027-03-02 07:00' }), /Special day 1: the end must be after the start/);
  assert.match(messageFor({ ...day, start: 'soon' }), /Special day 1: enter the start and the end/);
  assert.match(messageFor({ ...day, multiplier: 3 }), /Special day 1: enter a coefficient from 150% to 200%/);
  assert.match(messageFor({ ...day, label: 'x'.repeat(81) }), /keep the name under 80/);
  assert.equal(messageFor(day), '');
  assert.equal(validateRest({ ...ok, days: Array(101).fill(day) }).ok, false, 'at most 100 special days');
});

test('parseRest drops a stored special day that is no longer valid and keeps the rest', () => {
  const stored = JSON.stringify({
    shabbat: true, holidays: true, weeklyStart: 'Fri 16:00', weeklyEnd: 'Sun 04:00', multiplier: 1.5,
    days: [
      { label: 'good', start: '2027-03-02 07:00', end: '2027-03-02 22:00', multiplier: 2 },
      { label: 'backwards', start: '2027-03-02 22:00', end: '2027-03-02 07:00', multiplier: 2 },
      { label: 'cheap', start: '2027-03-03 07:00', end: '2027-03-03 22:00', multiplier: 1.1 },
    ],
  });
  assert.deepEqual(parseRest(stored).days.map((d) => d.label), ['good']);
});

test('placeRestIntervals: nothing while the box is off; weekly windows repeat; special days appear once', () => {
  const from = Date.parse(localWallClockToUTC('2026-12-14', '00:00', TZ));
  const to = Date.parse(localWallClockToUTC('2026-12-28', '00:00', TZ));
  const rest = { ...DEFAULT_REST, shabbat: true, holidays: true, days: [{ label: 'X', start: '2026-12-22 08:00', end: '2026-12-22 20:00', multiplier: 2 }] };
  assert.deepEqual(placeRestIntervals({ ...rest, shabbat: false, holidays: false }, from, to, TZ), []);
  assert.deepEqual(placeRestIntervals(undefined, from, to, TZ), []);
  const list = placeRestIntervals(rest, from, to, TZ);
  assert.equal(list.filter((i) => i.kind === 'weekly').length, 2, 'two Fridays in two weeks');
  const special = list.filter((i) => i.kind === 'holiday');
  assert.equal(special.length, 1);
  assert.equal(special[0].multiplier, 2);
  assert.equal((special[0].end - special[0].start) / 3600000, 12);
});

const SETTING = { weeklyStart: 'Fri 16:00', weeklyEnd: 'Sun 04:00', multiplier: 1.5, billingMultiplier: 1, days: [{ label: 'X', start: '2026-12-22 08:00', end: '2026-12-22 20:00', multiplier: 2 }] };

test('Shabbat and holidays are two boxes: each brings only its own windows', () => {
  const from = Date.parse('2026-12-14T00:00:00Z'), to = Date.parse('2026-12-28T00:00:00Z');
  const kinds = (shabbat: boolean, holidays: boolean) => placeRestIntervals({ ...SETTING, shabbat, holidays }, from, to, TZ).map((i) => i.kind).sort();
  assert.deepEqual(kinds(false, false), []);
  assert.deepEqual([...new Set(kinds(true, false))], ['weekly']);
  assert.deepEqual(kinds(false, true), ['holiday']);
  assert.deepEqual([...new Set(kinds(true, true))], ['holiday', 'weekly']);
});

test('a setting saved with the old single box counts both when it was on, and nothing when it was off', () => {
  const read = (o: object) => { const r = parseRest(JSON.stringify({ ...SETTING, ...o })); return [r.shabbat, r.holidays]; };
  assert.deepEqual(read({ enabled: true }), [true, true]);
  assert.deepEqual(read({ enabled: false }), [false, false]);
  assert.deepEqual(read({}), [false, false]);
  assert.deepEqual(read({ enabled: true, shabbat: false, holidays: true }), [false, true], 'the two boxes win over the old one');
  const sent = validateRest({ ...SETTING, enabled: true }); // a page opened before the update
  assert.deepEqual(sent.ok && [sent.value.shabbat, sent.value.holidays], [true, true]);
});

test('the old box is still written, so the version before this one keeps counting such a place', () => {
  const stored = (shabbat: boolean, holidays: boolean) => JSON.parse(serializeRest({ ...SETTING, shabbat, holidays })).enabled;
  assert.deepEqual([stored(true, true), stored(true, false), stored(false, true), stored(false, false)], [true, true, true, false]);
});
