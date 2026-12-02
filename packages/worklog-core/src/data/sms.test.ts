import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { smsSegments, renderSms, checkSmsTemplate, getSmsTemplates, setSmsTemplate, logSms, smsGate, smsSentToday, DEFAULT_SMS_TEMPLATES } from './sms.ts';

test('segments: GSM-7 160/153, anything else 70/67', () => {
  assert.equal(smsSegments('a'.repeat(160)), 1);
  assert.equal(smsSegments('a'.repeat(161)), 2);
  assert.equal(smsSegments('я'.repeat(70)), 1);
  assert.equal(smsSegments('я'.repeat(71)), 2);
  assert.equal(smsSegments('a'.repeat(159) + 'ש'), 3, 'one Hebrew letter makes the whole SMS UCS-2');
  assert.equal(smsSegments('{'.repeat(80)), 1, 'GSM extension chars count as 2');
  assert.equal(smsSegments('{'.repeat(81)), 2);
});

test('render fills every placeholder', () => {
  assert.equal(renderSms('Hi {name}: {link} {link}', { name: 'A', link: 'L' }), 'Hi A: L L');
});

test('template check: {link} required, exact case, 500 chars max', () => {
  assert.ok(checkSmsTemplate('no link'));
  assert.ok(checkSmsTemplate('{Link}'));
  assert.ok(checkSmsTemplate('x'.repeat(501) + '{link}'));
  assert.equal(checkSmsTemplate('ok {link}'), '');
  for (const t of Object.values(DEFAULT_SMS_TEMPLATES)) assert.equal(checkSmsTemplate(t), '');
});

test('templates: defaults until set; set updates one row per language', async () => {
  const gw = createMemoryGateway({});
  const t0 = await getSmsTemplates(gw);
  assert.equal(t0.he.isDefault, true);
  assert.equal(t0.ru.text, DEFAULT_SMS_TEMPLATES.ru);
  assert.deepEqual(await setSmsTemplate(gw, 'he', ' שלום {link} ', 'Рома'), { ok: true });
  const t1 = (await getSmsTemplates(gw)).he;
  assert.deepEqual({ ...t1, at: '' }, { text: 'שלום {link}', by: 'Рома', at: '', isDefault: false });
  await setSmsTemplate(gw, 'he', 'שלום שוב {link}', 'Рома');
  assert.equal((await gw.readTab('SmsTemplates')).length, 2);
  assert.equal((await setSmsTemplate(gw, 'fr', 'x {link}', 'Рома')).ok, false);
  assert.equal((await setSmsTemplate(gw, 'ru', 'без ссылки', 'Рома')).ok, false);
});

test('gate: 30 sent per Israel day, 1 per phone per hour; failed rows do not count', async () => {
  const now = Date.parse('2026-12-02T10:00:00Z'); // 12:00 Israel
  const gw = createMemoryGateway({});
  for (let i = 0; i < 30; i++) await logSms(gw, { phone: `9725000000${String(i).padStart(2, '0')}`, kind: 'invite', status: 'sent', segments: 2 }, now - 3 * 3600_000);
  assert.equal(await smsGate(gw, '972599999999', now), 'cap');
  assert.deepEqual(await smsSentToday(gw, now), { count: 30, segments: 60 });

  const gw2 = createMemoryGateway({});
  // 23:30 Israel yesterday = 21:30Z on Dec 1
  for (let i = 0; i < 30; i++) await logSms(gw2, { phone: `9725000000${String(i).padStart(2, '0')}`, kind: 'invite', status: 'sent', segments: 1 }, Date.parse('2026-12-01T21:30:00Z'));
  assert.equal(await smsGate(gw2, '972599999999', now), 'ok');
  // 00:30 Israel today = 22:30Z on Dec 1 → counts today
  assert.equal((await smsSentToday(gw2, Date.parse('2026-12-01T22:45:00Z'))).count, 0);

  const gw3 = createMemoryGateway({});
  await logSms(gw3, { phone: '972500000001', kind: 'invite', status: 'sent', segments: 1 }, now - 59 * 60_000);
  assert.equal(await smsGate(gw3, '0500000001', now), 'throttled');
  assert.equal(await smsGate(gw3, '972500000001', now + 2 * 60_000), 'ok');
  for (let i = 0; i < 40; i++) await logSms(gw3, { phone: '972500000002', kind: 'invite', status: 'failed', segments: 0 }, now);
  assert.equal(await smsGate(gw3, '972500000002', now), 'ok');
});
