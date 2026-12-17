import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES } from './israel-localities.ts';
import { CITIES as REEXPORTED } from './worker-fields.ts';

test('the city list: unique Hebrew values, a bilingual label and an English name for each', () => {
  assert.ok(CITIES.length >= 100, `expected the broad list, got ${CITIES.length}`);
  assert.equal(new Set(CITIES.map((c) => c.value)).size, CITIES.length, 'no duplicate cities');
  for (const c of CITIES) {
    assert.match(c.value, /[א-ת]/, `${c.en} has a Hebrew value`);
    assert.match(c.label, /^[А-Яа-яЁё][^—]* — [א-ת]/, `${c.en}: label is "Русский — עברית"`);
    assert.ok(c.label.endsWith(c.value), `${c.en}: the label ends with the stored value`);
    assert.ok(c.en.trim().length > 0);
  }
});

test('the old short list is still there, in the same order, with the same stored values', () => {
  assert.deepEqual(CITIES.slice(0, 5).map((c) => c.value), ['ירושלים', 'תל אביב-יפו', 'חיפה', 'ראשון לציון', 'פתח תקווה']);
  assert.ok(CITIES.some((c) => c.value === 'ערד' && c.label === 'Арад — ערד'));
  assert.equal(REEXPORTED, CITIES, 'worker-fields still exports the same list');
});
