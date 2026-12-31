import { test } from 'node:test';
import assert from 'node:assert/strict';
import { countsNight, isNightSetting, nightOvertime } from './night-shift.ts';
import { localWallClockToUTC } from '../time/dates.ts';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { addPlace, listPlaces, updatePlace } from './places.ts';
import { applyTemplatePremium, generateInstances, listInstances, updateInstance } from './shift-instances.ts';
import { addTemplate, copyTemplate, listTemplates, updateTemplate } from './shift-templates.ts';

const TZ = 'Asia/Jerusalem';
const next = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86400000).toISOString().slice(0, 10);
/** Overtime of a shift that starts on `date`; an end at or before the start is on the next day. */
const overtime = (start: string, end: string, date = '2026-12-14') =>
  nightOvertime(Date.parse(localWallClockToUTC(date, start, TZ)), Date.parse(localWallClockToUTC(end <= start ? next(date) : date, end, TZ)), TZ);

test('a shift with at least two hours between 22:00 and 6:00 is a night shift: seven hours, the rest is overtime', () => {
  assert.equal(overtime('23:00', '07:00'), 1);
  assert.equal(overtime('19:00', '07:00'), 5);
  assert.equal(overtime('22:00', '06:00'), 1);
  assert.equal(overtime('23:00', '06:00'), 0, 'exactly the norm');
  assert.equal(overtime('00:00', '05:00'), 0, 'shorter than the norm');
  assert.equal(overtime('15:00', '00:00'), 2, 'exactly two hours after 22:00');
  assert.equal(overtime('04:00', '12:00'), 1, 'exactly two hours before 6:00');
});

test('less than two hours of night is not a night shift, however long the shift is', () => {
  assert.equal(overtime('15:00', '23:00'), undefined);
  assert.equal(overtime('08:00', '23:59'), undefined);
  assert.equal(overtime('04:01', '16:00'), undefined);
  assert.equal(overtime('08:00', '20:00'), undefined);
});

test('the two hours are added up over both nights of a long shift', () => {
  assert.equal(overtime('05:00', '23:00'), 11);
  assert.equal(overtime('22:00', '22:00'), 17, 'a whole day');
});

test('the clocks change: the hours are the real ones', () => {
  const real = (start: string, end: string) => nightOvertime(Date.parse(start), Date.parse(end), TZ);
  assert.equal(real('2026-03-26T23:00:00+02:00', '2026-03-27T07:00:00+03:00'), 0, 'the night is an hour shorter');
  assert.equal(real('2026-10-24T23:00:00+03:00', '2026-10-25T07:00:00+02:00'), 2, 'the night is an hour longer');
});

test('unreadable or reversed times are not a night shift', () => {
  assert.equal(nightOvertime(NaN, 5, TZ), undefined);
  assert.equal(nightOvertime(5, 5, TZ), undefined);
});

test("a shift's own setting wins over the place; without one the place decides, and a place counts nothing until its box is on", () => {
  assert.equal(countsNight(undefined, undefined), false);
  assert.equal(countsNight('', { countNight: true }), true);
  assert.equal(countsNight('', { countNight: false }), false);
  assert.equal(countsNight('off', { countNight: true }), false);
  assert.equal(countsNight('on', { countNight: false }), true);
  assert.equal(countsNight('rubbish', { countNight: true }), true, 'unreadable follows the place');
  assert.deepEqual(['', 'on', 'off', 'yes'].map(isNightSetting), [true, true, true, false]);
});

const INSTANCES = ['id', 'template_id', 'location', 'date', 'start', 'end', 'headcount', 'status', 'generated_at', 'premium'];
const december = { from: '2026-12-01', to: '2026-12-31' };

test('a place: off until the box is ticked, and a form without the box leaves it as it is', async () => {
  const g = createMemoryGateway({ Places: [['place_name', 'active', 'lat', 'lng'], ['Old site', 'yes', '32', '34']] });
  const input = { name: 'Old site', lat: '32', lng: '34', placeId: '', address: '', client: '', geofenceRadiusM: '100', contact: '', baseRate: '', requiredAttributes: '', notes: '', graceMins: '' };
  const counted = async () => Object.fromEntries((await listPlaces(g)).map((p) => [p.name, p.countNight]));
  assert.deepEqual(await counted(), { 'Old site': false }, 'an old sheet has no such column');
  assert.equal((await updatePlace(g, 'Old site', { ...input, countNight: true })).ok, true);
  assert.equal((await updatePlace(g, 'Old site', { ...input, notes: 'edited by a manager' })).ok, true);
  assert.equal((await addPlace(g, { ...input, name: 'New site' })).ok, true);
  assert.deepEqual(await counted(), { 'Old site': true, 'New site': false });
  assert.equal((await updatePlace(g, 'Old site', { ...input, countNight: false })).ok, true);
  assert.equal((await counted())['Old site'], false);
});

test('a shift: the value is saved on an old sheet too, next to the Shabbat value; a bad one is refused', async () => {
  const g = createMemoryGateway({ ShiftInstances: [INSTANCES, ['i1', '', 'Site A', '2026-12-14', '23:00', '07:00', '1', 'scheduled', '', 'off']] });
  const read = async () => { const [i] = await listInstances(g, december); return [i.night, i.premium, i.start]; };
  assert.deepEqual(await read(), ['', 'off', '23:00']);
  assert.equal((await updateInstance(g, 'i1', { night: 'on' })).ok, true);
  assert.equal((await updateInstance(g, 'i1', { start: '22:00' })).ok, true);
  assert.deepEqual(await read(), ['on', 'off', '22:00']);
  assert.equal((await updateInstance(g, 'i1', { night: 'maybe' })).ok, false);
  assert.deepEqual(await read(), ['on', 'off', '22:00']);
});

test("a template passes its default to new shifts and, when asked, to future ones; the Shabbat values stay; a manager's edit and a copy keep it", async () => {
  const g = createMemoryGateway({ ShiftInstances: [INSTANCES] });
  const input = { location: 'Site A', label: 'Night', days: ['Wed'], start: '23:00', end: '07:00', headcount: '1', validFrom: '', validTo: '', rate: '', instructions: '' };
  const added = await addTemplate(g, { ...input, premium: 'off' });
  const id = added.ok ? added.id : '';
  await generateInstances(g, '2026-12-14');
  const nights = async () => (await listInstances(g, december)).map((i) => [i.date, i.night, i.premium]);
  const made = await nights();
  assert.ok(made.length >= 2 && made.every(([, night, premium]) => night === '' && premium === 'off'));

  await updateInstance(g, (await listInstances(g, december))[0].id, { premium: 'on:2' });
  assert.equal((await updateTemplate(g, id, { ...input, night: 'on' })).ok, true);
  assert.deepEqual(await applyTemplatePremium(g, id, '2026-12-01', 'night'), { ok: true, updated: made.length + (await listInstances(g, { from: '2027-01-01', to: '2027-12-31' })).length });
  assert.deepEqual(await nights(), made.map(([date], i) => [date, 'on', i === 0 ? 'on:2' : 'off']), 'only the night value changed');

  assert.equal((await updateTemplate(g, id, { ...input, label: 'Night 2' })).ok, true);
  assert.equal((await copyTemplate(g, id, { location: 'Site B', carryAssignments: false })).ok, true);
  assert.deepEqual((await listTemplates(g)).map((t) => [t.location, t.night, t.premium]), [['Site A', 'on', 'off'], ['Site B', 'on', 'off']]);
  assert.equal((await updateTemplate(g, id, { ...input, night: 'maybe' })).ok, false);
});
