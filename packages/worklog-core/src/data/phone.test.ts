import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizePhone, toE164 } from './phone.ts';

test('strips formatting to digits', () => {
  assert.equal(normalizePhone('+1 (555) 123-0000'), '15551230000');
  assert.equal(normalizePhone('  972-54-555-1234 '), '972545551234');
});

test('drops a leading 00 international prefix', () => {
  assert.equal(normalizePhone('0049 151 23456'), '4915123456');
});

test('empty stays empty', () => {
  assert.equal(normalizePhone(''), '');
});

test('canonicalizes Israeli numbers to 972…', () => {
  assert.equal(normalizePhone('050-123-4567'), '972501234567');
  assert.equal(normalizePhone('0501234567'), '972501234567');
  assert.equal(normalizePhone('+972 50 123 4567'), '972501234567');
  assert.equal(normalizePhone('00972501234567'), '972501234567');
  assert.equal(normalizePhone('972501234567'), '972501234567');
  assert.equal(normalizePhone('15551230000'), '15551230000'); // non-0-leading untouched
});

test('login formats: +972 / 972 / 0 / nothing in front are all the same number', () => {
  for (const s of ['+972559459844', '972559459844', '0559459844', '055-945-9844', '+9720559459844', '559459844', '+972 55 945 9844']) {
    assert.equal(normalizePhone(s), '972559459844', s);
  }
});

test('toE164 prepends + so Telegram auto-links', () => {
  assert.equal(toE164(normalizePhone('050-123-4567')), '+972501234567');
  assert.equal(toE164('972501234567'), '+972501234567');
  assert.equal(toE164(''), '');
});

test('toE164 normalizes input containing spaces and dashes', () => {
  assert.equal(toE164('+972 50-123 4567'), '+972501234567');
  assert.equal(toE164('050-123-4567'), '+0501234567'); // toE164 itself does no local→intl canonicalization
});

test('toE164 does not double-prefix an already-+-prefixed input', () => {
  // The '+' is itself non-digit and gets stripped, then exactly one '+' is re-added
  assert.equal(toE164('+972501234567'), '+972501234567');
  assert.equal(toE164('+972501234567').startsWith('++'), false);
});
