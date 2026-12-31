import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateShiftPremium } from '@scourage/worklog-core';
import { choiceFromValue, choiceToBody, type PremiumChoice } from './premium-choice';

const saved = (c: PremiumChoice) => validateShiftPremium(JSON.parse(JSON.stringify(choiceToBody(c))));

test('a stored value is shown as a choice and sent back as the same value', () => {
  const place = { shabbat: '', holidays: '', every: false, percent: '' };
  assert.deepEqual(choiceFromValue(''), place);
  assert.deepEqual(choiceFromValue(undefined), place);
  assert.deepEqual(choiceFromValue('off'), { ...place, shabbat: 'off', holidays: 'off' });
  assert.deepEqual(choiceFromValue('holidays:on'), { ...place, holidays: 'on' });
  assert.deepEqual(choiceFromValue('shabbat:off,holidays:on'), { ...place, shabbat: 'off', holidays: 'on' });
  assert.deepEqual(choiceFromValue('on:1.75'), { ...place, every: true, percent: '175' });
  const each = ['', 'on', 'off'].flatMap((s) => ['', 'on', 'off'].map((h) => [s && `shabbat:${s}`, h && `holidays:${h}`].filter(Boolean).join(',')));
  for (const stored of [...each.map((v) => (v === 'shabbat:off,holidays:off' ? 'off' : v)), 'on:1.5', 'on:1.75', 'on:2']) {
    assert.deepEqual(saved(choiceFromValue(stored)), { ok: true, value: stored }, stored);
  }
});

test('"count every hour" with a blank coefficient is 150%; a coefficient outside 150–200% is refused by the server rule', () => {
  const every = (percent: string): PremiumChoice => ({ shabbat: '', holidays: 'off', every: true, percent });
  assert.deepEqual(saved(every('')), { ok: true, value: 'on:1.5' });
  assert.equal(saved(every('120')).ok, false);
  assert.equal(saved(every('250')).ok, false);
});
