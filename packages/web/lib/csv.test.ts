import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCsv, csvFileText, UTF8_BOM } from './csv';

test('buildCsv: quotes commas, quotes and line breaks; rows end with CRLF between them', () => {
  assert.equal(buildCsv(['Worker', 'Note'], [['Dana', 'a, b'], ['Moshe', 'say "hi"'], ['Eli', 'two\nlines']]),
    'Worker,Note\r\nDana,"a, b"\r\nMoshe,"say ""hi"""\r\nEli,"two\nlines"');
});

test('csvFileText starts with the UTF-8 BOM so Excel does not garble Hebrew and Russian', () => {
  const text = csvFileText(['Worker', 'Hours'], [['משה כהן', '8'], ['Анна Коэн', '7.5']]);
  assert.equal(text.startsWith(UTF8_BOM), true);
  const bytes = new TextEncoder().encode(text);
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], 'EF BB BF');
  // Decoding the bytes as UTF-8 gives the names back unchanged.
  const decoded = new TextDecoder('utf-8').decode(bytes.slice(3));
  assert.match(decoded, /משה כהן,8/);
  assert.match(decoded, /Анна Коэн,7\.5/);
});
