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
  assert.deepEqual([...next.keys()], ['972501111111']);
});

test('sync keeps previous list on fetch error', async () => {
  const down = (async () => { throw new Error('down'); }) as unknown as typeof fetch;
  const bad = (async () => new Response('no', { status: 500 })) as unknown as typeof fetch;
  assert.equal(await syncState(down, 'u', 's', { state: 'connected' }, prev), prev);
  assert.equal(await syncState(bad, 'u', 's', { state: 'connected' }, prev), prev);
});

test('sync takes picked groups and sends the group list', async () => {
  let sent: { groups?: unknown } = {};
  const f = (async (_u: string, init: RequestInit) => {
    sent = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ listen: [], groups: [{ jid: '1@g.us', name: 'Объект', note: 'n' }] }));
  }) as unknown as typeof fetch;
  const next = await syncState(f, 'u', 's', { state: 'connected', groups: [{ jid: '1@g.us', name: 'Объект' }] }, prev);
  assert.deepEqual(sent.groups, [{ jid: '1@g.us', name: 'Объект' }]);
  assert.equal(next.get('1@g.us')?.role, 'group');
});
