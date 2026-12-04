import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsName, fullName } from './full-name';

test('needsName: empty or a single word needs first name + surname', () => {
  assert.equal(needsName(''), true);
  assert.equal(needsName('  Анна '), true);
  assert.equal(needsName('Новый работник'), false);
  assert.equal(needsName('Анна Коэн'), false);
  assert.equal(needsName('אלכסנדר רוגינסקי'), false);
});

test('fullName: both parts required, trimmed, joined with one space, capped', () => {
  assert.equal(fullName(' Анна ', ' Коэн '), 'Анна Коэн');
  assert.equal(fullName('Анна', ''), null);
  assert.equal(fullName('', 'Коэн'), null);
  assert.equal(fullName('1', '2'), null, 'letters required');
  assert.equal(fullName('А'.repeat(60), 'Б'.repeat(60))!.length, 80);
});
