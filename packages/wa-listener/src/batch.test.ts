import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Batcher } from './batch.ts';
import { listenMap } from './filter.ts';

const avi = { phone: '972501234567', name: 'Ави', role: 'manager' };
const dana = { phone: '972501111111', name: 'Дана', role: 'worker' };

test('batcher groups per person, labels Рома, skips Рома-only chats', () => {
  const b = new Batcher();
  b.add(avi, { at: '10:00', from: 'person', text: 'Завтра не приду' });
  b.add(avi, { at: '10:01', from: 'roma', text: 'Почему?' });
  b.add(dana, { at: '10:02', from: 'roma', text: 'Привет' });
  const out = b.flush(listenMap([avi, dana]));
  assert.equal(out.length, 1);
  assert.equal(out[0].person.name, 'Ави');
  assert.deepEqual(out[0].items.map((i) => i.from), ['person', 'roma']);
  assert.deepEqual(b.flush(listenMap([avi, dana])), [], 'flush empties the buffer');
});

test('batcher drops buffered messages of a person removed from the list', () => {
  const b = new Batcher();
  b.add(avi, { at: '10:00', from: 'person', text: 'x' });
  assert.deepEqual(b.flush(listenMap([dana])), []);
});

test('each batch carries Roma\'s latest note about the person', () => {
  const b = new Batcher();
  b.add(avi, { at: '10:00', from: 'person', text: 'Камера не работает' });
  const out = b.flush(listenMap([{ ...avi, note: 'Старший на объекте: сообщает о поломках' }]));
  assert.equal(out[0].person.note, 'Старший на объекте: сообщает о поломках');
});
