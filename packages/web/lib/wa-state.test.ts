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

test('connected + sending on: outbox and presence checks go out; not connected: nothing', async () => {
  const { setWaSend, queueWa } = await import('@scourage/worklog-core');
  const g = gw();
  await setWaSend(g, true, 'Рома');
  await queueWa(g, { phone: '0500000001', text: 'Привет', cardId: 'c1' });
  const r = await handleWaState(g, { state: 'connected' }, async () => {});
  assert.deepEqual(r.outbox.map((o) => [o.phone, o.text, o.name]), [['972500000001', 'Привет', 'Анна']]);
  assert.deepEqual(r.check, ['972500000001', '972500000002', '972500000003']);
  const q = await handleWaState(g, { state: 'qr', qr: 'x' }, async () => {});
  assert.deepEqual([q.outbox, q.check], [[], []]);
});

test('send results settle the outbox and tell the group once', async () => {
  const { setWaSend, queueWa } = await import('@scourage/worklog-core');
  const g = gw();
  await setWaSend(g, true, 'Рома');
  const a = await queueWa(g, { phone: '0500000001', text: 'A', cardId: 'c1' });
  const b = await queueWa(g, { phone: '0500000003', text: 'B', cardId: 'c1' });
  assert.ok(a.ok && b.ok);
  const posts: string[] = [];
  const post = async (t: string) => { posts.push(t); };
  const r = await handleWaState(g, { state: 'connected', sent: { [a.id]: 'ok', [b.id]: 'not_on_whatsapp', zzz: 'ok' } }, post);
  assert.deepEqual(r.outbox, []);
  assert.equal(posts.length, 1);
  assert.match(posts[0], /WhatsApp отправлен: .*Анна/);
  assert.match(posts[0], /не ушёл .*Вера.*нет WhatsApp.*\+972500000003/s);
  await handleWaState(g, { state: 'connected', sent: { [a.id]: 'ok' } }, post);
  assert.equal(posts.length, 1, 'already settled → no second post');
});

test('parse keeps sent results, bounded', () => {
  const sent = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`id${i}`, i ? 'x'.repeat(300) : 'ok']));
  const p = parseWaStateBody({ state: 'connected', sent: { ...sent, bad: 5 } })!;
  assert.equal(Object.keys(p.sent!).length, 20);
  assert.equal(p.sent!.id0, 'ok');
  assert.equal(p.sent!.id1.length, 200);
});

test('heartbeat says whether sending is on; stale messages are reported; a message is handed out only once', async () => {
  const { setWaSend, queueWa } = await import('@scourage/worklog-core');
  const g = gw();
  await setWaSend(g, true, 'Рома');
  await queueWa(g, { phone: '0500000001', text: 'old', cardId: 'c' }, Date.now() - 31 * 60_000);
  await queueWa(g, { phone: '0500000003', text: 'new', cardId: 'c' });
  const posts: string[] = [];
  const r = await handleWaState(g, { state: 'connected' }, async (t) => { posts.push(t); });
  assert.equal(r.send_on, true);
  assert.deepEqual(r.outbox.map((o) => o.text), ['new']);
  assert.match(posts.join(), /не ушёл .*Анна.*не отправлено вовремя/s);
  assert.deepEqual((await handleWaState(g, { state: 'connected' }, async () => {})).outbox, []);
  await setWaSend(g, false, 'Рома');
  assert.equal((await handleWaState(g, { state: 'connected' }, async () => {})).send_on, false);
});

test('a settle that fails partway still tells the group what was settled, and the retry reports the rest', async () => {
  const { setWaSend, queueWa } = await import('@scourage/worklog-core');
  const g = gw();
  await setWaSend(g, true, 'Рома');
  const a = await queueWa(g, { phone: '0500000001', text: 'A', cardId: 'c1' });
  const b = await queueWa(g, { phone: '0500000003', text: 'B', cardId: 'c1' });
  assert.ok(a.ok && b.ok);
  let writes = 0;
  const flaky = { ...g, updateRow: async (tab: string, n: number, row: string[]) => {
    if (tab === 'WaOutbox' && ++writes === 2) throw new Error('firestore down');
    return g.updateRow(tab, n, row);
  } };
  const posts: string[] = [];
  const post = async (t: string) => { posts.push(t); };
  const sent = { [a.id]: 'ok', [b.id]: 'not_on_whatsapp' };
  await assert.rejects(handleWaState(flaky, { state: 'disconnected', sent }, post));
  assert.equal(posts.length, 1);
  assert.match(posts[0], /отправлен: .*Анна/);
  await handleWaState(flaky, { state: 'disconnected', sent }, post);
  assert.equal(posts.length, 2);
  assert.match(posts[1], /не ушёл .*Вера/);
});
