import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { parseWeeklyTime, parseLocalDateTime, saveRestWindow, listRestWindows, deleteRestWindow, effectiveRestWindows, DEFAULT_WEEKLY } from './rest-windows.ts';

test('parseWeeklyTime / parseLocalDateTime accept the stored formats and refuse the rest', () => {
  assert.deepEqual(parseWeeklyTime('Fri 16:00'), { dow: 5, hhmm: '16:00' });
  assert.deepEqual(parseWeeklyTime('Sun 4:00'), { dow: 0, hhmm: '04:00' });
  assert.equal(parseWeeklyTime('Friday 16:00'), null);
  assert.equal(parseWeeklyTime('Fri 25:00'), null);
  assert.deepEqual(parseLocalDateTime('2026-12-25 16:00'), { date: '2026-12-25', hhmm: '16:00' });
  assert.deepEqual(parseLocalDateTime('2026-12-25T16:00'), { date: '2026-12-25', hhmm: '16:00' });
  assert.equal(parseLocalDateTime('25.12.2026 16:00'), null);
  assert.equal(parseLocalDateTime('2026-13-45 16:00'), null);
});

test('saveRestWindow: a holiday is stored, listed, edited in place and removed', async () => {
  const g = createMemoryGateway({});
  const added = await saveRestWindow(g, { kind: 'holiday', label: 'Passover eve', start: '2027-04-21 16:00', end: '2027-04-22 20:00' });
  assert.equal(added.ok, true);
  const id = added.ok ? added.id : '';
  assert.deepEqual((await listRestWindows(g)).map((w) => [w.id, w.kind, w.label, w.start, w.end, w.multiplier, w.active]),
    [[id, 'holiday', 'Passover eve', '2027-04-21 16:00', '2027-04-22 20:00', 1.5, true]]);
  await saveRestWindow(g, { id, kind: 'holiday', label: 'Passover eve', start: '2027-04-21 15:00', end: '2027-04-22 20:00', multiplier: '2' });
  const [edited] = await listRestWindows(g);
  assert.deepEqual([edited.start, edited.multiplier], ['2027-04-21 15:00', 2]);
  assert.equal((await listRestWindows(g)).length, 1, 'edit does not add a row');
  assert.equal(await deleteRestWindow(g, id), true);
  assert.deepEqual(await listRestWindows(g), []);
});

test('saveRestWindow: the weekly window is one row; saving it again replaces it, and the default no longer applies', async () => {
  const g = createMemoryGateway({});
  assert.deepEqual(effectiveRestWindows(await listRestWindows(g)), [DEFAULT_WEEKLY]);
  await saveRestWindow(g, { kind: 'weekly', label: '', start: 'Fri 17:00', end: 'Sat 20:00' });
  await saveRestWindow(g, { kind: 'weekly', label: '', start: 'Fri 17:30', end: 'Sat 20:00', active: false });
  const saved = await listRestWindows(g);
  assert.equal(saved.length, 1);
  assert.deepEqual([saved[0].start, saved[0].active], ['Fri 17:30', false]);
  assert.deepEqual(effectiveRestWindows(saved), [], 'a saved but switched-off weekly window disables Shabbat hours');
});

test('saveRestWindow validates times, order, label and multiplier', async () => {
  const g = createMemoryGateway({});
  const bad = await saveRestWindow(g, { kind: 'holiday', label: '', start: 'soon', end: '2026-12-25 16:00', multiplier: '9' });
  assert.equal(bad.ok, false);
  if (!bad.ok) assert.deepEqual(Object.keys(bad.errors).sort(), ['label', 'multiplier', 'start']);
  const backwards = await saveRestWindow(g, { kind: 'holiday', label: 'X', start: '2026-12-25 16:00', end: '2026-12-25 10:00' });
  assert.equal(backwards.ok, false);
  if (!backwards.ok) assert.equal(backwards.errors.end, 'The end must be after the start');
  assert.equal((await saveRestWindow(g, { kind: 'weekly', label: '', start: 'Fri 16:00', end: 'Fri 16:00' })).ok, false);
  assert.equal((await saveRestWindow(g, { kind: 'nope', label: '', start: '', end: '' })).ok, false);
  assert.equal((await saveRestWindow(g, { id: 'weekly', kind: 'holiday', label: 'X', start: '2026-12-25 10:00', end: '2026-12-25 18:00' })).ok, false, 'a holiday cannot take the weekly row');
  assert.deepEqual(await listRestWindows(g), []);
});
