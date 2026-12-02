import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keep, phoneOfJid, listenMap, normalizePhone, acceptUpsert } from './filter.ts';

const listen = listenMap([{ phone: '0501234567', name: 'Ави', role: 'manager' }]);
const now = 1_800_000_000;

test('filter matches jid with device suffix and listened phone in any format', () => {
  assert.equal(phoneOfJid('972501234567:12@s.whatsapp.net'), '972501234567');
  assert.equal(phoneOfJid('972501234567@s.whatsapp.net'), '972501234567');
  assert.equal(phoneOfJid('123@g.us'), null);
  assert.equal(phoneOfJid('5555@lid'), null);
  assert.equal(normalizePhone('+972-50-123-4567'), '972501234567');
  assert.equal(keep({ jid: '972501234567:12@s.whatsapp.net', tsSec: now }, listen, now)?.name, 'Ави');
  // WhatsApp's newer "lid" addressing: the phone comes in the alternate jid.
  assert.equal(keep({ jid: '5555@lid', altJid: '972501234567@s.whatsapp.net', tsSec: now }, listen, now)?.phone, '972501234567');
});

test('filter drops groups, status, unknown numbers and messages older than 10 min', () => {
  assert.equal(keep({ jid: '120363@g.us', altJid: '972501234567@s.whatsapp.net', tsSec: now }, listen, now), null);
  assert.equal(keep({ jid: 'status@broadcast', tsSec: now }, listen, now), null);
  assert.equal(keep({ jid: '1@newsletter', tsSec: now }, listen, now), null);
  assert.equal(keep({ jid: '972509999999@s.whatsapp.net', tsSec: now }, listen, now), null);
  assert.equal(keep({ jid: '5555@lid', tsSec: now }, listen, now), null);
  assert.equal(keep({ jid: '972501234567@s.whatsapp.net', tsSec: now - 11 * 60 }, listen, now), null);
  assert.ok(keep({ jid: '972501234567@s.whatsapp.net', tsSec: now - 9 * 60 }, listen, now));
});

test('messages queued while offline ("append") are taken too; history is not', () => {
  assert.equal(acceptUpsert('notify'), true);
  assert.equal(acceptUpsert('append'), true);
  assert.equal(acceptUpsert('history' as never), false);
});

test('groups: only picked groups pass; sender is named with FlowCat name and role when known', async () => {
  const { senderOf } = await import('./filter.ts');
  const l = listenMap([{ phone: '0501234567', name: 'Ави', role: 'manager' }], [{ jid: '120363@g.us', name: 'Объект Азриэли', note: 'смены' }]);
  const g = keep({ jid: '120363@g.us', tsSec: now }, l, now);
  assert.deepEqual(g, { phone: '120363@g.us', name: 'Объект Азриэли', role: 'group', note: 'смены' });
  assert.equal(keep({ jid: '999@g.us', tsSec: now }, l, now), null, 'unpicked group');
  assert.equal(keep({ jid: '120363@g.us', tsSec: now - 11 * 60 }, l, now), null, 'old');
  assert.equal(senderOf({ participant: '5555@lid', participantAlt: '972501234567@s.whatsapp.net', pushName: 'Avi' }, l), 'Ави · менеджер · 972501234567');
  assert.equal(senderOf({ participant: '972509999999@s.whatsapp.net', pushName: 'Моше' }, l), 'Моше · 972509999999');
  assert.equal(senderOf({ participant: '5555@lid' }, l), 'без имени');
});
