import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ReplyWindow } from './reply-window.ts';
import { keep, listenMap } from './filter.ts';

test('after a send, that person is listened for 10 minutes, then dropped; listened people keep their own entry', () => {
  const w = new ReplyWindow();
  const t = 1_000_000_000_000;
  const listen = listenMap([{ phone: '972500000002', name: 'Борис', role: 'manager', note: 'смены' }]);
  w.open('0500000001', 'Анна', t);
  w.open('972500000002', 'Борис', t);
  const m = w.merged(listen, t + 9 * 60_000);
  assert.equal(m.get('972500000001')?.name, 'Анна');
  assert.match(m.get('972500000001')?.note ?? '', /10 минут/);
  assert.equal(m.get('972500000002')?.note, 'смены', 'listen-list entry wins');
  assert.equal(keep({ jid: '972500000001@s.whatsapp.net', tsSec: (t + 60_000) / 1000 }, m, (t + 60_000) / 1000)?.name, 'Анна');
  assert.equal(w.merged(listen, t + 10 * 60_000 + 1).has('972500000001'), false, 'window closed');
  assert.equal(listen.has('972500000001'), false, 'listen list itself untouched');
});

test('a second send restarts the 10 minutes', () => {
  const w = new ReplyWindow();
  w.open('972500000001', 'Анна', 0);
  w.open('972500000001', 'Анна', 8 * 60_000);
  assert.ok(w.merged(new Map(), 15 * 60_000).has('972500000001'));
});
