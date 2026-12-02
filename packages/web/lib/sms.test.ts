import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway, rowsToObjects } from '@scourage/sheets-helper';
import { setSmsTemplate } from '@scourage/worklog-core';
import { sendSms } from './sms';
import { deliverInvites } from './sms-invite';

const ENV = ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_SMS_FROM'] as const;
const setEnv = (on: boolean) => {
  for (const k of ENV) delete process.env[k];
  if (on) { process.env.TWILIO_ACCOUNT_SID = 'AC123'; process.env.TWILIO_AUTH_TOKEN = 'tok'; process.env.TWILIO_SMS_FROM = 'RomaWork'; }
};

test('sendSms: not configured → no request', async () => {
  setEnv(false);
  let called = false;
  const r = await sendSms('972500000001', 'x', (async () => { called = true; return new Response('{}'); }) as unknown as typeof fetch);
  assert.deepEqual(r, { ok: false, error: 'not_configured' });
  assert.equal(called, false);
});

test('sendSms: Twilio form post with basic auth; HTTP error surfaces', async () => {
  setEnv(true);
  let url = ''; let body = ''; let auth = '';
  const ok = (async (u: string, init: RequestInit) => {
    url = u; body = String(init.body); auth = (init.headers as Record<string, string>).Authorization;
    return new Response('{"sid":"SM1"}', { status: 201 });
  }) as unknown as typeof fetch;
  assert.deepEqual(await sendSms('0500000001', 'Привет', ok), { ok: true });
  assert.ok(url.includes('/Accounts/AC123/Messages.json'));
  assert.ok(body.includes('To=%2B972500000001') && body.includes('From=RomaWork'));
  assert.ok(auth.startsWith('Basic '));
  const bad = (async () => new Response('{"message":"x"}', { status: 400 })) as unknown as typeof fetch;
  const r = await sendSms('0500000001', 'x', bad);
  assert.equal(r.ok, false);
  assert.ok(!r.ok && r.error.startsWith('http_400'));
  setEnv(false);
});

test('deliverInvites: sent ones named, failed ones get their link in the group; log has no text', async () => {
  const gw = createMemoryGateway({});
  const sent: string[] = [];
  const send = async (to: string, body: string) => { sent.push(`${to}|${body}`); return to.endsWith('1') ? { ok: true as const } : { ok: false as const, error: 'http_400: x' }; };
  const text = await deliverInvites(gw, [
    { phone: '972500000001', name: 'Анна', link: 'https://f/join/A' },
    { phone: '972500000002', name: 'Борис', link: 'https://f/join/B' },
  ], { send, now: () => Date.parse('2026-12-02T10:00:00Z') });
  assert.ok(text.includes('SMS-приглашение отправлено') && text.includes('Анна'));
  assert.ok(text.includes('перешлите ссылку') && text.includes('https://f/join/B') && text.includes('ошибка Twilio'));
  assert.ok(!text.includes('https://f/join/A'), 'sent link is not posted');
  assert.ok(sent[0].includes('Анна') && sent[0].includes('https://f/join/A'));
  const log = rowsToObjects(await gw.readTab('SmsLog'));
  assert.deepEqual(log.map((o) => o.status), ['sent', 'failed']);
  assert.ok(!JSON.stringify(log).includes('join'), 'no message text in the log');
});

test('deliverInvites: worker language picks the template; second invite within the hour is not sent again', async () => {
  const gw = createMemoryGateway({});
  await setSmsTemplate(gw, 'he', 'שלום {name} {link}', 'Рома');
  const bodies: string[] = [];
  const send = async (_to: string, body: string) => { bodies.push(body); return { ok: true as const }; };
  const now = () => Date.parse('2026-12-02T10:00:00Z');
  await deliverInvites(gw, [{ phone: '972500000003', name: 'דנה', lang: 'he', link: 'L' }], { send, now });
  assert.deepEqual(bodies, ['שלום דנה L']);
  const again = await deliverInvites(gw, [{ phone: '972500000003', name: 'דנה', lang: 'he', link: 'L' }], { send, now });
  assert.equal(bodies.length, 1);
  assert.ok(again.includes('уже отправляли за последний час') && again.includes('L'));
});

test('deliverInvites: not configured → every link to the group, reason said once', async () => {
  setEnv(false);
  const gw = createMemoryGateway({});
  const text = await deliverInvites(gw, [{ phone: '972500000004', name: 'Вера', link: 'https://f/join/V' }], { now: () => Date.now() });
  assert.ok(text.includes('SMS не настроены') && text.includes('https://f/join/V'));
});

test('deliverInvites: no name → a friendly word, never "Привет, !"', async () => {
  const gw = createMemoryGateway({});
  const bodies: string[] = [];
  await deliverInvites(gw, [{ phone: '972500000005', name: '', link: 'L' }], { send: async (_t, b) => { bodies.push(b); return { ok: true }; }, now: () => Date.now() });
  assert.ok(bodies[0].startsWith('Привет, друг!'), bodies[0]);
});

test('deliverInvites: a store error never loses the links', async () => {
  const base = createMemoryGateway({});
  const gw = { ...base, readTab: async (t: string) => { if (t === 'SmsLog' || t === 'SmsTemplates') throw new Error('firestore down'); return base.readTab(t); },
    appendRow: async () => { throw new Error('firestore down'); } } as typeof base;
  const text = await deliverInvites(gw, [{ phone: '972500000006', name: 'Гена', link: 'https://f/join/G' }], { send: async () => ({ ok: true }), now: () => Date.now() });
  assert.ok(text.includes('https://f/join/G'), text);
});

test('deliverInvites: daily budget holds when many go at once; duplicates sent once; Twilio reason shown', async () => {
  const gw = createMemoryGateway({});
  const now = Date.parse('2026-12-02T10:00:00Z');
  const { logSms } = await import('@scourage/worklog-core');
  for (let i = 0; i < 25; i++) await logSms(gw, { phone: `9725100000${String(i).padStart(2, '0')}`, kind: 'invite', status: 'sent', segments: 1 }, now - 3600_000 * 2);
  let calls = 0;
  const people = Array.from({ length: 10 }, (_, i) => ({ phone: `97252000000${i}`, name: `P${i}`, link: `L${i}` }));
  const text = await deliverInvites(gw, [...people, people[0]], { send: async () => { calls++; return { ok: true }; }, now: () => now });
  assert.equal(calls, 5);
  assert.ok(text.includes('лимит 30 SMS в день'));
  assert.equal((text.match(/P0\u2069/g) ?? []).length, 1, 'duplicate person listed once');
  const t2 = await deliverInvites(createMemoryGateway({}), [{ phone: '972500000007', name: 'Ж', link: 'L' }], { send: async () => ({ ok: false, error: 'http_400: Sender ID not allowed' }), now: () => now });
  assert.ok(t2.includes('ошибка Twilio: Sender ID not allowed'), t2);
});
