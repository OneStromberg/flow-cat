import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CITIES, localityKey, cityOptions, cityName, canonicalCity } from './israel-localities.ts';
import { OFFICIAL_LOCALITIES } from './israel-localities-official.ts';
import { CITIES as REEXPORTED } from './worker-fields.ts';

const MAIN = CITIES.filter((c) => c.ru);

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
  for (const c of CITIES) assert.match(c.value, /[א-ת]/);
  // Every official locality can be picked, under the official spelling or the main list's spelling of it.
  const listed = new Set(CITIES.map((c) => localityKey(c.value)));
  for (const [he] of OFFICIAL_LOCALITIES) assert.ok(listed.has(localityKey(he)), `${he} is in the list`);
});

test('the main cities: Russian and English names, and each one is a real locality of the official list', () => {
  assert.ok(MAIN.length >= 100, `expected the broad main list, got ${MAIN.length}`);
  const official = new Set(OFFICIAL_LOCALITIES.map(([he]) => localityKey(he)));
  for (const c of MAIN) {
    assert.match(c.ru, /^[А-Яа-яЁё]/, `${c.en}: the Russian name is in Cyrillic`);
    assert.ok(c.en.trim().length > 0, `${c.value} has an English name`);
    assert.ok(official.has(localityKey(c.value)), `${c.value} (${c.en}) is not in the official list: a typo in the Hebrew name`);
  }
});

test('the other localities: the official English transliteration, no Russian name, nothing made up', () => {
  const byValue = new Map(CITIES.map((c) => [c.value, c]));
  assert.deepEqual(byValue.get('אבו גוש'), { value: 'אבו גוש', ru: '', en: 'Abu Ghosh' });
  assert.equal(byValue.get('חוקוק')?.en, 'Huqoq');
  assert.equal(byValue.get('מעלה גמלא')?.en, "Ma'ale Gamla", 'capitals only after a space, hyphen, dot or bracket');
  assert.deepEqual(byValue.get('סנסנה'), { value: 'סנסנה', ru: '', en: '' }, 'no English name in the official list');
  assert.equal(CITIES.filter((c) => !c.ru).every((c) => c.ru === ''), true);
});

test('the old short list is still there, in the same order, with the same stored values', () => {
  assert.deepEqual(CITIES.slice(0, 5).map((c) => c.value), ['ירושלים', 'תל אביב-יפו', 'חיפה', 'ראשון לציון', 'פתח תקווה']);
  assert.ok(CITIES.some((c) => c.value === 'ערד' && c.ru === 'Арад'));
  assert.ok(CITIES.some((c) => c.value === 'קריית גת' && c.ru === 'Кирьят-Гат'), 'the old spelling stays');
  assert.ok(!CITIES.some((c) => c.value === 'קרית גת'), 'the official single-yod spelling is not listed as a second Kiryat Gat');
  assert.equal(REEXPORTED, CITIES, 'worker-fields still exports the same list');
});

test('city names follow the language of the user: Hebrew, Russian or English', () => {
  const he = new Map(cityOptions('he').map((o) => [o.value, o.label]));
  const ru = new Map(cityOptions('ru').map((o) => [o.value, o.label]));
  const en = new Map(cityOptions('en').map((o) => [o.value, o.label]));
  assert.deepEqual([he.get('ירושלים'), ru.get('ירושלים'), en.get('ירושלים')], ['ירושלים', 'Иерусалим', 'Jerusalem']);
  assert.deepEqual([he.get('אבו גוש'), ru.get('אבו גוש'), en.get('אבו גוש')], ['אבו גוש', 'Abu Ghosh', 'Abu Ghosh'], 'no Russian name: the English one is shown, not an invented one');
  assert.deepEqual([he.get('סנסנה'), ru.get('סנסנה'), en.get('סנסנה')], ['סנסנה', 'סנסנה', 'סנסנה'], 'no English name either: the Hebrew one');
  assert.equal(cityName(CITIES[0], 'he'), 'ירושלים');
});

test('every option keeps the stored Hebrew value, can be found in any language, and no two read the same', () => {
  for (const lang of ['he', 'ru', 'en'] as const) {
    const options = cityOptions(lang);
    assert.equal(options.length, CITIES.length);
    assert.deepEqual(options.map((o) => o.value), CITIES.map((c) => c.value), `${lang}: the stored values are the Hebrew names`);
    assert.equal(new Set(options.map((o) => o.label)).size, options.length, `${lang}: two cities never show the same name`);
  }
  const jerusalem = cityOptions('he')[0];
  assert.equal(jerusalem.search, 'Иерусалим Jerusalem', 'a Hebrew-language user can still type the Russian or English name');
  assert.equal(cityOptions('en')[0].search, 'Иерусалим Jerusalem');
});

test('canonicalCity: the listed spelling of a city, whatever spelling it was saved with', () => {
  assert.equal(canonicalCity('קריית גת'), 'קריית גת');
  assert.equal(canonicalCity('קרית גת'), 'קריית גת', 'the single-yod spelling is the same city');
  assert.equal(canonicalCity(' תל אביב - יפו '), 'תל אביב-יפו');
  assert.equal(canonicalCity('אבו גוש'), 'אבו גוש');
  assert.equal(canonicalCity('Atlantis'), null);
  assert.equal(canonicalCity(''), null);
});

test('localityKey: quotes, hyphens, spaces and a doubled yod do not make a different locality', () => {
  assert.equal(localityKey('קריית גת'), localityKey('קרית גת'));
  assert.equal(localityKey('תל אביב-יפו'), localityKey('תל אביב - יפו'));
  assert.equal(localityKey('סח׳נין'), localityKey("סח'נין"));
  assert.notEqual(localityKey('צוקי ים'), localityKey('צוקים'), 'different localities stay different');
});
