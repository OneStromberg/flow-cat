import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { listWorkerEntries, getEntry, updateEntry } from './entries.ts';
import type { Question } from '../questions/types.ts';
import type { Worker } from '../data/workers.ts';

const HEADER = ['logged_at', 'phone', 'name', 'id', 'place', 'date', 'start', 'end', 'hours', 'locked'];
const seed = () => ({
  WorkLogs: [
    HEADER,
    ['T1', '15551230000', 'John', 'e1', 'Warehouse', '2026-06-19', '08:00', '16:00', '8', ''],
    ['T2', '15551230000', 'John', 'e2', 'Office HQ', '2026-06-20', '09:00', '17:30', '8.5', 'yes'],
    ['T3', '19999999999', 'Maria', 'e3', 'Warehouse', '2026-06-20', '08:00', '12:00', '4', ''],
  ],
});
const worker: Worker = { phone: '15551230000', name: 'John', greeting: '', places: ['Warehouse', 'Office HQ'], active: true, teudatZeut: '1' };
const questions: Question[] = [
  { order: 1, key: 'place', type: 'worker_places', text: 'Where?', options: [], required: true },
  { order: 2, key: 'date', type: 'date', text: 'Day?', options: [], required: true },
  { order: 3, key: 'start', type: 'time', text: 'Start?', options: [], required: true },
  { order: 4, key: 'end', type: 'time', text: 'End?', options: [], required: true },
];
const now = new Date('2026-06-21T09:00:00Z');

test('lists only this worker entries, newest first', async () => {
  const g = createMemoryGateway(seed());
  const entries = await listWorkerEntries(g, '+1 (555) 123-0000');
  assert.equal(entries.length, 2);
  assert.deepEqual(entries.map((e) => e.id), ['e2', 'e1']); // newest (later row) first
  assert.equal(entries[0].locked, true);
});

test('getEntry finds by id', async () => {
  const g = createMemoryGateway(seed());
  assert.equal((await getEntry(g, 'e1'))?.values.place, 'Warehouse');
  assert.equal(await getEntry(g, 'nope'), null);
});

test('updateEntry edits an unlocked owned entry and recomputes hours', async () => {
  const g = createMemoryGateway(seed());
  const r = await updateEntry(g, 'e1', { place: 'Office HQ', date: '2026-06-19', start: '08:00', end: '12:00' }, worker, questions, 'Asia/Jerusalem', now);
  assert.deepEqual(r, { ok: true });
  const e = await getEntry(g, 'e1');
  assert.equal(e?.values.place, 'Office HQ');
  assert.equal(e?.values.hours, '4');
});

test('updateEntry refuses locked, wrong-owner, and not-found', async () => {
  const g = createMemoryGateway(seed());
  assert.deepEqual(await updateEntry(g, 'e2', { place: 'Warehouse', date: '2026-06-20', start: '09:00', end: '10:00' }, worker, questions, 'Asia/Jerusalem', now), { ok: false, reason: 'locked' });
  assert.deepEqual(await updateEntry(g, 'e3', { place: 'Warehouse', date: '2026-06-20', start: '08:00', end: '09:00' }, worker, questions, 'Asia/Jerusalem', now), { ok: false, reason: 'forbidden' });
  assert.deepEqual(await updateEntry(g, 'zzz', {}, worker, questions, 'Asia/Jerusalem', now), { ok: false, reason: 'not_found' });
});

test('listManualEntries: WorkLogs rows in the date range with place/date/start/end and a normalized phone', async () => {
  const { createMemoryGateway: mk } = await import('@scourage/sheets-helper');
  const { listManualEntries } = await import('./entries.ts');
  const gw = mk({ WorkLogs: [['logged_at', 'phone', 'name', 'id', 'place', 'date', 'start', 'end', 'hours'], ['', '0500000003', 'В', 'w1', 'Azrieli', '2026-11-17', '08:00', '16:00', '8'], ['', '0500000003', 'В', 'w2', 'Azrieli', '2026-10-01', '08:00', '16:00', '8']] });
  assert.deepEqual(await listManualEntries(gw, { from: '2026-11-01', to: '2026-11-30' }), [{ id: 'w1', phone: '972500000003', date: '2026-11-17', place: 'Azrieli', start: '08:00', end: '16:00', hours: '8' }]);
});

test('deleteEntry: the entry leaves every list, its row keeps who and when, and new entries still work', async () => {
  const { deleteEntry, listManualEntries } = await import('./entries.ts');
  const g = createMemoryGateway(seed());
  const before = (await g.readTab('WorkLogs')).length;
  assert.equal(await deleteEntry(g, 'e1', '972500000009'), true);
  assert.equal(await deleteEntry(g, 'e1', '972500000009'), false); // gone already
  assert.equal(await getEntry(g, 'e1'), null);
  assert.ok(!(await listManualEntries(g, { from: '0000-01-01', to: '9999-12-31' })).some((e) => e.id === 'e1'));
  const rows = await g.readTab('WorkLogs');
  assert.equal(rows.length, before);
  const row = rows.find((r) => r.includes('e1'))!;
  assert.equal(row[rows[0].indexOf('deleted_by')], '972500000009');
  assert.match(row[rows[0].indexOf('deleted_at')], /^\d{4}-\d{2}-\d{2}T/);
});

test('deleteEntry: finds old rows without an id by the name the list gives them', async () => {
  const { deleteEntry, listManualEntries } = await import('./entries.ts');
  const g = createMemoryGateway({ WorkLogs: [['id', 'phone', 'date', 'place', 'start', 'end', 'hours'], ['', '972500000001', '2026-05-01', 'A', '08:00', '12:00', '4'], ['', '972500000001', '2026-05-02', 'A', '08:00', '12:00', '4']] });
  const list = () => listManualEntries(g, { from: '2026-05-01', to: '2026-05-31' });
  assert.equal(await deleteEntry(g, (await list())[1].id, 'x'), true);
  assert.deepEqual((await list()).map((e) => e.date), ['2026-05-01']);
  assert.equal(await deleteEntry(g, '', 'x'), false);
});
