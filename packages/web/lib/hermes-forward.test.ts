import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isForHermes, forwardToHermes, isTelegramSecret } from './hermes-forward';

test('only the managers group goes to Hermes', () => {
  assert.equal(isForHermes({ message: { chat: { id: -5387506248 } } }, '-5387506248'), true);
  assert.equal(isForHermes({ message: { chat: { id: 12345 } } }, '-5387506248'), false); // a worker's /start DM
  assert.equal(isForHermes({ callback_query: {} }, '-5387506248'), false);
  assert.equal(isForHermes({ message: { chat: { id: -1 } } }, ''), false);
});

test('forward carries Hermes secret; off when not configured; never throws', async () => {
  delete process.env.HERMES_WEBHOOK_URL;
  assert.equal(await forwardToHermes({}), false);
  process.env.HERMES_WEBHOOK_URL = 'https://h.example/api/telegram/webhook';
  process.env.HERMES_TG_SECRET = 'h'.repeat(32);
  let header = '';
  const ok = (async (_u: string, init: RequestInit) => { header = (init.headers as Record<string, string>)['X-Telegram-Bot-Api-Secret-Token']; return new Response('ok'); }) as unknown as typeof fetch;
  assert.equal(await forwardToHermes({ update_id: 1 }, ok), true);
  assert.equal(header, 'h'.repeat(32));
  const down = (async () => { throw new Error('down'); }) as unknown as typeof fetch;
  assert.equal(await forwardToHermes({}, down), false);
});

test('webhook accepts FlowCat or Hermes secret, nothing else', () => {
  process.env.TELEGRAM_WEBHOOK_SECRET = 'f'.repeat(32);
  process.env.HERMES_TG_SECRET = 'h'.repeat(32);
  assert.equal(isTelegramSecret('f'.repeat(32)), true);
  assert.equal(isTelegramSecret('h'.repeat(32)), true);
  assert.equal(isTelegramSecret('x'), false);
  assert.equal(isTelegramSecret(null), false);
  process.env.HERMES_TG_SECRET = '';
  assert.equal(isTelegramSecret(''), false);
});
