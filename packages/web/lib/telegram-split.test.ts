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

test('appUrl builds https links from the Vercel production host, empty without it', async () => {
  const { appUrl } = await import('./telegram');
  const prev = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  process.env.VERCEL_PROJECT_PRODUCTION_URL = 'flow-cat.vercel.app';
  assert.equal(appUrl('/app/checkin'), 'https://flow-cat.vercel.app/app/checkin');
  delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
  assert.equal(appUrl('/app/checkin'), '');
  if (prev) process.env.VERCEL_PROJECT_PRODUCTION_URL = prev;
});
