import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { listLeave } from './leave.ts';
import { listAssignments } from './shift-assignments.ts';
import {
  normalizeRequestedDates, dateRanges, createCallDayOff, shiftsOnDates, decideCallDayOff,
  coverCandidates, claimCover, listCoverRequests,
} from './day-off.ts';

const W = '972501111111'; // worker taking the day off
const A = '972502222222'; // possible cover
const B = '972503333333'; // possible cover, busy

function gw() {
  return createMemoryGateway({
    ShiftInstances: [
      ['id', 'template_id', 'location', 'date', 'start', 'end', 'headcount', 'status', 'generated_at'],
      ['i1', 't1', 'Rishon', '2026-12-03', '08:00', '16:00', '1', 'scheduled', ''],
      ['i2', 't1', 'Rishon', '2026-12-04', '08:00', '16:00', '1', 'scheduled', ''],
      ['i3', 't2', 'Lod', '2026-12-03', '09:00', '17:00', '1', 'scheduled', ''],
    ],
    ShiftAssignments: [
      ['instance_id', 'employee_phone', 'source', 'status', 'assigned_at', 'assigned_by', 'rate'],
      ['i1', W, 'manual', 'assigned', '', '', ''],
      ['i2', W, 'manual', 'assigned', '', '', ''],
      ['i3', B, 'manual', 'assigned', '', '', ''],
    ],
  });
}

test('normalizeRequestedDates fixes the year, dedupes, sorts', () => {
  assert.deepEqual(normalizeRequestedDates(['2025-12-04', '2025-12-03', '2025-12-03'], '2026-11-28'), ['2026-12-03', '2026-12-04']);
  assert.deepEqual(normalizeRequestedDates('2024-01-05', '2026-11-28'), ['2027-01-05']); // already passed this year → next year
  assert.deepEqual(normalizeRequestedDates(['завтра', null], '2026-11-28'), []);
});

test('dateRanges splits non-consecutive dates', () => {
  assert.deepEqual(dateRanges(['2026-12-03', '2026-12-04', '2026-12-07']), [
    { from: '2026-12-03', to: '2026-12-04' },
    { from: '2026-12-07', to: '2026-12-07' },
  ]);
});

test('call day-off: pending leave → approve removes shifts and opens covers; second decision is a no-op', async () => {
  const g = gw();
  const ids = await createCallDayOff(g, { callId: 'c1', phone: W, dates: ['2026-12-03', '2026-12-04'], reason: 'болеет' });
  assert.equal(ids.length, 1);
  assert.equal((await listLeave(g, { employeePhone: W }))[0].status, 'pending');
  assert.deepEqual((await shiftsOnDates(g, W, ['2026-12-03', '2026-12-04'])).map((i) => i.id), ['i1', 'i2']);

  const d = await decideCallDayOff(g, 'c1', true);
  assert.equal(d.ok, true);
  if (!d.ok) return;
  assert.deepEqual(d.covers.map((c) => c.instance.id), ['i1', 'i2']);
  assert.equal((await listLeave(g, { employeePhone: W }))[0].status, 'approved');
  assert.equal((await listAssignments(g, { employeePhone: W })).length, 0);
  assert.equal((await listCoverRequests(g)).filter((c) => c.status === 'open').length, 2);

  assert.deepEqual(await decideCallDayOff(g, 'c1', false), { ok: false, reason: 'already_decided' });
  assert.deepEqual(await decideCallDayOff(g, 'nope', true), { ok: false, reason: 'not_found' });
});

test('deny keeps the shifts', async () => {
  const g = gw();
  await createCallDayOff(g, { callId: 'c2', phone: W, dates: ['2026-12-03'], reason: '' });
  const d = await decideCallDayOff(g, 'c2', false);
  assert.equal(d.ok && d.covers.length, 0);
  assert.equal((await listLeave(g, { employeePhone: W }))[0].status, 'denied');
  assert.equal((await listAssignments(g, { employeePhone: W })).length, 2);
});

test('coverCandidates: excludes requester, busy, no-telegram; prefers the place', () => {
  const mk = (phone: string, places: string[], tg = 'x') => ({ phone, name: phone, greeting: '', places, active: true, teudatZeut: '', telegramChatId: tg });
  const inst = { id: 'i1', templateId: 't1', location: 'Rishon', date: '2026-12-03', start: '08:00', end: '16:00', headcount: 1, status: 'scheduled' };
  const i3 = { ...inst, id: 'i3', location: 'Lod', start: '09:00', end: '17:00' };
  const ctx = {
    excludePhone: W,
    assignments: [{ instanceId: 'i3', employeePhone: B, source: '', status: 'assigned', rate: '' }],
    instancesById: new Map([['i1', inst], ['i3', i3]]),
    approvedLeaves: [],
  };
  const workers = [mk(W, ['Rishon']), mk(A, ['Rishon']), mk(B, ['Rishon']), mk('972504444444', ['Lod']), mk('972505555555', ['Rishon'], '')];
  assert.deepEqual(coverCandidates(workers, inst, ctx).map((w) => w.phone), [A]);
  // nobody lists the place → everyone eligible
  assert.deepEqual(coverCandidates([mk(A, []), mk('972504444444', ['Lod'])], inst, ctx).map((w) => w.phone), [A, '972504444444']);
});

test('claimCover: first tap wins and is assigned, second gets taken', async () => {
  const g = gw();
  await createCallDayOff(g, { callId: 'c3', phone: W, dates: ['2026-12-03'], reason: '' });
  const d = await decideCallDayOff(g, 'c3', true);
  assert.ok(d.ok);
  if (!d.ok) return;
  const coverId = d.covers[0].cover.id;
  const first = await claimCover(g, coverId, A);
  assert.equal(first.ok, true);
  assert.deepEqual(await claimCover(g, coverId, B), { ok: false, reason: 'taken' });
  assert.deepEqual((await listAssignments(g, { instanceId: 'i1' })).map((a) => a.employeePhone), [A]);
  assert.equal((await listCoverRequests(g))[0].filledBy, A);
  assert.deepEqual(await claimCover(g, 'cv_missing', A), { ok: false, reason: 'not_found' });
});
