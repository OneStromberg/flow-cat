import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatHM } from '@scourage/worklog-core/hours-text';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { deleteEntry, listInstances } from '@scourage/worklog-core';
import { countLines, loadCountData } from './count';
import { COUNT_DEFAULT, countOptions, countQuery, describeCount, type CountOptions } from './count-options';
import { loadPay } from './pay';
import { loadReport } from './report';

const TZ = 'Asia/Jerusalem', ANN = '972500000001', BOB = '972500000002';
const NOW = Date.parse('2027-05-20T10:00:00Z');
const REST = (o: object = {}) => JSON.stringify({ enabled: true, weeklyStart: 'Fri 16:00', weeklyEnd: 'Sun 04:00', multiplier: 1.5, days: [], ...o });
type Rows = { shifts?: string[][]; people?: string[][]; records?: string[][]; typed?: string[][]; mall?: string };
/** Mall counts Shabbat, Yard does not. Shifts are [id, site, date, start, end, headcount, premium]. */
const world = (r: Rows) => createMemoryGateway({
  Workers: [['phone', 'name', 'places', 'active', 'role', 'pay_rate'], [ANN, 'Ann', '', 'yes', 'worker', '60'], [BOB, 'Bob', '', 'yes', 'worker', '']],
  Places: [['place_name', 'active', 'base_rate', 'rest_json', 'round_shift_times', 'round_max_mins'], ['Mall', 'yes', '40', r.mall ?? REST(), 'yes', '30'], ['Yard', 'yes', '50', '', '', '']],
  ShiftTemplates: [['id', 'location', 'label', 'active']],
  ShiftInstances: [['id', 'location', 'date', 'start', 'end', 'headcount', 'premium', 'template_id', 'status'], ...(r.shifts ?? []).map((s) => [...s, ...Array<string>(7 - s.length).fill(''), '', 'scheduled'])],
  ShiftAssignments: [['instance_id', 'employee_phone', 'source', 'status', 'assigned_at', 'assigned_by', 'rate', 'confirmed', 'confirmed_at'], ...(r.people ?? []).map(([i, p, rate = '']) => [i, p, '', 'assigned', '', '', rate, '', ''])],
  Attendance: [['id', 'instance_id', 'employee_phone', 'date', 'check_in_at', 'check_out_at', 'hours', 'status'], ...(r.records ?? [])],
  WorkLogs: [['id', 'phone', 'date', 'place', 'start', 'end', 'hours'], ...(r.typed ?? [])],
});
const MAY = { from: '2027-05-01', to: '2027-05-19' };
const lines = async (r: Rows, o: Partial<CountOptions> = {}) => countLines(await loadCountData(world(r), MAY, TZ, NOW), { ...COUNT_DEFAULT, ...o });
const seen = (l: { hours: number; premium: number; paid: number }) => [l.hours, l.premium, l.paid].map(formatHM);
/** Israel is three hours ahead of UTC in May. */
const utc = (date: string, h: number, m = 0) => new Date(Date.parse(`${date}T00:00:00Z`) + (h - 3) * 3_600_000 + m * 60_000).toISOString();

test('choices: read back from a link, and odd ones fall back to the recorded times', () => {
  const o: CountOptions = { mode: 'both', round: 7, early: true };
  assert.deepEqual(countOptions(Object.fromEntries(new URLSearchParams(countQuery(o)))), o);
  assert.deepEqual(countOptions({ mode: 'x', round: 'abc' }), COUNT_DEFAULT);
  assert.deepEqual(countOptions({ mode: 'actual', round: '-5' }), COUNT_DEFAULT);
  assert.deepEqual(countOptions({ mode: 'planned', round: '10', early: '1' }), { mode: 'planned', round: 0, early: false });
  assert.equal(describeCount({ mode: 'actual', round: 10, early: true }), 'Actual times, rounded to the plan up to 10 min, early arrival counted');
});

test('times: the limit, early arrival, and a site’s own old rounding that no longer matters', async () => {
  const r = (ci: string, co: string): Rows => ({ shifts: [['s', 'Mall', '2027-05-03', '08:00', '16:00', '1']], people: [['s', ANN]], records: [['a', 's', ANN, '2027-05-03', ci, co, '8', 'closed']] });
  const hours = async (a: [number, number], b: [number, number], o: Partial<CountOptions> = {}) => formatHM((await lines(r(utc('2027-05-03', ...a), utc('2027-05-03', ...b)), o))[0].hours);
  assert.equal(await hours([8, 4], [16, 0]), '7:56'); // Mall is set to round up to 30 minutes: not used
  assert.equal(await hours([8, 10], [15, 50], { round: 10 }), '8:00'); // exactly at the limit still rounds
  assert.equal(await hours([8, 11], [16, 0], { round: 10 }), '7:49');
  assert.equal(await hours([7, 30], [16, 0]), '8:00');
  assert.equal(await hours([7, 30], [16, 0], { early: true }), '8:30');
  assert.equal(await hours([7, 55], [16, 0], { early: true, round: 10 }), '8:00'); // close enough to be the plan
  assert.equal(await hours([7, 30], [16, 0], { early: true, round: 10 }), '8:30');
  assert.equal(await hours([8, 25], [16, 40], { round: 30 }), '8:40'); // the start rounds, 40 minutes over stay
  assert.equal(await hours([9, 0], [12, 0], { mode: 'planned' }), '8:00');
});

test('typed hours count, once: only the part outside other records of the same person', async () => {
  const day = '2027-05-04', shifts = [['s', 'Yard', day, '08:00', '12:00', '1']], people = [['s', ANN]];
  const closed = ['a', 's', ANN, day, utc(day, 8), utc(day, 12), '4', 'closed'], open = ['a', 's', ANN, day, utc(day, 8), '', '', 'open'];
  const typed = async (records: string[][], ...t: string[][]) => (await lines({ shifts, people, records, typed: t.map(([id, phone, from, to]) => [id, phone, day, 'yard ', from, to, '9']) }))
    .filter((l) => l.state === 'typed').map((l) => [formatHM(l.hours), formatHM(l.overlap), l.clash, l.site]);
  assert.deepEqual(await typed([closed], ['t', ANN, '10:00', '15:00']), [['3:00', '2:00', true, 'Yard']]);
  assert.deepEqual(await typed([closed], ['t', ANN, '8:00', '12:00']), [['0:00', '4:00', true, 'Yard']]);
  assert.deepEqual(await typed([closed], ['t', ANN, '12:00', '15:00']), [['3:00', '0:00', false, 'Yard']]);
  assert.deepEqual(await typed([closed], ['t', BOB, '08:00', '12:00']), [['4:00', '0:00', false, 'Yard']]); // somebody else
  assert.deepEqual(await typed([open], ['t', ANN, '08:00', '12:00']), [['4:00', '0:00', true, 'Yard']]); // a record without an end counts nothing yet
  assert.deepEqual(await typed([closed], ['t', ANN, '20:00', '22:00'], ['u', ANN, '20:00', '23:00']), [['2:00', '0:00', false, 'Yard'], ['1:00', '2:00', true, 'Yard']]); // sent twice
  // Only a number of hours, no times: it counts as it is, without Shabbat hours.
  const [n] = await lines({ typed: [['t', ANN, '2027-05-08', 'Mall', '', '', '6']] });
  assert.deepEqual([seen(n), n.in.text], [['6:00', '0:00', '6:00'], '']);
});

test('typed hours before the first day still stop a night from counting twice', async () => {
  const night = ['a', 's', ANN, '2027-04-30', utc('2027-04-30', 23), utc('2027-05-01', 7), '8', 'closed'];
  const l = await lines({ shifts: [['s', 'Yard', '2027-04-30', '23:00', '07:00', '1']], people: [['s', ANN]], records: [night], typed: [['t', ANN, '2027-05-01', 'Yard', '06:00', '09:00', '3']] });
  assert.deepEqual(l.map((x) => [x.date, formatHM(x.hours)]), [['2027-05-01', '2:00']]);
});

test('Shabbat and holidays: official days count at places that count Shabbat, typed hours included', async () => {
  const eve = '2027-05-11', day = '2027-05-12'; // Independence Day is a Wednesday
  const typed = (place: string) => [['t', ANN, day, place, '08:00', '16:00', '8']];
  assert.deepEqual(seen((await lines({ typed: typed('Mall') }))[0]), ['8:00', '8:00', '12:00']);
  assert.deepEqual(seen((await lines({ typed: typed('Yard') }))[0]), ['8:00', '0:00', '8:00']);
  const shift = { shifts: [['s', 'Mall', eve, '14:00', '18:00', '1']], people: [['s', ANN]], records: [['a', 's', ANN, eve, utc(eve, 14), utc(eve, 18), '4', 'closed']] };
  assert.deepEqual(seen((await lines(shift))[0]), ['4:00', '2:00', '5:00']); // the eve counts from 16:00, like a Friday
  // Hours typed in at the site for that date win, and the two never add up.
  const days = [{ label: 'Independence Day', start: '2027-05-11 20:00', end: '2027-05-12 12:00', multiplier: 2 }];
  assert.deepEqual(seen((await lines({ ...shift, mall: REST({ days }) }))[0]), ['4:00', '0:00', '4:00']);
  assert.deepEqual(seen((await lines({ typed: typed('Mall'), mall: REST({ days }) }))[0]), ['8:00', '4:00', '12:00']);
  assert.deepEqual(seen((await lines({ ...shift, shifts: [['s', 'Mall', eve, '14:00', '18:00', '1', 'off']] }))[0]), ['4:00', '0:00', '4:00']);
});

test('Shabbat and holidays are counted apart, and a shift can decide each for itself', async () => {
  const eve = '2027-05-11'; // the eve of Independence Day counts from 16:00
  const count = async (date: string, mall: object, premium = '') => seen((await lines({
    mall: REST(mall), shifts: [['s', 'Mall', date, '14:00', '18:00', '1', premium]], people: [['s', ANN]], records: [['a', 's', ANN, date, utc(date, 14), utc(date, 18), '4', 'closed']],
  }))[0])[1];
  const friday = '2027-05-07', shabbat = { shabbat: true, holidays: false }, holidays = { shabbat: false, holidays: true };
  assert.deepEqual([await count(friday, shabbat), await count(eve, shabbat)], ['2:00', '0:00']);
  assert.deepEqual([await count(friday, holidays), await count(eve, holidays)], ['0:00', '2:00']);
  assert.deepEqual([await count(friday, holidays, 'shabbat:on'), await count(eve, shabbat, 'holidays:on')], ['2:00', '2:00']);
  assert.deepEqual([await count(friday, shabbat, 'shabbat:off'), await count(eve, holidays, 'holidays:off')], ['0:00', '0:00']);
});

const busy: Rows = {
  shifts: [
    ['fri', 'Mall', '2027-05-07', '14:00', '22:00', '2'], ['mon', 'Yard', '2027-05-10', '08:00', '16:00', '1'], ['ind', 'Mall', '2027-05-12', '08:00', '16:00', '1'],
    ['gap', 'Yard', '2027-05-13', '08:00', '16:00', '2'], ['noout', 'Yard', '2027-05-14', '08:00', '16:00', '1'],
  ],
  people: [['fri', ANN], ['fri', BOB, '70'], ['mon', ANN], ['ind', BOB], ['gap', ANN], ['noout', BOB]],
  records: [
    ['1', 'fri', ANN, '2027-05-07', utc('2027-05-07', 13, 41), utc('2027-05-07', 22, 7), '8', 'closed'], ['2', 'fri', BOB, '2027-05-07', utc('2027-05-07', 14, 22), utc('2027-05-07', 21, 58), '8', 'closed'],
    ['3', 'mon', ANN, '2027-05-10', utc('2027-05-10', 8), utc('2027-05-10', 16), '6.5', 'corrected'], ['4', 'noout', BOB, '2027-05-14', utc('2027-05-14', 8, 3), '', '', 'open'],
  ],
  typed: [['t1', BOB, '2027-05-12', 'Mall', '08:00', '15:00', '7'], ['t2', ANN, '2027-05-10', 'Mall', '15:00', '19:30', '4.5']],
};

test('the same choices give the same hours on Approve, by guard and by site', async () => {
  const gw = world(busy);
  for (const count of [COUNT_DEFAULT, { mode: 'both', round: 10, early: false }, { mode: 'actual', round: 30, early: true }, { mode: 'planned', round: 0, early: false }] as CountOptions[]) {
    const pay = await loadPay(gw, '2027-05', TZ, count, NOW), ask = { from: '2027-05-01', to: '2027-05-19', count };
    const guards = await Promise.all(pay.people.map((p) => loadReport(gw, { ...ask, phone: p.phone }, TZ, NOW)));
    const sites = await Promise.all(['Mall', 'Yard'].map((site) => loadReport(gw, { ...ask, site }, TZ, NOW)));
    const sum = (list: Array<{ total: number }>) => formatHM(list.reduce((t, x) => t + x.total, 0));
    assert.deepEqual(guards.map((g) => formatHM(g.total)), pay.people.map((p) => formatHM(p.hours)), describeCount(count));
    assert.equal(sum(sites), sum(pay.people.map((p) => ({ total: p.hours }))), describeCount(count));
    assert.equal(formatHM(sites.reduce((t, s) => t + s.uncovered, 0)), formatHM(pay.uncovered), describeCount(count));
  }
});

test('pay: hours, coefficients and rates add up by hand', async () => {
  const gw = world(busy), d = await loadPay(gw, '2027-05', TZ, COUNT_DEFAULT, NOW), of = (n: string) => d.people.find((p) => p.name === n)!;
  // Ann, 60 an hour: Friday 14:00–22:07 is 8:07, of it 6:07 at 150%; Monday 6.5 typed by a manager; typed 15:00–19:30 less the hour until 16:00.
  assert.deepEqual([formatHM(of('Ann').hours), formatHM(of('Ann').premium), formatHM(of('Ann').typed)], ['18:07', '6:07', '3:30']);
  assert.equal(of('Ann').money!.gross, Math.round((8 + 7 / 60 + (6 + 7 / 60) / 2 + 6.5 + 3.5) * 60 * 100) / 100);
  // Bob: Friday at his shift rate of 70, Independence Day typed by hand at the site rate of 40 and 150%.
  assert.equal(of('Bob').money!.gross, Math.round(((7.6 + (5 + 58 / 60) / 2) * 70 + 7 * 1.5 * 40) * 100) / 100);
  assert.deepEqual([d.fix.map((r) => r.state), d.clashes.map((r) => [r.name, formatHM(r.overlap)]), d.noHolidays], [['missing', 'noOut'], [['Ann', '1:00']], []]);
  const plan = await loadPay(gw, '2027-05', TZ, { mode: 'planned', round: 0, early: false }, NOW);
  assert.equal(formatHM(plan.uncovered), '16:00'); // two guards were planned on the 13th and nobody came

  assert.equal((await listInstances(gw, MAY)).length, 5);
  await deleteEntry(gw, 't2', '1');
  assert.equal(formatHM((await loadPay(gw, '2027-05', TZ, COUNT_DEFAULT, NOW)).people.find((p) => p.name === 'Ann')!.hours), '14:37');
});
