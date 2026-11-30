import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway, rowsToObjects } from '@scourage/sheets-helper';
import { createInvite, findWorkerByInviteCode, setInvitePassword, setOnboardingStep, normalizeTz } from './onboarding.ts';
import { addWorker, updateWorker } from './add-worker.ts';
import { authenticateWorker, findWorker } from './workers.ts';

const gw = () => createMemoryGateway({ Workers: [['phone', 'name', 'active', 'teudat_zeut']] });
const row = async (g: ReturnType<typeof gw>, phone: string) =>
  rowsToObjects(await g.readTab('Workers')).find((o) => o.phone === phone)!;

const editInput = {
  teudatZeut: '', name: 'Moshe', places: [], city: '', age: '', birthdate: '', transportation: '', hebrewLevel: '',
  payType: '', payAmount: '', schedule: '', gender: '', payStructure: '', payRate: '', active: true, admin: false, role: '',
};

test('normalizeTz drops spaces/dashes, uppercases passports, ignores leading zeros of numeric IDs', () => {
  assert.equal(normalizeTz(' 12-345 678 '), '12345678');
  assert.equal(normalizeTz('ab 12-34'), 'AB1234');
  assert.equal(normalizeTz('012345678'), normalizeTz('12345678'));
});

test('login matches when the leading zero was dropped on either side', async () => {
  const g = gw();
  const inv = await createInvite(g, { phone: '0500000077', name: 'Moshe' });
  await setInvitePassword(g, inv.ok ? inv.code : '', '12345678');
  assert.equal((await authenticateWorker(g, '0500000077', '012345678'))?.phone, '972500000077');
});

test('an ID with several leading zeros is still accepted', async () => {
  const g = gw();
  const inv = await createInvite(g, { phone: '0500000077', name: 'Moshe' });
  assert.equal((await setInvitePassword(g, inv.ok ? inv.code : '', '000000018')).ok, true);
  assert.equal((await authenticateWorker(g, '0500000077', '000000018'))?.phone, '972500000077');
});

test('two invites for the same phone at once create one row', async () => {
  const g = gw();
  const [a, b] = await Promise.all([
    createInvite(g, { phone: '0500000077', name: 'A' }),
    createInvite(g, { phone: '0500000077', name: 'A' }),
  ]);
  const rows = (await g.readTab('Workers')).slice(1).filter((r) => r[0] === '972500000077');
  assert.equal(rows.length, 1);
  assert.ok(a.ok && b.ok);
});

test('updateWorker: empty teudat zeut is refused once the worker has set one', async () => {
  const g = gw();
  const inv = await createInvite(g, { phone: '0500000077', name: 'Moshe' });
  await setInvitePassword(g, inv.ok ? inv.code : '', '12345678');
  const r = await updateWorker(g, '0500000077', editInput);
  assert.ok(!r.ok && r.errors.teudatZeut);
});

test('createInvite adds a not-onboarded worker with an 8-char code', async () => {
  const g = gw();
  const r = await createInvite(g, { phone: '+972 50-000-0077', name: 'Moshe' });
  assert.ok(r.ok && r.created);
  assert.match(r.ok ? r.code : '', /^[a-z0-9]{8}$/);
  const o = await row(g, '972500000077');
  assert.equal(o.active, 'yes');
  assert.equal(o.teudat_zeut, '');
  assert.equal(o.onboarding, 'invited');
  assert.equal(o.invite_code, r.ok ? r.code : '');
  assert.equal(o.name, 'Moshe');
});

test('createInvite again returns the same code; finished worker and bad phone are refused', async () => {
  const g = gw();
  const a = await createInvite(g, { phone: '0500000077', name: 'Moshe' });
  const b = await createInvite(g, { phone: '+972500000077', name: 'Moshe' });
  assert.ok(a.ok && b.ok);
  assert.equal(b.ok && b.code, a.ok && a.code);
  assert.equal(b.ok && b.created, false);
  await addWorker(g, { ...editInput, phone: '0500000088', teudatZeut: '111222333' } as any);
  assert.deepEqual(await createInvite(g, { phone: '0500000088', name: 'X' }), { ok: false, reason: 'already_worker' });
  assert.deepEqual(await createInvite(g, { phone: 'abc', name: 'X' }), { ok: false, reason: 'invalid_phone' });
});

test('setInvitePassword: case-insensitive code, digits only, once', async () => {
  const g = gw();
  const inv = await createInvite(g, { phone: '0500000077', name: 'Moshe' });
  const code = inv.ok ? inv.code : '';
  assert.equal((await findWorkerByInviteCode(g, code.toUpperCase()))?.phone, '972500000077');
  assert.equal(await authenticateWorker(g, '0500000077', ''), null);
  assert.deepEqual(await setInvitePassword(g, code, '12'), { ok: false, reason: 'invalid' });
  assert.deepEqual(await setInvitePassword(g, 'zzzzzzzz', '12345678'), { ok: false, reason: 'not_found' });
  assert.deepEqual(await setInvitePassword(g, code.toUpperCase(), '12-345 678'), { ok: true, phone: '972500000077' });
  const o = await row(g, '972500000077');
  assert.equal(o.teudat_zeut, '12345678');
  assert.equal(o.onboarding, 'password');
  assert.deepEqual(await setInvitePassword(g, code, '99999999'), { ok: false, reason: 'already_set' });
  assert.equal((await authenticateWorker(g, '0500000077', '12 345 678'))?.phone, '972500000077');
});

test('setOnboardingStep moves the step and sets the name', async () => {
  const g = gw();
  await createInvite(g, { phone: '0500000077', name: 'Ester guess' });
  assert.equal(await setOnboardingStep(g, '0500000077', 'profile_done', { name: 'Моше Коэн' }), true);
  let w = await findWorker(g, '0500000077');
  assert.equal(w?.onboarding, 'profile_done');
  assert.equal(w?.name, 'Моше Коэн');
  await setOnboardingStep(g, '0500000077', '');
  w = await findWorker(g, '0500000077');
  assert.equal(w?.onboarding, '');
  assert.equal(w?.name, 'Моше Коэн');
  assert.equal(await setOnboardingStep(g, '0599999999', ''), false);
});

test('updateWorker: empty teudat zeut allowed only while onboarding, and keeps onboarding fields', async () => {
  const g = gw();
  const inv = await createInvite(g, { phone: '0500000077', name: 'Moshe' });
  const r = await updateWorker(g, '0500000077', { ...editInput, places: ['Azrieli'] });
  assert.deepEqual(r, { ok: true });
  const o = await row(g, '972500000077');
  assert.equal(o.onboarding, 'invited');
  assert.equal(o.invite_code, inv.ok ? inv.code : '');
  await setOnboardingStep(g, '0500000077', '');
  const r2 = await updateWorker(g, '0500000077', editInput);
  assert.equal(r2.ok, false);
  assert.ok(!r2.ok && r2.errors.teudatZeut);
});
