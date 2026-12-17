import { test } from 'node:test';
import assert from 'node:assert/strict';
import { searchOptions, normalizeForSearch } from './city-search';

const cities = [
  { value: 'תל אביב-יפו', label: 'Тель-Авив — תל אביב-יפו', search: 'Tel Aviv-Yafo' },
  { value: 'תל שבע', label: 'Тель-Шева — תל שבע', search: 'Tel Sheva' },
  { value: 'באר שבע', label: 'Беэр-Шева — באר שבע', search: 'Beer Sheva' },
  { value: 'קריית שמונה', label: 'Кирьят-Шмона — קריית שמונה', search: 'Kiryat Shmona' },
  { value: 'חיפה', label: 'Хайфа — חיפה', search: 'Haifa' },
];
const values = (q: string) => searchOptions(cities, q).map((c) => c.value);

test('normalizeForSearch: case, ё, vowel marks, hyphens and quotes', () => {
  assert.equal(normalizeForSearch('  Тель-Авив '), 'тель авив');
  assert.equal(normalizeForSearch('Ёлка'), 'елка');
  assert.equal(normalizeForSearch('שָׁלוֹם'), 'שלום');
  assert.equal(normalizeForSearch("Be'er  Sheva"), 'be er sheva');
});

test('the first letters find a city in Hebrew, Russian or English', () => {
  assert.deepEqual(values('תל'), ['תל אביב-יפו', 'תל שבע']);
  assert.deepEqual(values('тел'), ['תל אביב-יפו', 'תל שבע']);
  assert.deepEqual(values('tel a'), ['תל אביב-יפו']);
  assert.deepEqual(values('hai'), ['חיפה']);
  assert.deepEqual(values('хай'), ['חיפה']);
});

test('every typed word must start a word of the city; the middle of a word does not match', () => {
  assert.deepEqual(values('беэр ш'), ['באר שבע']);
  assert.deepEqual(values('ева'), [], '"ева" is inside "Шева", not the start of a word');
  assert.deepEqual(values('kiryat sh'), ['קריית שמונה']);
});

test('names that start with the typed text come first; an empty query keeps all', () => {
  assert.deepEqual(values('шева').slice(0, 1), ['תל שבע']);
  assert.equal(values('').length, cities.length);
  assert.equal(values('   ').length, cities.length);
});

test('no match gives an empty list', () => {
  assert.deepEqual(values('zzz'), []);
});
