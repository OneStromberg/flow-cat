import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isManagerTap } from './manager-tap';

test('a tap inside the managers group counts, whoever presses', () => {
  assert.equal(isManagerTap({ message: { chat: { id: -5387506248 } } }, null, '-5387506248'), true);
});
test('outside the group only a linked manager counts', () => {
  assert.equal(isManagerTap({ message: { chat: { id: 123 } } }, { role: 'worker' }, '-5387506248'), false);
  assert.equal(isManagerTap({ message: { chat: { id: 123 } } }, { role: 'manager' }, '-5387506248'), true);
  assert.equal(isManagerTap({}, null, ''), false);
});
