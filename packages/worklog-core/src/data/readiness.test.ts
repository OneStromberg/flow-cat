import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway, rowsToObjects } from '@scourage/sheets-helper';
import { setShiftConfirmation, touchLastSeen, inviteToApp, loadReadiness, buildReadiness } from './readiness.ts';
import { listAssignments } from './shift-assignments.ts';
import { findWorker } from './workers.ts';

const gw = () => createMemoryGateway({
  Workers: [
    ['phone', 'name', 'active', 'teudat_zeut', 'telegram_chat_id', 'last_seen', 'onboarding'],
    ['972500000001', 'Анна', 'yes', '111111111', '', '', ''],
    ['972500000002', 'Борис', 'yes', '222222222', '', '2026-12-01', ''],
    ['972500000003', 'Вера', 'yes', '333333333', '', '', ''],
    ['972500000004', 'Глеб', 'yes', '', '', '', ''],
  ],
  ShiftInstances: [
    ['id', 'template_id', 'location', 'date', 'start', 'end', 'headcount', 'status'],
    ['i1', '', 'Azrieli', '2026-12-03', '08:00', '16:00', '4', 'scheduled'],
    ['i2', '', 'Ayalon', '2026-12-03', '20:00', '06:00', '1', 'cancelled'],
    ['i3', '', 'Azrieli', '2026-12-04', '08:00', '16:00', '1', 'scheduled'],
  ],
  ShiftAssignments: [
    ['instance_id', 'employee_phone', 'source', 'status', 'assigned_at', 'assigned_by', 'rate'],
    ['i1', '972500000001', 'manual', 'assigned', '', '', ''],
    ['i1', '972500000002', 'manual', 'assigned', '', '', ''],
    ['i1', '972500000003', 'manual', 'assigned', '', '', ''],
    ['i1', '972500000004', 'manual', 'assigned', '', '', ''],
    ['i2', '972500000001', 'manual', 'assigned', '', '', ''],
    ['i3', '972500000001', 'manual', 'assigned', '', '', ''],
  ],
  Attendance: [['id', 'instance_id', 'employee_phone', 'date', 'check_in_at', 'status'], ['a1', 'old', '972500000003', '2026-11-01', '2026-11-01T06:00:00Z', 'closed']],
  PushSubscriptions: [['phone', 'endpoint', 'p256dh', 'auth', 'created_at', 'user_agent', 'active']],
});

test('setShiftConfirmation records yes/no on the assignment; refuses a shift the worker is not on', async () => {
  const g = gw();
  assert.equal(await setShiftConfirmation(g, 'i1', '0500000002', 'yes'), true);
  assert.equal(await setShiftConfirmation(g, 'i3', '0500000002', 'yes'), false);
  const a = (await listAssignments(g, { instanceId: 'i1' })).find((x) => x.employeePhone === '972500000002');
  assert.equal(a?.confirmed, 'yes');
  await setShiftConfirmation(g, 'i1', '0500000002', 'no');
  assert.equal((await listAssignments(g, { instanceId: 'i1' })).find((x) => x.employeePhone === '972500000002')?.confirmed, 'no');
});

test('touchLastSeen writes the date once', async () => {
  const g = gw();
  assert.equal(await touchLastSeen(g, '0500000001', '2026-12-02'), true);
  assert.equal(await touchLastSeen(g, '0500000001', '2026-12-02'), false);
  assert.equal((await findWorker(g, '0500000001'))?.lastSeen, '2026-12-02');
});

test('loadReadiness: per shift on the date, skipping cancelled; status confirmed/no/app/noapp', async () => {
  const g = gw();
  await setShiftConfirmation(g, 'i1', '0500000002', 'yes');
  const r = await loadReadiness(g, '2026-12-03');
  assert.equal(r.shifts.length, 1);
  const by = Object.fromEntries(r.shifts[0].people.map((p) => [p.name, p.status]));
  assert.deepEqual(by, { 'Анна': 'noapp', 'Борис': 'confirmed', 'Вера': 'app', 'Глеб': 'noapp' });
  assert.deepEqual(r.counts, { confirmed: 1, declined: 0, app: 1, noapp: 2 });
});

test('buildReadiness text lists places and people with marks', async () => {
  const r = await loadReadiness(gw(), '2026-12-03');
  const text = buildReadiness(r);
  assert.match(text, /Готовность на Чт 03\.12/);
  assert.match(text, /📍 Azrieli 08:00–16:00/);
  assert.match(text, /📵 Анна/);
  assert.match(text, /⏳ Вера/);
});

test('inviteToApp: existing worker with ID goes to the install step; without ID to the password step; app users untouched', async () => {
  const g = gw();
  const a = await inviteToApp(g, '0500000001');
  assert.ok(a.ok);
  const rows = rowsToObjects(await g.readTab('Workers'));
  const anna = rows.find((o) => o.phone === '972500000001')!;
  assert.equal(anna.onboarding, 'password');
  assert.equal(anna.invite_code, a.ok ? a.code : '');
  const again = await inviteToApp(g, '0500000001');
  assert.equal(again.ok && again.code, a.ok && a.code);
  await inviteToApp(g, '0500000004');
  assert.equal(rowsToObjects(await g.readTab('Workers')).find((o) => o.phone === '972500000004')!.onboarding, 'invited');
  assert.deepEqual(await inviteToApp(g, '0500000002'), { ok: false, reason: 'uses_app' });
});
