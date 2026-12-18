import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { addWorker, updateWorker, setWorkerPhone, setWorkerLang, updateWorkerProfile } from './add-worker.ts';
import { findWorker, listWorkers } from './workers.ts';

const base = {
  phone: '+1 555-222-0000', teudatZeut: '987654321', name: 'New Guy',
  places: ['Warehouse'], city: 'Eilat', age: '30',
  transportation: 'car', hebrewLevel: 'speaks_good', payType: 'full', payAmount: '', schedule: 'days', gender: '',
  payStructure: '', payRate: '', birthdate: '', role: '',
};

function baseInput(overrides: Partial<typeof base> = {}) {
  return { ...base, ...overrides };
}

test('adds a valid worker (header-aligned row, active=yes)', async () => {
  const g = createMemoryGateway({ Workers: [['phone', 'name', 'active']] });
  const r = await addWorker(g, base);
  assert.deepEqual(r, { ok: true });
  const rows = g.dump().Workers;
  const header = rows[0];
  const row = rows[1];
  const get = (k: string) => row[header.indexOf(k)];
  assert.equal(get('phone'), '15552220000');
  assert.equal(get('name'), 'New Guy');
  assert.equal(get('active'), 'yes');
  assert.equal(get('teudat_zeut'), '987654321');
  assert.equal(get('transportation'), 'car');
  assert.equal(get('schedule'), 'days');
});

test('flags required-missing, bad enum, non-numeric age', async () => {
  const g = createMemoryGateway({ Workers: [['phone', 'name']] });
  const r = await addWorker(g, { ...base, phone: '', name: '', transportation: 'plane', age: 'old' });
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.ok(r.errors.phone && r.errors.name && r.errors.transportation && r.errors.age);
  }
});

test('requires pay_amount only when pay_type=amount', async () => {
  const g = createMemoryGateway({ Workers: [['phone', 'name']] });
  const bad = await addWorker(g, { ...base, payType: 'amount', payAmount: '' });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.ok(bad.errors.payAmount);
  const ok = await addWorker(g, { ...base, phone: '15553330000', payType: 'amount', payAmount: '5000' });
  assert.deepEqual(ok, { ok: true });
});

test('rejects a duplicate phone', async () => {
  const g = createMemoryGateway({ Workers: [['phone', 'name'], ['15552220000', 'Existing']] });
  const r = await addWorker(g, base); // base phone normalizes to 15552220000
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.errors.phone, /already exists/);
});

test('updateWorker edits an existing worker by phone (incl pay structure)', async () => {
  const g = createMemoryGateway({ Workers: [
    ['phone','name','places','active','teudat_zeut','admin','pay_structure','pay_rate'],
    ['972501234567','Ilya','Lod','yes','9','','monthly','37'],
  ]});
  const r = await updateWorker(g, '0501234567', {
    teudatZeut:'9', name:'Ilya', places:['Lod'], city:'', age:'', birthdate:'', transportation:'', hebrewLevel:'',
    payType:'', payAmount:'', schedule:'', gender:'', payStructure:'hourly', payRate:'37', active:true, admin:false, role:'',
  });
  assert.equal(r.ok, true);
  const w = await findWorker(g, '972501234567');
  assert.equal(w?.payStructure, 'hourly'); assert.equal(w?.payRate, '37'); assert.equal(w?.active, true);
  const miss = await updateWorker(g, '10000000000', { /* ...same shape... */ } as any);
  assert.equal(miss.ok, false);
});

test('setWorkerPhone repairs a blank-phone worker matched by token; rejects unknown token + collision', async () => {
  const g = createMemoryGateway({
    Workers: [
      ['phone', 'name', 'token'],
      ['', 'Roma', 'tk1'],
      ['972509999999', 'Other', 'tk2'],
    ],
  });
  // Repair blank phone on tk1
  const r = await setWorkerPhone(g, 'tk1', '0501234567');
  assert.deepEqual(r, { ok: true });
  const w = (await listWorkers(g)).find((x) => x.token === 'tk1');
  assert.equal(w?.phone, '972501234567'); // normalizePhone('0501234567') → '972501234567'
  // Unknown token
  assert.equal((await setWorkerPhone(g, 'nope', '0501234567')).ok, false);
  // Collision: '0509999999' normalizes to '972509999999' which is already tk2's phone
  assert.equal((await setWorkerPhone(g, 'tk1', '0509999999')).ok, false);
});

test('addWorker accepts a valid gender and rejects an invalid one', async () => {
  const g = createMemoryGateway({ Workers: [['phone','name','places','active']] });
  const ok = await addWorker(g, { phone: '15551112222', teudatZeut: '1', name: 'A', places: [], city: '', age: '', transportation: '', hebrewLevel: '', payType: '', payAmount: '', schedule: '', gender: 'male', payStructure: '', payRate: '', birthdate: '', role: '' });
  assert.deepEqual(ok, { ok: true });
  const bad = await addWorker(g, { phone: '15553334444', teudatZeut: '1', name: 'B', places: [], city: '', age: '', transportation: '', hebrewLevel: '', payType: '', payAmount: '', schedule: '', gender: 'zzz', payStructure: '', payRate: '', birthdate: '', role: '' });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.equal(bad.errors.gender, 'Invalid');
});

import { ageFromBirthdate } from './add-worker.ts';

test('ageFromBirthdate computes whole years and guards bad input', () => {
  const now = new Date('2026-07-17T00:00:00.000Z');
  assert.equal(ageFromBirthdate('2000-07-17', now), 26);
  assert.equal(ageFromBirthdate('2000-07-18', now), 25); // birthday tomorrow
  assert.equal(ageFromBirthdate('', now), null);
  assert.equal(ageFromBirthdate('not-a-date', now), null);
  assert.equal(ageFromBirthdate('2100-01-01', now), null); // future
});

test('addWorker persists birthdate into the Workers row', async () => {
  const g = createMemoryGateway({ Workers: [] });
  const r = await addWorker(g, { ...base, birthdate: '1990-01-15' });
  assert.equal(r.ok, true);
  const w = (await listWorkers(g)).find((x) => x.phone);
  assert.equal(w?.birthdate, '1990-01-15');
});

test('setWorkerLang persists a per-worker language (ru/en/he)', async () => {
  const g = createMemoryGateway({ Workers: [] });
  await addWorker(g, baseInput({ phone: '0501234567' }));
  await setWorkerLang(g, '972501234567', 'he');
  assert.equal((await listWorkers(g)).find((w) => w.phone === '972501234567')?.lang, 'he');
});

test('setWorkerLang supports ru and en too', async () => {
  const g = createMemoryGateway({ Workers: [] });
  await addWorker(g, baseInput({ phone: '0501234568' }));
  await setWorkerLang(g, '972501234568', 'en');
  assert.equal((await listWorkers(g)).find((w) => w.phone === '972501234568')?.lang, 'en');
  await setWorkerLang(g, '972501234568', 'ru');
  assert.equal((await listWorkers(g)).find((w) => w.phone === '972501234568')?.lang, 'ru');
});

test('ageFromBirthdate: leap-day birthday', () => {
  // Born on a leap day; evaluated exactly on the leap day 24 years later → full year counted
  assert.equal(ageFromBirthdate('2000-02-29', new Date('2024-02-29T00:00:00.000Z')), 24);
  // One day before the leap-day anniversary → birthday hasn't occurred yet this year
  assert.equal(ageFromBirthdate('2000-02-29', new Date('2024-02-28T00:00:00.000Z')), 23);
  // Evaluated in a non-leap year on Feb 28 (Feb 29 doesn't exist) → birthday not yet reached
  assert.equal(ageFromBirthdate('2000-02-29', new Date('2023-02-28T00:00:00.000Z')), 22);
  // Evaluated in a non-leap year on Mar 1 → birthday has passed (no Feb 29 that year)
  assert.equal(ageFromBirthdate('2000-02-29', new Date('2023-03-01T00:00:00.000Z')), 23);
});

test('ageFromBirthdate: exactly-today birthday counts the full year', () => {
  const now = new Date('2026-07-17T00:00:00.000Z');
  assert.equal(ageFromBirthdate('2026-07-17', now), 0); // born today → 0
  assert.equal(ageFromBirthdate('2000-07-17', now), 26); // birthday is today → full year counted, no off-by-one
});

test('ageFromBirthdate: empty string vs whitespace-only string both return null', () => {
  const now = new Date('2026-07-17T00:00:00.000Z');
  assert.equal(ageFromBirthdate('', now), null);
  assert.equal(ageFromBirthdate('   ', now), null);
  assert.equal(ageFromBirthdate('\t\n', now), null);
});

test('addWorker with birthdate derives and stores the age', async () => {
  const g = createMemoryGateway({ Workers: [] });
  const now = new Date('2026-07-17T00:00:00.000Z');
  const r = await addWorker(g, { ...base, birthdate: '1990-01-15' });
  assert.equal(r.ok, true);
  const w = (await listWorkers(g)).find((x) => x.phone);
  assert.equal(w?.birthdate, '1990-01-15');
  // Age should be derived from birthdate: 2026 - 1990 = 36, and we're past Jan 15, so 36
  assert.equal(w?.age, '36');
});

test('updateWorker with empty age + empty birthdate preserves existing age (no data loss)', async () => {
  const g = createMemoryGateway({ Workers: [
    ['phone', 'name', 'places', 'active', 'teudat_zeut', 'admin', 'age', 'birthdate'],
    ['972501234567', 'Legacy', 'Lod', 'yes', '9', '', '40', ''],
  ] });
  const r = await updateWorker(g, '0501234567', {
    teudatZeut: '9', name: 'Legacy', places: ['Lod'], city: '', age: '', birthdate: '',
    transportation: '', hebrewLevel: '', payType: '', payAmount: '', schedule: '', gender: '',
    payStructure: '', payRate: '', active: true, admin: false, role: '',
  });
  assert.equal(r.ok, true);
  const w = await findWorker(g, '972501234567');
  assert.equal(w?.age, '40', 'existing age should NOT be blanked when input age is empty and no birthdate');
});

test('updateWorker with birthdate derives and stores the age (overrides legacy age)', async () => {
  const g = createMemoryGateway({ Workers: [
    ['phone', 'name', 'places', 'active', 'teudat_zeut', 'admin', 'age', 'birthdate'],
    ['972501234567', 'Legacy', 'Lod', 'yes', '9', '', '40', ''],
  ] });
  const now = new Date('2026-07-17T00:00:00.000Z');
  const r = await updateWorker(g, '0501234567', {
    teudatZeut: '9', name: 'Legacy', places: ['Lod'], city: '', age: '', birthdate: '2000-01-15',
    transportation: '', hebrewLevel: '', payType: '', payAmount: '', schedule: '', gender: '',
    payStructure: '', payRate: '', active: true, admin: false, role: '',
  });
  assert.equal(r.ok, true);
  const w = await findWorker(g, '972501234567');
  assert.equal(w?.birthdate, '2000-01-15');
  // Age should be derived: 2026 - 2000 = 26, we're past Jan 15, so 26
  assert.equal(w?.age, '26', 'age should be derived from new birthdate');
});

test('addWorker persists role and derives admin from role=admin', async () => {
  const g = createMemoryGateway({ Workers: [] });
  await addWorker(g, baseInput({ phone:'0500000001', role:'manager' }));
  await addWorker(g, baseInput({ phone:'0500000002', role:'admin' }));
  const ws = await listWorkers(g);
  const mgr = ws.find((w) => w.phone === '972500000001');
  const adm = ws.find((w) => w.phone === '972500000002');
  assert.equal(mgr?.role, 'manager'); assert.equal(mgr?.admin, false);
  assert.equal(adm?.role, 'admin');   assert.equal(adm?.admin, true);
});

test('updateWorkerProfile: writes only profile columns; admin save keeps them and lang', async () => {
  const g = createMemoryGateway({ Workers: [['phone', 'name', 'teudat_zeut', 'pay_rate', 'lang'], ['972501111111', 'Ann', '123', '50', 'ru']] });
  const bad = await updateWorkerProfile(g, '0501111111', { city: 'Nowhere', transportation: 'jet', hebrewLevel: '', schedule: '', contactPhone: '12', workCities: ['X'] });
  assert.deepEqual(bad.ok ? [] : Object.keys(bad.errors).sort(), ['city', 'contactPhone', 'transportation', 'workCities']);
  const r = await updateWorkerProfile(g, '0501111111', { city: 'חיפה', transportation: 'car', hebrewLevel: 'mid', schedule: 'nights', contactPhone: '052-123-4567', workCities: ['חיפה', 'ירושלים', 'חיפה'] });
  assert.deepEqual(r, { ok: true });
  let w = await findWorker(g, '0501111111');
  assert.equal(w?.city, 'חיפה');
  assert.equal(w?.contactPhone, '972521234567');
  assert.deepEqual(w?.workCities, ['חיפה', 'ירושלים']);
  assert.equal(w?.payRate, '50');
  assert.equal(w?.teudatZeut, '123');

  await updateWorker(g, '0501111111', { ...base, teudatZeut: '123', name: 'Ann', city: 'חיפה', active: true, admin: false });
  w = await findWorker(g, '0501111111');
  assert.equal(w?.contactPhone, '972521234567');
  assert.deepEqual(w?.workCities, ['חיפה', 'ירושלים']);
  assert.equal(w?.lang, 'ru');
});

test('updateWorkerProfile: a city written with an older spelling is the same city and is saved in the listed spelling', async () => {
  const g = createMemoryGateway({ Workers: [['phone', 'name', 'teudat_zeut', 'lang'], ['972501111111', 'Ann', '123', 'ru']] });
  const r = await updateWorkerProfile(g, '0501111111', {
    city: 'קרית גת', transportation: 'car', hebrewLevel: 'mid', schedule: 'nights', contactPhone: '', workCities: ['קרית גת', 'קריית גת', 'חיפה'],
  });
  assert.deepEqual(r, { ok: true });
  const w = await findWorker(g, '0501111111');
  assert.equal(w?.city, 'קריית גת');
  assert.deepEqual(w?.workCities, ['קריית גת', 'חיפה'], 'the same city twice becomes one');
  const bad = await updateWorkerProfile(g, '0501111111', { city: 'Atlantis', transportation: 'car', hebrewLevel: 'mid', schedule: 'nights', contactPhone: '', workCities: [] });
  assert.equal(bad.ok, false, 'a name that is not a locality is still refused');
});

test('setHoursApprovedUntil + hoursApproved: hours up to the date are locked', async () => {
  const { hoursApproved } = await import('./workers.ts');
  const { setHoursApprovedUntil } = await import('./add-worker.ts');
  const g = createMemoryGateway({ Workers: [['phone', 'name'], ['972501111111', 'Ann']] });
  assert.equal(await setHoursApprovedUntil(g, '0501111111', 'not-a-date'), false);
  assert.equal(await setHoursApprovedUntil(g, '0501111111', '2026-11-15'), true);
  const w = await findWorker(g, '0501111111');
  assert.equal(w?.hoursApprovedUntil, '2026-11-15');
  assert.equal(hoursApproved('2026-11-15', w!), true);
  assert.equal(hoursApproved('2026-11-16', w!), false);
  assert.equal(hoursApproved('', w!), false);
  assert.equal(hoursApproved('2026-01-01', { hoursApprovedUntil: '' }), false);
});
