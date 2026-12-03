import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Outbox, CheckQueue } from './sender.ts';

const noSleep = () => { const waits: number[] = []; return { waits, sleep: async (ms: number) => { waits.push(ms); } }; };

test('drain sends in order with a 10–20 s pause between, results kept until acknowledged', async () => {
  const o = new Outbox();
  o.take([{ id: 'a', phone: '972500000001', text: 'A' }, { id: 'b', phone: '972500000002', text: 'B' }]);
  const sent: string[] = [];
  const { waits, sleep } = noSleep();
  await o.drain(async (jid, text) => { sent.push(`${jid}|${text}`); }, async (p) => `${p}@s.whatsapp.net`, sleep);
  assert.deepEqual(sent, ['972500000001@s.whatsapp.net|A', '972500000002@s.whatsapp.net|B']);
  assert.equal(waits.length, 1);
  assert.ok(waits[0] >= 10_000 && waits[0] <= 20_000);
  assert.deepEqual(o.results(), { a: 'ok', b: 'ok' });
  assert.deepEqual(o.results(), { a: 'ok', b: 'ok' }, 'still there until acked');
  o.ack(['a', 'b']);
  assert.deepEqual(o.results(), {});
});

test('the same id is never sent twice, even if FlowCat hands it out again', async () => {
  const o = new Outbox();
  const item = { id: 'a', phone: '972500000001', text: 'A' };
  let n = 0;
  const send = async () => { n++; };
  o.take([item]);
  await o.drain(send, async (p) => p, noSleep().sleep);
  o.take([item]);
  o.ack(['a']);
  o.take([item]);
  await o.drain(send, async (p) => p, noSleep().sleep);
  assert.equal(n, 1);
});

test('not on WhatsApp → failed; a send that throws may still have gone out → unknown; lookup errors → failed', async () => {
  const o = new Outbox();
  o.take([{ id: 'x', phone: '972500000009', text: 'X' }, { id: 'y', phone: '972500000001', text: 'Y' }, { id: 'z', phone: '972500000008', text: 'Z' }]);
  await o.drain(async () => { throw new Error('timed out'); }, async (p) => {
    if (p.endsWith('8')) throw new Error('lookup failed');
    return p.endsWith('9') ? null : p;
  }, noSleep().sleep);
  assert.deepEqual(o.results(), { x: 'not_on_whatsapp', y: 'unknown', z: 'lookup failed' });
});

test('WhatsApp not connected: the message waits for the reconnect, and gives up after 8 minutes', async () => {
  let t = 1_000_000;
  const now = () => t;
  const o = new Outbox();
  o.take([{ id: 'a', phone: '972500000001', text: 'A' }, { id: 'b', phone: '972500000002', text: 'B' }], t);
  let up = false;
  const sent: string[] = [];
  const send = async (_j: string, text: string) => { if (!up) throw new Error('not_connected'); sent.push(text); };
  const exists = async (p: string) => { if (!up) throw new Error('not_connected'); return p; };
  await o.drain(send, exists, noSleep().sleep, Math.random, () => true, now);
  assert.deepEqual(o.results(), {}, 'nothing reported while offline');
  up = true; t += 60_000;
  await o.drain(send, exists, noSleep().sleep, Math.random, () => true, now);
  assert.deepEqual(sent, ['A', 'B']);
  assert.deepEqual(o.results(), { a: 'ok', b: 'ok' });

  o.take([{ id: 'c', phone: '972500000003', text: 'C' }], t);
  up = false;
  await o.drain(send, exists, noSleep().sleep, Math.random, () => true, now);
  t += 8 * 60_000 + 1;
  await o.drain(send, exists, noSleep().sleep, Math.random, () => true, now);
  assert.equal(o.results().c, 'not_connected');
  up = true;
  await o.drain(send, exists, noSleep().sleep, Math.random, () => true, now);
  assert.deepEqual(sent, ['A', 'B'], 'given up → never sent later');
});

test('CheckQueue hands out one number per 3 minutes, no repeats within a day', () => {
  const q = new CheckQueue();
  const t = 1_000_000;
  q.add(['1', '2'], t);
  assert.equal(q.next(t), '1');
  assert.equal(q.next(t + 60_000), null);
  q.add(['1', '2'], t + 60_000);
  assert.equal(q.next(t + 180_000), '2');
  assert.equal(q.next(t + 400_000), null);
});

test('sending turned off: queued messages are dropped (reported "off"), a running drain stops before the next send', async () => {
  const o = new Outbox();
  o.take([{ id: 'a', phone: '1', text: 'A' }, { id: 'b', phone: '2', text: 'B' }, { id: 'c', phone: '3', text: 'C' }]);
  let on = true;
  const sent: string[] = [];
  await o.drain(async (_j, t) => { sent.push(t); on = false; }, async (p) => p, noSleep().sleep, Math.random, () => on);
  assert.deepEqual(sent, ['A']);
  assert.deepEqual(o.results(), { a: 'ok', b: 'off', c: 'off' });
  const o2 = new Outbox();
  o2.take([{ id: 'x', phone: '1', text: 'X' }]);
  o2.cancel();
  assert.deepEqual(o2.results(), { x: 'off' });
});

test('the pause holds across drains: a send right after the previous drain still waits', async () => {
  const o = new Outbox();
  let t = 0;
  const waits: number[] = [];
  const sleep = async (ms: number) => { waits.push(ms); t += ms; };
  o.take([{ id: 'a', phone: '1', text: 'A' }]);
  await o.drain(async () => {}, async (p) => p, sleep, () => 0, () => true, () => t);
  t += 2_000;
  o.take([{ id: 'b', phone: '2', text: 'B' }]);
  await o.drain(async () => {}, async (p) => p, sleep, () => 0, () => true, () => t);
  assert.deepEqual(waits, [8_000]);
});
