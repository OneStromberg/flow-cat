import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { signHermes } from './hermes.ts';

test('hermes signature is hex hmac of "<ts>.<body>"', () => {
  const h = signHermes('{"a":1}', 'secret', 1700000000);
  assert.equal(h['X-Webhook-Timestamp'], '1700000000');
  assert.equal(h['X-Webhook-Signature-V2'], createHmac('sha256', 'secret').update('1700000000.{"a":1}').digest('hex'));
});
