import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { setWaListen, setWaNote, getWaStatus, saveWaStatus, listWaListen, setWaGroup } from '@scourage/worklog-core';
import { handleWaState, checkWaHeartbeat, WA_ALERT_TEXT, parseWaStateBody } from './wa-state';

const gw = () => createMemoryGateway({
  Workers: [
    ['phone', 'name', 'active', 'teudat_zeut', 'role'],
    ['972500000001', 'Анна', 'yes', '1', 'worker'],
    ['972500000002', 'Борис', 'yes', '2', 'manager'],
    ['972500000003', 'Вера', 'yes', '3', 'worker'],
  ],
});

test('state saves status and returns the listen list', async () => {
  const g = gw();
  await setWaListen(g, '0500000001', true, 'Рома');
  await setWaListen(g, '0500000002', true, 'Рома');
  await setWaNote(g, '0500000002', 'Менеджер объекта: жалобы и изменения смен');
  const r = await handleWaState(g, { state: 'connected', matched: { '972500000001': true, '972500000002': false } });
  assert.deepEqual(r.listen, [
    { phone: '972500000001', name: 'Анна', role: 'worker', note: '' },
    { phone: '972500000002', name: 'Борис', role: 'manager', note: 'Менеджер объекта: жалобы и изменения смен' },
  ]);
  assert.equal((await getWaStatus(g)).state, 'connected');
  assert.ok((await getWaStatus(g)).updatedAt);
  assert.deepEqual((await listWaListen(g)).map((p) => p.matched), ['yes', 'no']);
});

test('qr text kept only in qr state', async () => {
  const g = gw();
  await handleWaState(g, { state: 'qr', qr: '2@abc' });
  assert.equal((await getWaStatus(g)).qr, '2@abc');
  await handleWaState(g, { state: 'connected', qr: '2@abc' });
  assert.equal((await getWaStatus(g)).qr, '');
});

test('heartbeat posts once, then waits 6 h', async () => {
  const g = gw();
  await saveWaStatus(g, { state: 'connected', updatedAt: '2026-12-02T10:00:00Z' });
  const sent: string[] = [];
  const post = async (t: string) => { sent.push(t); };
  const now = Date.parse('2026-12-02T10:30:00Z');
  assert.equal(await checkWaHeartbeat(g, now, post), true);
  assert.equal(await checkWaHeartbeat(g, now, post), false);
  assert.deepEqual(sent, [WA_ALERT_TEXT]);
  assert.equal(WA_ALERT_TEXT, '⚠️ WhatsApp отключён — откройте FlowCat → WhatsApp и отсканируйте QR');
  assert.equal(await checkWaHeartbeat(gw(), now, post), false, 'never set up → silent');
});

test('state stores the reported group list and returns picked groups', async () => {
  const g = gw();
  await setWaGroup(g, { jid: '1@g.us', name: 'Объект', note: 'Смены' }, 'Рома');
  const body = parseWaStateBody({ state: 'connected', groups: [{ jid: '1@g.us', name: 'Объект' }, { jid: '2@g.us', name: 'Семья' }, { jid: 'x@s.whatsapp.net', name: 'нет' }, { jid: 3 }] })!;
  assert.deepEqual(body.groups, [{ jid: '1@g.us', name: 'Объект' }, { jid: '2@g.us', name: 'Семья' }]);
  const r = await handleWaState(g, body);
  assert.deepEqual(r.groups, [{ jid: '1@g.us', name: 'Объект', note: 'Смены' }]);
  assert.equal((await getWaStatus(g)).groups.length, 2);
  assert.equal(parseWaStateBody({ state: 'connected' })!.groups, undefined, 'absent list is not an empty list');
});
