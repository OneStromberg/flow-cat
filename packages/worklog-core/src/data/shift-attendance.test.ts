import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shiftAttendance, type ManualEntry } from './shift-attendance.ts';
import type { Attendance } from './attendance.ts';
import type { ShiftInstance } from './shift-instances.ts';

const inst = (id: string, date: string, start = '08:00', end = '16:00', location = 'Azrieli', status = 'scheduled'): ShiftInstance =>
  ({ id, templateId: '', location, date, start, end, headcount: 1, status });
const att = (id: string, instanceId: string, phone: string, status: string): Attendance => ({
  id, instanceId, employeePhone: phone, date: '2026-11-17', checkInAt: '2026-11-17T06:00:00.000Z', checkInLat: '', checkInLng: '', checkInPhoto: '',
  checkInInGeofence: true, checkOutAt: '', checkOutLat: '', checkOutLng: '', checkOutPhoto: '', checkOutInGeofence: true, hours: '', status,
});
const NOW = Date.parse('2026-11-18T12:00:00.000Z');
const TZ = 'Asia/Jerusalem';

test('shiftAttendance: one row per assigned shift — app, manager, manual, missing — plus off-schedule entries', () => {
  const manual: ManualEntry[] = [
    { id: 'w1', phone: '972500000003', date: '2026-11-17', place: ' azrieli ', start: '08:10', end: '16:00', hours: '7.8' },
    { id: 'w2', phone: '972500000003', date: '2026-11-16', place: 'Elsewhere', start: '09:00', end: '12:00', hours: '3' },
  ];
  const rows = shiftAttendance({
    instances: [inst('i1', '2026-11-17'), inst('i2', '2026-11-19'), inst('i3', '2026-11-17', '08:00', '16:00', 'Azrieli', 'cancelled')],
    assignments: [
      { instanceId: 'i1', employeePhone: '972500000001' }, { instanceId: 'i1', employeePhone: '972500000002' },
      { instanceId: 'i1', employeePhone: '972500000003' }, { instanceId: 'i1', employeePhone: '972500000004' },
      { instanceId: 'i2', employeePhone: '972500000001' }, { instanceId: 'i3', employeePhone: '972500000001' },
    ],
    attendance: [att('a1', 'i1', '972500000001', 'closed'), att('a2', 'i1', '972500000002', 'corrected')],
    manual, now: NOW, tz: TZ,
  });
  const by = (phone: string, src: string) => rows.find((r) => r.phone === phone && r.source === src);
  assert.equal(by('972500000001', 'app')?.attendance?.id, 'a1');
  assert.equal(by('972500000002', 'manager')?.attendance?.id, 'a2');
  assert.equal(by('972500000003', 'manual')?.manual?.id, 'w1');
  const miss = by('972500000004', 'missing')!;
  assert.equal(miss.instanceId, 'i1');
  assert.equal(miss.start, '08:00');
  assert.equal(miss.ended, true);
  assert.equal(by('972500000003', 'extra')?.manual?.id, 'w2', 'manual entry with no shift is still listed');
  assert.ok(!rows.some((r) => r.instanceId === 'i2'), 'shift not started yet: no row');
  assert.ok(!rows.some((r) => r.instanceId === 'i3' && r.source === 'missing'), 'cancelled shift: no row');
  assert.equal(rows.length, 5);
});

test('shiftAttendance: a record for a shift the worker is no longer assigned to still shows; open check-in is app, not ended', () => {
  const rows = shiftAttendance({
    instances: [inst('i1', '2026-11-18', '10:00', '22:00')],
    assignments: [],
    attendance: [{ ...att('a9', 'i1', '972500000001', 'open'), date: '2026-11-18' }],
    manual: [], now: NOW, tz: TZ,
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source, 'app');
  assert.equal(rows[0].ended, false);
  assert.equal(rows[0].location, 'Azrieli');
});

test('recordPerSchedule: writes the planned times as a manager record; refuses unassigned, unfinished, cancelled and doubles', async () => {
  const { createMemoryGateway, rowsToObjects } = await import('@scourage/sheets-helper');
  const { recordPerSchedule } = await import('./shift-attendance.ts');
  const gw = createMemoryGateway({
    ShiftInstances: [['id', 'template_id', 'location', 'date', 'start', 'end', 'headcount', 'status'],
      ['n1', '', 'Azrieli', '2026-11-17', '22:00', '06:00', '1', 'scheduled'], ['f1', '', 'Azrieli', '2026-11-18', '10:00', '22:00', '1', 'scheduled'], ['c1', '', 'Azrieli', '2026-11-16', '08:00', '16:00', '1', 'cancelled']],
    ShiftAssignments: [['instance_id', 'employee_phone', 'source', 'status'], ['n1', '972500000001', 'manual', 'assigned'], ['f1', '972500000001', 'manual', 'assigned'], ['c1', '972500000001', 'manual', 'assigned']],
    Attendance: [['id', 'instance_id', 'employee_phone', 'date', 'check_in_at', 'check_out_at', 'hours', 'status']],
  });
  const p = (instanceId: string, phone = '972500000001') => recordPerSchedule(gw, { instanceId, phone, now: NOW, tz: TZ });
  assert.equal((await p('n1', '972500000009')).ok, false, 'not assigned');
  assert.equal((await p('f1')).ok, false, 'not finished yet');
  assert.equal((await p('c1')).ok, false, 'cancelled');
  assert.equal((await p('n1')).ok, true);
  const [a] = rowsToObjects(await gw.readTab('Attendance'));
  assert.equal(a.check_in_at, '2026-11-17T20:00:00.000Z');
  assert.equal(a.check_out_at, '2026-11-18T04:00:00.000Z', 'night shift ends the next day');
  assert.equal(a.hours, '8');
  assert.equal(a.status, 'corrected');
  assert.equal((await p('n1')).ok, false, 'already recorded');
});
