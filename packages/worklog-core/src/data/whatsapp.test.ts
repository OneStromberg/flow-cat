import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { setWaListen, listWaListen, setWaMatched, addListenedPerson, getWaStatus, saveWaStatus, waAlertDue, setWaNote, setWaGroup, listWaGroups, removeWaGroup } from './whatsapp.ts';
import { findWorker } from './workers.ts';
import { updateWorker } from './add-worker.ts';

const gw = () => createMemoryGateway({
  Workers: [
    ['phone', 'name', 'active', 'teudat_zeut', 'role'],
    ['972500000001', 'Анна', 'yes', '111111111', 'worker'],
    ['972500000002', 'Борис', 'yes', '222222222', 'manager'],
  ],
});

test('setWaListen turns listening on and off and records who', async () => {
  const g = gw();
  assert.equal(await setWaListen(g, '050-000-0001', true, 'Рома'), true);
  const [p] = await listWaListen(g);
  assert.equal(p.phone, '972500000001');
  assert.equal(p.name, 'Анна');
  assert.equal(p.role, 'worker');
  assert.equal(p.by, 'Рома');
  assert.ok(p.at);
  await setWaListen(g, '0500000001', false, 'Рома');
  assert.deepEqual(await listWaListen(g), []);
  assert.equal(await setWaListen(g, '0509999999', true, 'Рома'), false);
});

test('addListenedPerson creates a manager for a new number and listens', async () => {
  const g = gw();
  const r = await addListenedPerson(g, { phone: '+972 50 000 0077', name: 'Прораб Ави', role: 'manager' }, 'Рома');
  assert.deepEqual(r, { ok: true, phone: '972500000077', created: true });
  const w = await findWorker(g, '0500000077');
  assert.equal(w?.role, 'manager');
  assert.equal(w?.onboarding, 'invited');
  assert.equal((await listWaListen(g)).find((x) => x.phone === '972500000077')?.role, 'manager');
});

test('addListenedPerson reuses an existing worker', async () => {
  const g = gw();
  const r = await addListenedPerson(g, { phone: '0500000002', name: 'X', role: 'worker' }, 'Рома');
  assert.deepEqual(r, { ok: true, phone: '972500000002', created: false });
  assert.equal((await findWorker(g, '0500000002'))?.role, 'manager');
  assert.equal((await findWorker(g, '0500000002'))?.name, 'Борис');
  assert.deepEqual(await addListenedPerson(g, { phone: '12', name: 'x', role: 'worker' }, 'Рома'), { ok: false, reason: 'invalid_phone' });
});

test('state saves matched results', async () => {
  const g = gw();
  await setWaListen(g, '0500000001', true, 'Рома');
  assert.equal((await listWaListen(g))[0].matched, '');
  await setWaMatched(g, { '+972 50-000-0001': false, '0509999999': true });
  assert.equal((await listWaListen(g))[0].matched, 'no');
  await setWaMatched(g, { '972500000001': true });
  assert.equal((await listWaListen(g))[0].matched, 'yes');
});

test('updateWorker keeps wa columns', async () => {
  const g = gw();
  await setWaListen(g, '0500000001', true, 'Рома');
  const r = await updateWorker(g, '972500000001', {
    name: 'Анна К', teudatZeut: '111111111', places: [], active: true, admin: false, age: '', birthdate: '', city: '',
    transportation: '', hebrewLevel: '', payType: '', payAmount: '', schedule: '', gender: '', payStructure: '', payRate: '', role: 'worker',
  });
  assert.ok(r.ok, JSON.stringify(r));
  const [p] = await listWaListen(g);
  assert.equal(p.name, 'Анна К');
});

test('status round-trips and waAlertDue follows 10 min / 6 h rules', async () => {
  const g = gw();
  assert.equal((await getWaStatus(g)).state, '');
  await saveWaStatus(g, { state: 'qr', qr: 'abc', updatedAt: '2026-12-02T10:00:00Z' });
  await saveWaStatus(g, { alertedAt: '2026-12-02T09:00:00Z' });
  const got = await getWaStatus(g);
  assert.equal(got.state, 'qr'); assert.equal(got.qr, 'abc'); assert.equal(got.updatedAt, '2026-12-02T10:00:00Z'); assert.equal(got.alertedAt, '2026-12-02T09:00:00Z');
  assert.ok(got.since, 'since set when the state first appears');
  const since = got.since;
  await saveWaStatus(g, { state: 'qr', updatedAt: '2026-12-02T10:01:00Z' });
  assert.equal((await getWaStatus(g)).since, since, 'same state keeps since');
  await saveWaStatus(g, { state: 'connected', updatedAt: '2026-12-02T10:02:00Z' });
  assert.notEqual((await getWaStatus(g)).since, since, 'state change resets since');

  const now = Date.parse('2026-12-02T12:00:00Z');
  const min = (m: number) => new Date(now - m * 60_000).toISOString();
  const s = (state: string, updated: string, alerted = '', since = updated) => ({ state, qr: '', updatedAt: updated, alertedAt: alerted, since }) as Parameters<typeof waAlertDue>[0];
  assert.equal(waAlertDue(s('', ''), now), false);
  assert.equal(waAlertDue(s('connected', min(2)), now), false);
  assert.equal(waAlertDue(s('connected', min(12)), now), true);
  assert.equal(waAlertDue(s('qr', min(12)), now), true);
  assert.equal(waAlertDue(s('qr', min(12), min(60)), now), false);
  assert.equal(waAlertDue(s('qr', min(12), min(7 * 60)), now), true);
  assert.equal(waAlertDue(s('qr', min(1), '', min(15)), now), true, 'QR waiting 15 min while reporting every minute');
  assert.equal(waAlertDue(s('connected', min(1), '', min(600)), now), false);
});

test('Roma\'s note on what to expect from the person is stored and listed', async () => {
  const g = gw();
  await addListenedPerson(g, { phone: '0500000001', name: '', role: 'worker', note: 'Отчитывается о смене в Азриэли, присылает фото журнала' }, 'Рома');
  assert.equal((await listWaListen(g))[0].note, 'Отчитывается о смене в Азриэли, присылает фото журнала');
  assert.equal(await setWaNote(g, '0500000001', 'Только больничные и отказы'), true);
  assert.equal((await listWaListen(g))[0].note, 'Только больничные и отказы');
  await setWaListen(g, '0500000001', false, 'Рома');
  await setWaListen(g, '0500000001', true, 'Рома');
  assert.equal((await listWaListen(g))[0].note, 'Только больничные и отказы', 'turning off and on keeps the note');
  assert.equal(await setWaNote(g, '0509999999', 'x'), false);
});

test('reconnecting clears the alarm mark, so a second outage alarms again', async () => {
  const g = gw();
  await saveWaStatus(g, { state: 'disconnected', updatedAt: '2026-12-02T10:00:00Z' });
  await saveWaStatus(g, { alertedAt: '2026-12-02T10:15:00Z' });
  await saveWaStatus(g, { state: 'connected', updatedAt: '2026-12-02T10:30:00Z' });
  assert.equal((await getWaStatus(g)).alertedAt, '');
  await saveWaStatus(g, { state: 'connected', updatedAt: '2026-12-02T10:31:00Z' });
  await saveWaStatus(g, { alertedAt: '2026-12-02T12:20:00Z' });
  await saveWaStatus(g, { state: 'connected', updatedAt: '2026-12-02T12:21:00Z' });
  assert.equal((await getWaStatus(g)).alertedAt, '2026-12-02T12:20:00Z', 'only a state change to connected clears it');
});

test('groups: pick, edit note, remove (row blanked), pick again', async () => {
  const g = gw();
  assert.equal(await setWaGroup(g, { jid: '120363@g.us', name: 'Объект', note: 'Смены' }, 'Рома'), true);
  assert.equal(await setWaGroup(g, { jid: 'bad', name: 'x', note: 'y' }, 'Рома'), false);
  await setWaGroup(g, { jid: '120363@g.us', name: 'Объект', note: 'Смены и поломки' }, 'Рома');
  const [x] = await listWaGroups(g);
  assert.deepEqual({ ...x, at: '' }, { jid: '120363@g.us', name: 'Объект', note: 'Смены и поломки', by: 'Рома', at: '' });
  assert.equal(await removeWaGroup(g, '120363@g.us'), true);
  assert.deepEqual(await listWaGroups(g), []);
  assert.equal((await g.readTab('WaGroups')).length, 2, 'row blanked, not deleted');
  assert.equal(await removeWaGroup(g, '120363@g.us'), false);
  await setWaGroup(g, { jid: '120363@g.us', name: 'Объект', note: 'снова' }, 'Рома');
  assert.equal((await listWaGroups(g)).length, 1);
});

test('status keeps only the latest group list', async () => {
  const g = gw();
  await saveWaStatus(g, { state: 'connected', updatedAt: '2026-12-02T10:00:00Z', groups: [{ jid: '1@g.us', name: 'A' }] });
  await saveWaStatus(g, { state: 'connected', updatedAt: '2026-12-02T10:01:00Z', groups: [{ jid: '2@g.us', name: 'B' }] });
  assert.deepEqual((await getWaStatus(g)).groups, [{ jid: '2@g.us', name: 'B' }]);
  await saveWaStatus(g, { state: 'connected', updatedAt: '2026-12-02T10:02:00Z' });
  assert.deepEqual((await getWaStatus(g)).groups, [{ jid: '2@g.us', name: 'B' }], 'kept when not reported');
});
