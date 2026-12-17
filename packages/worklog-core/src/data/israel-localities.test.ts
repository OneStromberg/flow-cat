import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES, localityKey } from './israel-localities.ts';
import { OFFICIAL_LOCALITIES } from './israel-localities-official.ts';
import { CITIES as REEXPORTED } from './worker-fields.ts';

const MAIN = CITIES.filter((c) => /[А-Яа-яЁё]/.test(c.label));

test('the official list: the full set from data.gov.il, Hebrew names with an official English name where there is one', () => {
  assert.ok(OFFICIAL_LOCALITIES.length >= 1000, `got ${OFFICIAL_LOCALITIES.length}`);
  assert.equal(new Set(OFFICIAL_LOCALITIES.map(([he]) => he)).size, OFFICIAL_LOCALITIES.length, 'no repeated names');
  for (const [he, en] of OFFICIAL_LOCALITIES) {
    assert.match(he, /^[א-ת][א-ת '"׳״()-]*$/, `${he}: only Hebrew letters, spaces, hyphens, quotes and brackets`);
    if (en) assert.match(en, /^[A-Z][A-Z '.()-]*$/, `${he}: the English name is plain capitals`);
  }
});

test('the city list: the main cities first, then every other official locality, none listed twice', () => {
  assert.ok(CITIES.length >= 1300, `expected the full list, got ${CITIES.length}`);
  assert.equal(new Set(CITIES.map((c) => c.value)).size, CITIES.length, 'no duplicate values');
  assert.equal(new Set(CITIES.map((c) => localityKey(c.value))).size, CITIES.length, 'no locality under two spellings');
  assert.deepEqual(CITIES.slice(0, MAIN.length), MAIN, 'the main cities come first');
  for (const c of CITIES) {
    assert.match(c.value, /[א-ת]/);
    assert.ok(c.label.endsWith(c.value), `${c.value}: the label ends with the stored value`);
  }
  // Every official locality can be picked, under the official spelling or the main list's spelling of it.
  const listed = new Set(CITIES.map((c) => localityKey(c.value)));
  for (const [he] of OFFICIAL_LOCALITIES) assert.ok(listed.has(localityKey(he)), `${he} is in the list`);
});

test('the main cities: Russian label, English name, and each one is a real locality of the official list', () => {
  assert.ok(MAIN.length >= 100, `expected the broad main list, got ${MAIN.length}`);
  const official = new Set(OFFICIAL_LOCALITIES.map(([he]) => localityKey(he)));
  for (const c of MAIN) {
    assert.match(c.label, /^[А-Яа-яЁё][^—]* — [א-ת]/, `${c.en}: label is "Русский — עברית"`);
    assert.ok(c.en.trim().length > 0, `${c.value} has an English name`);
    assert.ok(official.has(localityKey(c.value)), `${c.value} (${c.en}) is not in the official list: a typo in the Hebrew name`);
  }
});

test('the other localities: an English label from the official transliteration, the Hebrew name alone when there is none', () => {
  const byValue = new Map(CITIES.map((c) => [c.value, c]));
  assert.deepEqual(byValue.get('אבו גוש'), { value: 'אבו גוש', label: 'Abu Ghosh — אבו גוש', en: 'Abu Ghosh' });
  assert.equal(byValue.get('חוקוק')?.label, 'Huqoq — חוקוק');
  assert.equal(byValue.get('מעלה גמלא')?.en, "Ma'ale Gamla", 'capitals only after a space, hyphen, dot or bracket');
  assert.deepEqual(byValue.get('סנסנה'), { value: 'סנסנה', label: 'סנסנה', en: '' }, 'no English name in the official list');
});

test('the old short list is still there, in the same order, with the same stored values', () => {
  assert.deepEqual(CITIES.slice(0, 5).map((c) => c.value), ['ירושלים', 'תל אביב-יפו', 'חיפה', 'ראשון לציון', 'פתח תקווה']);
  assert.ok(CITIES.some((c) => c.value === 'ערד' && c.label === 'Арад — ערד'));
  assert.ok(CITIES.some((c) => c.value === 'קריית גת' && c.label === 'Кирьят-Гат — קריית גת'), 'the old spelling stays');
  assert.ok(!CITIES.some((c) => c.value === 'קרית גת'), 'the official single-yod spelling is not listed as a second Kiryat Gat');
  assert.equal(REEXPORTED, CITIES, 'worker-fields still exports the same list');
});

test('localityKey: quotes, hyphens, spaces and a doubled yod do not make a different locality', () => {
  assert.equal(localityKey('קריית גת'), localityKey('קרית גת'));
  assert.equal(localityKey('תל אביב-יפו'), localityKey('תל אביב - יפו'));
  assert.equal(localityKey('סח׳נין'), localityKey("סח'נין"));
  assert.notEqual(localityKey('צוקי ים'), localityKey('צוקים'), 'different localities stay different');
});
