import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway } from './memory-gateway.ts';
import { queryRows } from './rows.ts';

test('queryRows falls back to filtering a full read on gateways without a fast path', async () => {
  const g = createMemoryGateway({ S: [['id', 'date'], ['a', '2026-12-01'], ['b', '2026-12-05'], ['c', ' 2026-12-03 ']] });
  assert.deepEqual(await queryRows(g, 'S', { col: 'date', from: '2026-12-02', to: '2026-12-09' }), [['id', 'date'], ['b', '2026-12-05'], ['c', ' 2026-12-03 ']]);
  assert.deepEqual(await queryRows(g, 'S', { col: 'id', in: ['a', 'c'] }), [['id', 'date'], ['a', '2026-12-01'], ['c', ' 2026-12-03 ']]);
  assert.deepEqual(await queryRows(g, 'Missing', { col: 'id', in: ['a'] }), []);
});
