import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway, rowsToObjects } from '@scourage/sheets-helper';
import { getWaSend, setWaSend, queueWa, claimWa, settleWa, waChecksDue, WA_DAILY_CAP } from './wa-outbox.ts';
import { setWaMatched } from './whatsapp.ts';

const NOW = Date.parse('2026-12-03T10:00:00Z');
const gw = () => createMemoryGateway({
  Workers: [
    ['phone', 'name', 'active', 'teudat_zeut', 'wa_checked_at'],
    ['972500000001', 'Анна', 'yes', '1', ''],
    ['972500000002', 'Борис', 'yes', '2', new Date(NOW - 8 * 86400_000).toISOString()],
    ['972500000003', 'Вера', 'yes', '3', new Date(NOW - 2 * 86400_000).toISOString()],
    ['972500000004', 'Гена', 'no', '4', ''],
  ],
});

test('send switch is off by default; queueWa refuses while off', async () => {
  const g = gw();
  assert.equal((await getWaSend(g)).on, false);
  assert.deepEqual(await queueWa(g, { phone: '0500000001', text: 'hi', cardId: 'c1' }, NOW), { ok: false, reason: 'off' });
  await setWaSend(g, true, 'Рома');
  const s = await getWaSend(g);
  assert.equal(s.on, true); assert.equal(s.by, 'Рома');
});

test('daily cap counts sent and pending of today', async () => {
  const g = gw();
  await setWaSend(g, true, 'Рома');
  for (let i = 0; i < WA_DAILY_CAP; i++) assert.equal((await queueWa(g, { phone: '0500000001', text: `m${i}`, cardId: 'c' }, NOW)).ok, true);
  assert.deepEqual(await queueWa(g, { phone: '0500000001', text: 'x', cardId: 'c' }, NOW), { ok: false, reason: 'cap' });
  assert.equal((await queueWa(g, { phone: '0500000001', text: 'next day', cardId: 'c' }, NOW + 86400_000)).ok, true);
});

test('claim hands each message out once (oldest first), none while off; settle blanks text and is idempotent', async () => {
  const g = gw();
  await setWaSend(g, true, 'Рома');
  const a = await queueWa(g, { phone: '0500000001', text: 'first', cardId: 'c1' }, NOW);
  const b = await queueWa(g, { phone: '0500000002', text: 'second', cardId: 'c1' }, NOW + 1000);
  assert.ok(a.ok && b.ok);
  await setWaSend(g, false, 'Рома');
  assert.deepEqual((await claimWa(g, NOW + 2000)).items, []);
  await setWaSend(g, true, 'Рома');
  const p = (await claimWa(g, NOW + 2000)).items;
  assert.deepEqual(p.map((x) => x.text), ['first', 'second']);
  assert.equal(p[0].phone, '972500000001');
  assert.deepEqual((await claimWa(g, NOW + 3000)).items, [], 'handed out once — a listener restart cannot get it again');
  const s = await settleWa(g, { [a.id]: 'ok', [b.id]: 'not_on_whatsapp', nope: 'ok' }, NOW + 4000);
  assert.deepEqual(s.map((x) => [x.phone, x.ok, x.error, x.cardId]), [['972500000001', true, '', 'c1'], ['972500000002', false, 'not_on_whatsapp', 'c1']]);
  assert.deepEqual(await settleWa(g, { [a.id]: 'ok' }, NOW), []);
  const rows = rowsToObjects(await g.readTab('WaOutbox'));
  assert.deepEqual(rows.map((r) => [r.status, r.text]), [['sent', ''], ['failed', '']]);
});

test('claim: messages waiting over 30 min expire, unanswered hand-outs over 10 min become unknown — both reported', async () => {
  const g = gw();
  await setWaSend(g, true, 'Рома');
  const old = await queueWa(g, { phone: '0500000001', text: 'old', cardId: 'c' }, NOW);
  const lost = await queueWa(g, { phone: '0500000002', text: 'lost', cardId: 'c' }, NOW + 35 * 60_000);
  assert.ok(old.ok && lost.ok);
  const c1 = await claimWa(g, NOW + 35 * 60_000);
  assert.deepEqual(c1.items.map((x) => x.text), ['lost']);
  assert.deepEqual(c1.settled.map((x) => [x.id, x.error]), [[old.id, 'expired']]);
  const c2 = await claimWa(g, NOW + 50 * 60_000);
  assert.deepEqual(c2.settled.map((x) => [x.id, x.error]), [[lost.id, 'unknown']]);
  assert.deepEqual(rowsToObjects(await g.readTab('WaOutbox')).map((r) => r.text), ['', '']);
});

test('claim: at most the daily cap is handed out per day, however many were queued', async () => {
  const g = gw();
  await setWaSend(g, true, 'Рома');
  for (let i = 0; i < WA_DAILY_CAP; i++) await queueWa(g, { phone: '0500000001', text: `y${i}`, cardId: 'c' }, NOW - 86400_000 + 60_000);
  for (let i = 0; i < 5; i++) await queueWa(g, { phone: '0500000001', text: `t${i}`, cardId: 'c' }, NOW);
  let handed = 0;
  for (let k = 0; k < 10; k++) handed += (await claimWa(g, NOW + 60_000 + k * 1000)).items.length;
  assert.equal(handed, 5, 'yesterday’s 20 expired, today’s 5 handed out');
  const g2 = gw();
  await setWaSend(g2, true, 'Рома');
  for (let i = 0; i < WA_DAILY_CAP; i++) await queueWa(g2, { phone: '0500000001', text: `m${i}`, cardId: 'c' }, NOW);
  let n = 0;
  for (let k = 0; k < 6; k++) { const c = await claimWa(g2, NOW + k * 1000); n += c.items.length; await settleWa(g2, Object.fromEntries(c.items.map((x) => [x.id, 'ok']))); }
  assert.equal(n, WA_DAILY_CAP);
  await setWaSend(g2, true, 'Рома');
  const extra = await queueWa(g2, { phone: '0500000001', text: 'over', cardId: 'c' }, NOW);
  assert.equal(extra.ok, false);
});

test('waChecksDue: active workers, never-checked first, then older than 7 days', async () => {
  assert.deepEqual(await waChecksDue(gw(), NOW, 20), ['972500000001', '972500000002']);
  assert.deepEqual(await waChecksDue(gw(), NOW, 1), ['972500000001']);
});

test('setWaMatched records presence for any worker, with the check time', async () => {
  const g = gw();
  await setWaMatched(g, { '972500000003': true }, NOW);
  const v = rowsToObjects(await g.readTab('Workers')).find((o) => o.phone === '972500000003')!;
  assert.equal(v.wa_matched, 'yes');
  assert.equal(v.wa_checked_at, new Date(NOW).toISOString());
});
