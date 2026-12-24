import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway } from '@scourage/sheets-helper';
import type { Worker } from '@scourage/worklog-core';
import { withHeldMessages } from './held';
import { sendOfferToChatIds, sendTelegram, sendToChatIds, sendWithMarkup } from '../telegram';
import { notifyPhone } from '../push';
import { tellManagers } from '../tell-managers';

const person = (phone: string, telegramChatId: string): Worker =>
  ({ phone, name: phone, greeting: '', places: [], active: true, teudatZeut: '', telegramChatId, admin: true });
const tester = person('972500000001', 'chat-tester');
const guard = person('972500000009', 'chat-guard');
const gw = createMemoryGateway({});

let sentTo: string[] = [];
const realFetch = globalThis.fetch;
beforeEach(() => {
  sentTo = [];
  process.env.TELEGRAM_BOT_TOKEN = 'test';
  process.env.TELEGRAM_CALLS_CHAT_ID = 'chat-group';
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    sentTo.push(JSON.parse(String(init?.body)).chat_id);
    return new Response('{}');
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  delete process.env.TELEGRAM_BOT_TOKEN;
  delete process.env.TELEGRAM_CALLS_CHAT_ID;
});

test('held: only testers get Telegram messages, by every way of sending', async () => {
  await withHeldMessages([tester], async () => {
    await sendTelegram('chat-guard', 'x');
    await sendTelegram('chat-group', 'x');
    await sendWithMarkup('chat-guard', 'x', {});
    assert.equal(await sendToChatIds(['chat-guard', 'chat-tester'], 'x'), 1);
    assert.equal(await sendOfferToChatIds(['chat-guard', 'chat-tester'], 'x', {}), 1);
    assert.equal(await notifyPhone(gw, guard, 'x'), 'none');
    await sendTelegram('chat-tester', 'x');
  });
  assert.deepEqual(sentTo, ['chat-tester', 'chat-tester', 'chat-tester']);
});

test('held: what is meant for the managers goes to the testers, not to the group', async () => {
  await withHeldMessages([tester], () => tellManagers(gw, [guard], () => 'help'));
  assert.deepEqual(sentTo, ['chat-tester']);
});

test('not held: the current app sends exactly as before', async () => {
  await sendTelegram('chat-guard', 'x');
  await tellManagers(gw, [guard], () => 'help');
  assert.equal(await sendOfferToChatIds(['chat-guard', 'chat-x'], 'x', {}), 2);
  assert.deepEqual(sentTo, ['chat-guard', 'chat-group', 'chat-guard', 'chat-x']);
});

test('held: two requests at once do not mix', async () => {
  await Promise.all([
    withHeldMessages([tester], async () => { await new Promise((r) => setTimeout(r, 5)); await sendTelegram('chat-guard', 'held'); }),
    sendTelegram('chat-guard', 'normal'),
  ]);
  assert.deepEqual(sentTo, ['chat-guard']);
});
