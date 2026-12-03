import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = dirname(fileURLToPath(import.meta.url));
const sources = readdirSync(dir).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')).map((f) => [f, readFileSync(join(dir, f), 'utf8')] as const);

test('send only from the approved outbox: one sendMessage call, in sendApproved, nothing else that writes to WhatsApp', () => {
  assert.ok(sources.length >= 6);
  for (const [f, src] of sources) {
    for (const bad of ['sendPresenceUpdate', 'readMessages', 'sendReceipt', 'chatModify', 'presenceSubscribe', 'relayMessage', 'updateProfile', 'groupCreate', 'groupParticipantsUpdate']) {
      assert.ok(!src.includes(bad), `${f} uses ${bad}`);
    }
    const n = (src.match(/sendMessage\(/g) ?? []).length;
    assert.equal(n, f === 'main.ts' ? 1 : 0, `${f}: sendMessage( calls`);
  }
  const main = sources.find(([f]) => f === 'main.ts')![1];
  const fn = main.slice(main.indexOf('async function sendApproved'), main.indexOf('/** Is one number'));
  assert.ok(fn.includes('sock.sendMessage(jid, { text: body })'), 'sendMessage lives in sendApproved, text only');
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
