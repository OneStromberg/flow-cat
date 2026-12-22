import { test } from 'node:test';
import assert from 'node:assert/strict';
import { preferLang, langCookie, LANG_COOKIE, LANG_COOKIE_MAX_AGE } from './lang-cookie';

test('preferLang: a valid cookie wins over the stored language', () => {
  assert.equal(preferLang('he', 'ru'), 'he');
  assert.equal(preferLang('en', ''), 'en');
});

test('preferLang: an empty or unknown cookie falls back to the stored language, then Russian', () => {
  assert.equal(preferLang(undefined, 'en'), 'en');
  assert.equal(preferLang('', 'he'), 'he');
  assert.equal(preferLang('fr', 'en'), 'en');
  assert.equal(preferLang('EN', 'he'), 'he'); // we only ever write lower-case codes
  assert.equal(preferLang(undefined, undefined), 'ru');
});

test('langCookie: short-lived, site-wide, Secure only on https; clearing expires it', () => {
  assert.equal(LANG_COOKIE_MAX_AGE, 60);
  assert.equal(langCookie('he', true), `${LANG_COOKIE}=he; Path=/; Max-Age=60; SameSite=Lax; Secure`);
  assert.equal(langCookie('ru', false), `${LANG_COOKIE}=ru; Path=/; Max-Age=60; SameSite=Lax`);
  assert.equal(langCookie(null, false), `${LANG_COOKIE}=; Path=/; Max-Age=0; SameSite=Lax`);
});
