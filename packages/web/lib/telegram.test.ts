import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickAdminChatIds, buildSendUrl } from './telegram.ts';

test('pickAdminChatIds returns only admins with a linked chat id', () => {
  const ws = [
    { admin: true, telegramChatId: '111' },
    { admin: true, telegramChatId: '' },      // admin but not linked
    { admin: false, telegramChatId: '222' },  // linked but not admin
    { admin: true, telegramChatId: ' 333 ' },
  ] as any;
  assert.deepEqual(pickAdminChatIds(ws), ['111', '333']);
  assert.deepEqual(pickAdminChatIds([]), []);
});
test('buildSendUrl builds the telegram endpoint', () => {
  assert.equal(buildSendUrl('TOK'), 'https://api.telegram.org/botTOK/sendMessage');
});

test('tgPost retries once when the connection to Telegram failed, never after the request went out', async () => {
  const { tgPost } = await import('./telegram');
  const connectFail = Object.assign(new TypeError('fetch failed'), { cause: { code: 'UND_ERR_CONNECT_TIMEOUT' } });
  let n = 0;
  const flaky = (async () => { if (n++ === 0) throw connectFail; return new Response('{"ok":true}'); }) as unknown as typeof fetch;
  assert.equal((await tgPost('u', {}, flaky, 0)).status, 200);
  assert.equal(n, 2);
  let m = 0;
  const reset = (async () => { m++; throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }); }) as unknown as typeof fetch;
  await assert.rejects(tgPost('u', {}, reset, 0));
  assert.equal(m, 1);
});
