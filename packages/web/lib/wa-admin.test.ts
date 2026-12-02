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
