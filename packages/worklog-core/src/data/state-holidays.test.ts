import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { addHoliday } from './holidays.ts';
import { DEFAULT_REST, type PlaceRest } from './place-rest.ts';
import { STATE_HOLIDAYS, stateHoliday, stateHolidayIntervals, yearsWithoutHolidays } from './state-holidays.ts';

const TZ = 'Asia/Jerusalem';
const rest = (o: Partial<PlaceRest> = {}): PlaceRest => ({ ...DEFAULT_REST, shabbat: true, holidays: true, ...o });
const all = (r: PlaceRest | undefined, from = '2027-01-01', to = '2027-12-31') =>
  stateHolidayIntervals(r, Date.parse(`${from}T00:00:00Z`), Date.parse(`${to}T00:00:00Z`), TZ);
const local = (ms: number) => new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short', timeZone: TZ }).format(new Date(ms));

test('the 2027 list agrees with the Hebrew calendar, a second source against a slip of the pen', () => {
  const hebrew = new Intl.DateTimeFormat('en-u-ca-hebrew', { day: 'numeric', month: 'long', timeZone: 'UTC' });
  assert.deepEqual(STATE_HOLIDAYS.map((h) => hebrew.format(new Date(`${h.date}T00:00:00Z`))), [
    '15 Nisan', '21 Nisan', '5 Iyar', '6 Sivan', '1 Tishri', '2 Tishri', '10 Tishri', '15 Tishri', '22 Tishri',
  ]);
  assert.equal(stateHoliday('2027-10-11')?.name, 'Yom Kippur');
  assert.equal(stateHoliday('2027-10-10'), undefined); // eves are not days off
});

test('years without a list are named', () => {
  assert.deepEqual(yearsWithoutHolidays('2026-12-01', '2027-01-31'), ['2026']);
  assert.deepEqual(yearsWithoutHolidays('2027-01-01', '2027-12-31'), []);
});

test('a holiday counts like the Shabbat of the place, and only where Shabbat counts', () => {
  assert.deepEqual([all(undefined), all({ ...DEFAULT_REST })], [[], []]);
  const w = all(rest({ weeklyStart: 'Fri 17:00', weeklyEnd: 'Sat 21:00', multiplier: 1.75 }), '2027-10-11', '2027-10-11');
  assert.deepEqual(w.map((x) => [local(x.start), local(x.end), x.multiplier, x.kind]), [['2027-10-10 17:00', '2027-10-11 21:00', 1.75, 'holiday']]);
  assert.deepEqual(all(rest(), '2027-05-12', '2027-05-12').map((x) => [local(x.start), local(x.end)]), [['2027-05-11 16:00', '2027-05-13 04:00']]);
  // A weekly window somewhere else in the week tells nothing about holidays.
  assert.deepEqual(all(rest({ weeklyStart: 'Mon 08:00', weeklyEnd: 'Tue 08:00' }), '2027-05-12', '2027-05-12').map((x) => local(x.start)), ['2027-05-11 16:00']);
});

test('hours typed in at the place replace the built-in window of that date only', () => {
  const days = [{ label: 'Rosh Hashanah', start: '2027-10-01 18:00', end: '2027-10-02 20:00', multiplier: 2 }];
  assert.deepEqual(all(rest({ days }), '2027-10-01', '2027-10-04').map((x) => local(x.start)), ['2027-10-02 16:00']);
});

test('an official holiday cannot be typed in a second time', async () => {
  const gw = createMemoryGateway({});
  const r = await addHoliday(gw, { date: '2027-04-22', name: 'Pesach', by: '1' });
  assert.equal(!r.ok && r.error, 'Passover is on the official list already');
  assert.equal((await addHoliday(gw, { date: '2027-04-21', name: 'Passover eve', by: '1' })).ok, true);
});
