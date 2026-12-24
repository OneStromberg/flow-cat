import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isTester, messagesToAll } from './testers';

test('testers: closed when the list is missing or empty', () => {
  assert.equal(isTester('972500000001', {}), false);
  assert.equal(isTester('972500000001', { V2_TESTERS: ' , ' }), false);
});

test('testers: matches any way of writing the number', () => {
  const env = { V2_TESTERS: '050-000-0001, +972 50 000 0002' };
  assert.equal(isTester('972500000001', env), true);
  assert.equal(isTester('0500000002', env), true);
  assert.equal(isTester('972500000003', env), false);
  assert.equal(isTester('', env), false);
});

test('testers: demo data is open locally, never in production', () => {
  assert.equal(isTester('972500000009', { STORAGE_BACKEND: 'memory', NODE_ENV: 'development' }), true);
  assert.equal(isTester('972500000009', { STORAGE_BACKEND: 'memory', NODE_ENV: 'production' }), false);
  // A list always wins, so the gate can be tried on demo data too.
  assert.equal(isTester('972500000009', { STORAGE_BACKEND: 'memory', NODE_ENV: 'development', V2_TESTERS: '0500000001' }), false);
});

test('messages stay with the testers unless switched on', () => {
  assert.equal(messagesToAll({}), false);
  assert.equal(messagesToAll({ V2_MESSAGES: 'yes' }), false);
  assert.equal(messagesToAll({ V2_MESSAGES: 'all' }), true);
});
