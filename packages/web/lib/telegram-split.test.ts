import { test } from 'node:test';
import assert from 'node:assert/strict';
import { splitForTelegram } from './telegram';
import { ltr } from './tell-managers';

test('short text stays one message', () => assert.deepEqual(splitForTelegram('a\nb'), ['a\nb']));

test('long text splits at line breaks under the limit and keeps every line', () => {
  const lines = Array.from({ length: 100 }, (_, i) => `line ${i} `.padEnd(90, 'x'));
  const parts = splitForTelegram(lines.join('\n'));
  assert.ok(parts.length > 1 && parts.every((p) => p.length <= 4000));
  assert.deepEqual(parts.join('\n').split('\n'), lines);
});

test('ltr marks every non-empty line', () => assert.equal(ltr('a\n\nb'), '‎a\n\n‎b'));
