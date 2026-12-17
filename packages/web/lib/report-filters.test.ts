import { test } from 'node:test';
import assert from 'node:assert/strict';
import { narrowFilters, type SiteWorkerPair } from './report-filters';

const sites = ['A', 'B', 'C', 'D'];
const workers = [{ phone: '1', name: 'Dana' }, { phone: '2', name: 'Moshe' }, { phone: '3', name: 'Eli' }];
// Dana: A and B; Moshe: B; Eli: C. Nobody worked at D.
const pairs: SiteWorkerPair[] = [['1', 'A'], ['1', 'B'], ['2', 'B'], ['3', 'C']];
const run = (selectedSites: string[], selectedPhones: string[], p: SiteWorkerPair[] | null = pairs) =>
  narrowFilters({ pairs: p, sites, workers, selectedSites, selectedPhones });

test('nothing picked: both lists stay complete', () => {
  const r = run([], []);
  assert.deepEqual(r.sites, sites);
  assert.deepEqual(r.workers.map((w) => w.phone), ['1', '2', '3']);
});

test('picking sites leaves only the workers who worked at them', () => {
  assert.deepEqual(run(['B'], []).workers.map((w) => w.phone), ['1', '2']);
  assert.deepEqual(run(['A', 'C'], []).workers.map((w) => w.phone), ['1', '3']);
  assert.deepEqual(run(['D'], []).workers, [], 'a site nobody worked at has no workers');
});

test('picking workers leaves only the sites they worked at', () => {
  assert.deepEqual(run([], ['1']).sites, ['A', 'B']);
  assert.deepEqual(run([], ['2', '3']).sites, ['B', 'C']);
});

test('a pick that no longer fits the other side is dropped; the rest stays', () => {
  const r = run(['A', 'B'], ['2']);
  assert.deepEqual(r.selectedSites, ['B'], 'Moshe never worked at A');
  assert.deepEqual(r.selectedPhones, ['2']);
  assert.deepEqual(r.sites, ['B']);
  const r2 = run(['C'], ['1', '3']);
  assert.deepEqual(r2.selectedPhones, ['3'], 'Dana did not work at C');
});

test('clearing one side restores the other list', () => {
  assert.deepEqual(run([], ['1']).sites, ['A', 'B']);
  assert.deepEqual(run([], []).sites, sites);
});

test('while the pairs are not loaded nothing is narrowed or dropped', () => {
  const r = run(['A'], ['3'], null);
  assert.deepEqual([r.sites, r.selectedSites, r.selectedPhones], [sites, ['A'], ['3']]);
  assert.equal(r.workers.length, 3);
});
