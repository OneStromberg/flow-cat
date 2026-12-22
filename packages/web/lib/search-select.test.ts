import { test } from 'node:test';
import assert from 'node:assert/strict';
import { filterPick, matchesSearch, sortByLabel } from './search-select';

const opts = [
  { value: '1', label: 'קניון הדקל' },
  { value: '2', label: 'Demo Site B' },
  { value: '3', label: 'Склад Север' },
  { value: '4', label: 'בניין משרדים אלון' },
  { value: '5', label: 'Demo Site A' },
  { value: '6', label: 'Site 10' },
  { value: '7', label: 'Site 2' },
];

test('sortByLabel: Hebrew, then Latin, then Cyrillic, each alphabetical', () => {
  const sorted = sortByLabel(opts).map((o) => o.label);
  assert.deepEqual(sorted.slice(0, 2), ['בניין משרדים אלון', 'קניון הדקל']);
  assert.deepEqual(sorted.slice(2, 6), ['Demo Site A', 'Demo Site B', 'Site 2', 'Site 10']);
  assert.equal(sorted[6], 'Склад Север');
});

test('sortByLabel does not change the input array', () => {
  const copy = opts.map((o) => o.label);
  sortByLabel(opts);
  assert.deepEqual(opts.map((o) => o.label), copy);
});

test('filterPick finds names by any word, in any script', () => {
  assert.deepEqual(filterPick(opts, 'site b').map((o) => o.value), ['2']);
  assert.deepEqual(filterPick(opts, 'север').map((o) => o.value), ['3']);
  assert.deepEqual(filterPick(opts, 'אלון').map((o) => o.value), ['4']);
});

test('filterPick: empty text lists everything, no match lists nothing', () => {
  assert.equal(filterPick(opts, '').length, opts.length);
  assert.equal(filterPick(opts, 'zzz').length, 0);
});

test('matchesSearch: every typed word starts a word of some field', () => {
  const row = ['אבי מזרחי', 'קניון הדקל', '0500000003'];
  assert.equal(matchesSearch(row, 'אבי'), true);
  assert.equal(matchesSearch(row, 'אבי קניון'), true); // worker and place together
  assert.equal(matchesSearch(row, '050'), true);
  assert.equal(matchesSearch(row, 'דקל'), false); // the middle of a word does not count
  assert.equal(matchesSearch(['Алексей Петров', 'Demo Site B'], 'петр site'), true);
  assert.equal(matchesSearch(['Алёна'], 'алена'), true);
});

test('matchesSearch: empty text matches every row', () => {
  assert.equal(matchesSearch(['Demo Site A'], ''), true);
  assert.equal(matchesSearch(['Demo Site A'], '   '), true);
});
