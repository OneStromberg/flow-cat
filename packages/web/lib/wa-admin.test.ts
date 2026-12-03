import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWaAdminBody } from './wa-admin';

test('add needs a phone and Roma\'s note; role limited to worker/manager; name optional', () => {
  assert.deepEqual(parseWaAdminBody({ action: 'add', phone: '050-1234567', note: 'Больничные' }), { action: 'add', phone: '050-1234567', name: '', role: 'worker', note: 'Больничные' });
  assert.deepEqual(parseWaAdminBody({ action: 'add', phone: '0501234567', name: ' Ави ', role: 'manager', note: ' Жалобы с объекта ' }), { action: 'add', phone: '0501234567', name: 'Ави', role: 'manager', note: 'Жалобы с объекта' });
  assert.ok('error' in parseWaAdminBody({ action: 'add', phone: '0501234567', note: '  ' }), 'note required');
  assert.deepEqual(parseWaAdminBody({ action: 'note', phone: '0501234567', note: 'Новое' }), { action: 'note', phone: '0501234567', note: 'Новое' });
  assert.ok('error' in parseWaAdminBody({ action: 'add', phone: '0501234567', role: 'admin', note: 'x' }));
  assert.ok('error' in parseWaAdminBody({ action: 'add' }));
});

test('remove and toggle need a phone; unknown action refused', () => {
  assert.deepEqual(parseWaAdminBody({ action: 'remove', phone: '0501234567' }), { action: 'remove', phone: '0501234567' });
  assert.deepEqual(parseWaAdminBody({ action: 'toggle', phone: '0501234567', on: true }), { action: 'toggle', phone: '0501234567', on: true });
  assert.ok('error' in parseWaAdminBody({ action: 'remove' }));
  assert.ok('error' in parseWaAdminBody({ action: 'toggle', phone: '1', on: 'yes' }));
  assert.ok('error' in parseWaAdminBody({ action: 'wipe' }));
});

test('groups: add needs a group id, name and note; note and remove need the id', () => {
  assert.deepEqual(parseWaAdminBody({ action: 'group_add', jid: '1@g.us', name: ' Объект ', note: ' Смены ' }), { action: 'group_add', jid: '1@g.us', name: 'Объект', note: 'Смены' });
  assert.ok('error' in parseWaAdminBody({ action: 'group_add', jid: '1@g.us', name: 'Объект', note: '' }));
  assert.ok('error' in parseWaAdminBody({ action: 'group_add', jid: '0501234567', name: 'x', note: 'y' }));
  assert.deepEqual(parseWaAdminBody({ action: 'group_note', jid: '1@g.us', note: 'Новое' }), { action: 'group_note', jid: '1@g.us', note: 'Новое' });
  assert.deepEqual(parseWaAdminBody({ action: 'group_remove', jid: '1@g.us' }), { action: 'group_remove', jid: '1@g.us' });
});

test('a save button always answers: what is missing, in plain Russian', async () => {
  const { waFormProblem } = await import('./wa-admin');
  assert.equal(waFormProblem({ phone: '', note: 'x' }), 'Впишите номер телефона');
  assert.equal(waFormProblem({ phone: '050', note: ' ' }), 'Напишите, что мы ждём от этого человека');
  assert.equal(waFormProblem({ phone: '050', note: 'x', needName: true, name: '' }), 'Впишите имя');
  assert.equal(waFormProblem({ phone: '050', note: 'x' }), '');
  assert.equal(waFormProblem({ group: '', note: 'x' }), 'Выберите группу');
  assert.equal(waFormProblem({ group: '1@g.us', note: '' }), 'Напишите, что мы ждём от этой группы');
  assert.equal(waFormProblem({ group: '1@g.us', note: 'x' }), '');
});

test('send switch: on/off only, no phone needed', () => {
  assert.deepEqual(parseWaAdminBody({ action: 'send', on: true }), { action: 'send', on: true });
  assert.deepEqual(parseWaAdminBody({ action: 'send', on: false }), { action: 'send', on: false });
  assert.ok('error' in parseWaAdminBody({ action: 'send', on: 'yes' }));
});
