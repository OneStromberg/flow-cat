import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway, queryRows, type SheetsGateway } from '@scourage/sheets-helper';
import { listInstances } from './shift-instances.ts';
import { listAssignments } from './shift-assignments.ts';
import { listAttendance } from './attendance.ts';

test('filtered list lookups use queryRows instead of reading whole tabs', async () => {
  const mem = createMemoryGateway({
    ShiftInstances: [['id','template_id','location','date','start','end','headcount','status','generated_at'],
      ['a','t','P','2026-01-01','08:00','16:00','1','scheduled',''], ['b','t','P','2026-12-08','08:00','16:00','1','scheduled','']],
    ShiftAssignments: [['instance_id','employee_phone','source','status','assigned_at','assigned_by'],
      ['a','972500000001','manual','assigned','',''], ['b','972500000002','manual','assigned','','']],
    Attendance: [['id','instance_id','employee_phone','date','check_in_at','check_in_lat','check_in_lng','check_in_photo','check_in_in_geofence','check_out_at','check_out_lat','check_out_lng','check_out_photo','check_out_in_geofence','hours','status'],
      ['x1','a','972500000001','2026-01-01','','','','','','','','','','','','open'],
      ['x2','b','972500000002','2026-12-08','','','','','','','','','','','','open']],
  });
  const full: string[] = [];
  const g: SheetsGateway = { ...mem, readTab: async (t) => { full.push(t); return mem.readTab(t); }, queryRows: (t, q) => queryRows(mem, t, q) };
  assert.deepEqual((await listInstances(g, { from: '2026-12-01', to: '2026-12-31' })).map((i) => i.id), ['b']);
  assert.deepEqual((await listAssignments(g, { instanceId: 'b' })).map((a) => a.employeePhone), ['972500000002']);
  assert.deepEqual((await listAssignments(g, { employeePhone: '972500000001' })).map((a) => a.instanceId), ['a']);
  assert.deepEqual((await listAttendance(g, { from: '2026-12-01', to: '2026-12-31' })).map((a) => a.id), ['x2']);
  assert.deepEqual((await listAttendance(g, { instanceId: 'a', employeePhone: '972500000001' })).map((a) => a.id), ['x1']);
  assert.deepEqual((await listAttendance(g, { employeePhone: '972500000002' })).map((a) => a.id), ['x2']);
  assert.deepEqual(full, []);
});
