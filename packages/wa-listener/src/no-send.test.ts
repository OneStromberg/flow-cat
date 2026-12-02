import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = dirname(fileURLToPath(import.meta.url));
const sources = readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')).map((f) => [f, readFileSync(join(dir, f), 'utf8')] as const);

test('no-send: the listener has no way to send anything on Roma\'s WhatsApp', () => {
  assert.ok(sources.length >= 5);
  for (const [f, src] of sources) {
    for (const bad of ['sendMessage', 'sendPresenceUpdate', 'readMessages', 'sendReceipt', 'chatModify', 'presenceSubscribe', 'relayMessage', 'updateProfile']) {
      assert.ok(!src.includes(bad), `${f} uses ${bad}`);
    }
  }
});

test('no-store: no message store, no file writes, no message content in logs', () => {
  for (const [f, src] of sources) {
    assert.ok(!src.includes('makeInMemoryStore'), `${f}: message store`);
    assert.ok(!/writeFile|createWriteStream|appendFile/.test(src), `${f}: writes files`);
    for (const line of src.split('\n').filter((l) => /console\.(log|info|debug|warn|error)/.test(l))) {
      assert.ok(!/\b(msg|text|message|items|batch)\b(?!es\b)/.test(line.replace(/'[^']*'/g, '').replace(/\(e as Error\)\.message/g, '')), `${f}: logs message content: ${line.trim()}`);
    }
  }
});
