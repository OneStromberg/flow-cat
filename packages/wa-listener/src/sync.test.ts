import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syncState } from './sync.ts';
import { listenMap } from './filter.ts';

const prev = listenMap([{ phone: '972501234567', name: 'Ави', role: 'manager' }]);

test('sync returns the new list and sends status with bearer', async () => {
  let auth = ''; let sent: unknown;
  const f = (async (_u: string, init: RequestInit) => {
    auth = (init.headers as Record<string, string>).Authorization; sent = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ listen: [{ phone: '972501111111', name: 'Дана', role: 'worker' }] }));
  }) as unknown as typeof fetch;
  const next = await syncState(f, 'https://x/api/agent/wa/state', 's'.repeat(32), { state: 'connected', matched: {} }, prev);
  assert.equal(auth, `Bearer ${'s'.repeat(32)}`);
  assert.deepEqual(sent, { state: 'connected', matched: {} });
  assert.deepEqual([...next.listen.keys()], ['972501111111']);
  assert.equal(next.ok, true);
});

test('sync keeps previous list on fetch error', async () => {
  const down = (async () => { throw new Error('down'); }) as unknown as typeof fetch;
  const bad = (async () => new Response('no', { status: 500 })) as unknown as typeof fetch;
  assert.equal((await syncState(down, 'u', 's', { state: 'connected' }, prev)).listen, prev);
  const b = await syncState(bad, 'u', 's', { state: 'connected' }, prev);
  assert.equal(b.listen, prev); assert.equal(b.ok, false); assert.deepEqual(b.outbox, []);
});

test('sync takes picked groups and sends the group list', async () => {
  let sent: { groups?: unknown } = {};
  const f = (async (_u: string, init: RequestInit) => {
    sent = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ listen: [], groups: [{ jid: '1@g.us', name: 'Объект', note: 'n' }] }));
  }) as unknown as typeof fetch;
  const next = await syncState(f, 'u', 's', { state: 'connected', groups: [{ jid: '1@g.us', name: 'Объект' }] }, prev);
  assert.deepEqual(sent.groups, [{ jid: '1@g.us', name: 'Объект' }]);
  assert.equal(next.listen.get('1@g.us')?.role, 'group');
});

test('sync passes on approved messages and numbers to look up, dropping malformed ones', async () => {
  const f = (async () => new Response(JSON.stringify({ listen: [], outbox: [{ id: 'a', phone: '972500000001', text: 'Hi' }, { id: 1 }], check: ['972500000002', 3], send_on: true }))) as unknown as typeof fetch;
  const r = await syncState(f, 'u', 's', { state: 'connected', sent: { z: 'ok' } }, prev);
  assert.deepEqual(r.outbox, [{ id: 'a', phone: '972500000001', text: 'Hi' }]);
  assert.deepEqual(r.check, ['972500000002']);
  assert.equal(r.sendOn, true);
});
