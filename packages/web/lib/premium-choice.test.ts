import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateShiftPremium } from '@scourage/worklog-core';
import { choiceFromValue, choiceToBody } from './premium-choice';

test('a stored value is shown as a choice and sent back as the same value', () => {
  assert.deepEqual(choiceFromValue(''), { mode: 'follow', percent: '' });
  assert.deepEqual(choiceFromValue(undefined), { mode: 'follow', percent: '' });
  assert.deepEqual(choiceFromValue('off'), { mode: 'off', percent: '' });
  assert.deepEqual(choiceFromValue('on:1.75'), { mode: 'on', percent: '175' });
  for (const stored of ['', 'off', 'on:1.5', 'on:1.75', 'on:2']) {
    const sent = validateShiftPremium(JSON.parse(JSON.stringify(choiceToBody(choiceFromValue(stored)))));
    assert.deepEqual(sent, { ok: true, value: stored }, stored);
  }
});

test('"count all hours" with a blank coefficient is 150%; a coefficient outside 150–200% is refused by the server rule', () => {
  const blank = validateShiftPremium(JSON.parse(JSON.stringify(choiceToBody({ mode: 'on', percent: '' }))));
  assert.deepEqual(blank, { ok: true, value: 'on:1.5' });
  assert.equal(validateShiftPremium(JSON.parse(JSON.stringify(choiceToBody({ mode: 'on', percent: '120' })))).ok, false);
  assert.equal(validateShiftPremium(JSON.parse(JSON.stringify(choiceToBody({ mode: 'on', percent: '250' })))).ok, false);
});
