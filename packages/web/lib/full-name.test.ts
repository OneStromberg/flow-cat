import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needsName, fullName, splitFullName, nameErrors } from './full-name';

test('splitFullName: first word is the first name, the rest is the last name', () => {
  assert.deepEqual(splitFullName('Анна Коэн'), { first: 'Анна', last: 'Коэн' });
  assert.deepEqual(splitFullName('  Анна   Бен Давид '), { first: 'Анна', last: 'Бен Давид' });
  assert.deepEqual(splitFullName('Анна'), { first: 'Анна', last: '' });
  assert.deepEqual(splitFullName(''), { first: '', last: '' });
  assert.deepEqual(splitFullName(undefined), { first: '', last: '' });
});

test('nameErrors: names each missing part, letters required', () => {
  assert.deepEqual(nameErrors('Анна', 'Коэн'), {});
  assert.deepEqual(nameErrors('', 'Коэн'), { firstName: 'Required' });
  assert.deepEqual(nameErrors('Анна', '  '), { lastName: 'Required' });
  assert.deepEqual(nameErrors('1', undefined), { firstName: 'Required', lastName: 'Required' });
});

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
