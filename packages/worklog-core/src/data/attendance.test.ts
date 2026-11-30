import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway, rowsToObjects } from '@scourage/sheets-helper';
import { distanceMeters, withinGeofence, hoursBetween, checkIn, checkOut, listAttendance, adminCorrect } from './attendance.ts';

test('distanceMeters ~ haversine (Tel Aviv ~ 1 deg lat ≈ 111km)', () => {
  const d = distanceMeters(32.0, 34.0, 33.0, 34.0);
  assert.ok(Math.abs(d - 111195) < 500); // ~111 km
  assert.ok(distanceMeters(32.08, 34.78, 32.08, 34.78) < 1); // same point ~ 0
});
test('withinGeofence', () => {
  assert.equal(withinGeofence(80, 100), true);
  assert.equal(withinGeofence(120, 100), false);
});
test('hoursBetween (absolute timestamps, overnight needs no special case)', () => {
  assert.equal(hoursBetween('2026-07-01T22:00:00.000Z', '2026-07-02T06:00:00.000Z'), 8);
  assert.equal(hoursBetween('2026-07-01T08:00:00.000Z', '2026-07-01T16:30:00.000Z'), 8.5);
  assert.equal(hoursBetween('bad', '2026-07-01T16:00:00.000Z'), 0);
});
function gw() {
  return createMemoryGateway({
    ShiftInstances: [['id','template_id','location','date','start','end','headcount','status','generated_at'],
      ['tpl_1_20260701','tpl_1','Site A','2026-07-01','22:00','06:00','2','scheduled','']],
    Attendance: [['id','instance_id','employee_phone','date','check_in_at','check_in_lat','check_in_lng','check_in_photo','check_in_in_geofence','check_out_at','check_out_lat','check_out_lng','check_out_photo','check_out_in_geofence','hours','status']],
  });
}
test('checkIn then checkOut computes hours and closes; double check-in rejected', async () => {
  const g = gw();
  const ci = await checkIn(g, { instanceId:'tpl_1_20260701', employeePhone:'15551230000', at:'2026-07-01T22:00:00.000Z', lat:'32.08', lng:'34.78', photo:'', inGeofence:true });
  assert.equal(ci.ok, true);
  const dup = await checkIn(g, { instanceId:'tpl_1_20260701', employeePhone:'15551230000', at:'2026-07-01T22:05:00.000Z', lat:'32.08', lng:'34.78', photo:'', inGeofence:true });
  assert.equal(dup.ok, false);
  const co = await checkOut(g, { instanceId:'tpl_1_20260701', employeePhone:'15551230000', at:'2026-07-02T06:00:00.000Z', lat:'32.08', lng:'34.78', photo:'', inGeofence:true });
  assert.equal(co.ok, true); if (co.ok) assert.equal(co.hours, '8');
  const list = await listAttendance(g, { employeePhone:'15551230000' });
  assert.equal(list.length, 1); assert.equal(list[0].status, 'closed'); assert.equal(list[0].hours, '8');
  const again = await checkIn(g, { instanceId:'tpl_1_20260701', employeePhone:'15551230000', at:'2026-07-02T06:10:00.000Z', lat:'32.08', lng:'34.78', photo:'', inGeofence:true });
  assert.deepEqual(again, { ok: false, error: 'already finished' });
});
test('checkIn: refused while another shift is still open', async () => {
  const g = createMemoryGateway({
    ShiftInstances: [['id','template_id','location','date','start','end','headcount','status','generated_at'],
      ['a','t','Site A','2026-07-01','08:00','16:00','1','scheduled',''],
      ['b','t','Site B','2026-07-01','09:00','17:00','1','scheduled','']],
    Attendance: [['id','instance_id','employee_phone','date','check_in_at','check_in_lat','check_in_lng','check_in_photo','check_in_in_geofence','check_out_at','check_out_lat','check_out_lng','check_out_photo','check_out_in_geofence','hours','status']],
  });
  assert.equal((await checkIn(g, { instanceId:'a', employeePhone:'p1', at:'2026-07-01T08:00:00.000Z', lat:'', lng:'', photo:'', inGeofence:true })).ok, true);
  assert.deepEqual(await checkIn(g, { instanceId:'b', employeePhone:'p1', at:'2026-07-01T09:00:00.000Z', lat:'', lng:'', photo:'', inGeofence:true }), { ok: false, error: 'open elsewhere' });
  // a day later the forgotten shift no longer blocks
  assert.equal((await checkIn(g, { instanceId:'b', employeePhone:'p1', at:'2026-07-02T08:30:00.000Z', lat:'', lng:'', photo:'', inGeofence:true })).ok, true);
});
test('checkOut: early arrival is paid from the scheduled start; leaving before the start pays 0', async () => {
  const g = gw();
  await checkIn(g, { instanceId:'tpl_1_20260701', employeePhone:'p1', at:'2026-07-01T21:30:00.000Z', lat:'', lng:'', photo:'', inGeofence:true });
  const co = await checkOut(g, { instanceId:'tpl_1_20260701', employeePhone:'p1', at:'2026-07-02T06:00:00.000Z', lat:'', lng:'', photo:'', inGeofence:true, paidFrom:'2026-07-01T22:00:00.000Z' });
  assert.deepEqual(co, { ok: true, hours: '8' });
  await checkIn(g, { instanceId:'tpl_1_20260701', employeePhone:'p2', at:'2026-07-01T20:00:00.000Z', lat:'', lng:'', photo:'', inGeofence:true });
  const gone = await checkOut(g, { instanceId:'tpl_1_20260701', employeePhone:'p2', at:'2026-07-01T21:00:00.000Z', lat:'', lng:'', photo:'', inGeofence:true, paidFrom:'2026-07-01T22:00:00.000Z' });
  assert.deepEqual(gone, { ok: true, hours: '0' });
});
test('adminCorrect uses an explicit hours override on a closed row', async () => {
  const g = createMemoryGateway({ Attendance: [
    ['id','instance_id','employee_phone','date','check_in_at','check_in_lat','check_in_lng','check_in_photo','check_in_in_geofence','check_out_at','check_out_lat','check_out_lng','check_out_photo','check_out_in_geofence','hours','status'],
    ['a1','i1','p1','2026-07-01','2026-07-01T08:00:00.000Z','','','','no','2026-07-01T16:00:00.000Z','','','','no','8','closed'],
  ]});
  const r = await adminCorrect(g, 'a1', { hours: '5' });
  assert.equal(r.ok, true);
  const row = rowsToObjects(g.dump()['Attendance']).find((o) => o.id === 'a1');
  assert.ok(row);
  assert.equal(row.hours, '5');
});
test('adminCorrect: empty checkOutAt does not blank the existing timestamp or corrupt hours', async () => {
  const g = createMemoryGateway({ Attendance: [
    ['id','instance_id','employee_phone','date','check_in_at','check_in_lat','check_in_lng','check_in_photo','check_in_in_geofence','check_out_at','check_out_lat','check_out_lng','check_out_photo','check_out_in_geofence','hours','status'],
    ['a1','i1','p1','2026-07-01','2026-07-01T08:00:00.000Z','','','','no','2026-07-01T16:00:00.000Z','','','','no','8','closed'],
  ]});
  const r = await adminCorrect(g, 'a1', { checkOutAt: '' });
  assert.equal(r.ok, true);
  const row = rowsToObjects(g.dump()['Attendance']).find((o) => o.id === 'a1');
  assert.ok(row);
  assert.equal(row.check_out_at, '2026-07-01T16:00:00.000Z');
  assert.equal(row.hours, '8');
  assert.equal(row.status, 'corrected');
});
test('adminCorrect: a valid checkOutAt updates the timestamp and recomputes hours', async () => {
  const g = createMemoryGateway({ Attendance: [
    ['id','instance_id','employee_phone','date','check_in_at','check_in_lat','check_in_lng','check_in_photo','check_in_in_geofence','check_out_at','check_out_lat','check_out_lng','check_out_photo','check_out_in_geofence','hours','status'],
    ['a1','i1','p1','2026-07-01','2026-07-01T08:00:00.000Z','','','','no','2026-07-01T16:00:00.000Z','','','','no','8','closed'],
  ]});
  const r = await adminCorrect(g, 'a1', { checkOutAt: '2026-07-01T18:30:00.000Z' });
  assert.equal(r.ok, true);
  const row = rowsToObjects(g.dump()['Attendance']).find((o) => o.id === 'a1');
  assert.ok(row);
  assert.equal(row.check_out_at, '2026-07-01T18:30:00.000Z');
  assert.equal(row.hours, '10.5');
  assert.equal(row.status, 'corrected');
});
test('adminCorrect: explicit hours still wins over recomputation from timestamps', async () => {
  const g = createMemoryGateway({ Attendance: [
    ['id','instance_id','employee_phone','date','check_in_at','check_in_lat','check_in_lng','check_in_photo','check_in_in_geofence','check_out_at','check_out_lat','check_out_lng','check_out_photo','check_out_in_geofence','hours','status'],
    ['a1','i1','p1','2026-07-01','2026-07-01T08:00:00.000Z','','','','no','2026-07-01T16:00:00.000Z','','','','no','8','closed'],
  ]});
  const r = await adminCorrect(g, 'a1', { checkOutAt: '2026-07-01T18:30:00.000Z', hours: '5' });
  assert.equal(r.ok, true);
  const row = rowsToObjects(g.dump()['Attendance']).find((o) => o.id === 'a1');
  assert.ok(row);
  assert.equal(row.check_out_at, '2026-07-01T18:30:00.000Z');
  assert.equal(row.hours, '5');
});
test('checkIn lets an extra worker in past headcount and reports it', async () => {
  const g = createMemoryGateway({
    ShiftInstances: [['id','template_id','location','date','start','end','headcount','status','generated_at'],
      ['i1','t1','Site A','2026-07-01','08:00','16:00','1','scheduled','']],
    Attendance: [['id','instance_id','employee_phone','date','check_in_at','check_in_lat','check_in_lng','check_in_photo','check_in_in_geofence','check_out_at','check_out_lat','check_out_lng','check_out_photo','check_out_in_geofence','hours','status'],
      ['a1','i1','p1','2026-07-01','2026-07-01T08:00:00.000Z','','','','yes','','','','','','','open']],
  });
  const extra = await checkIn(g, { instanceId:'i1', employeePhone:'p2', at:'2026-07-01T08:05:00.000Z', lat:'', lng:'', photo:'', inGeofence:true });
  assert.equal(extra.ok, true);
  assert.deepEqual(extra.ok && extra.over, { workers: 2, headcount: 1 });
});
test('checkIn: no over-headcount flag up to headcount', async () => {
  const g = createMemoryGateway({
    ShiftInstances: [['id','template_id','location','date','start','end','headcount','status','generated_at'],
      ['i1','t1','Site A','2026-07-01','08:00','16:00','2','scheduled','']],
    Attendance: [['id','instance_id','employee_phone','date','check_in_at','check_in_lat','check_in_lng','check_in_photo','check_in_in_geofence','check_out_at','check_out_lat','check_out_lng','check_out_photo','check_out_in_geofence','hours','status']],
  });
  assert.equal((await checkIn(g, { instanceId:'i1', employeePhone:'p1', at:'2026-07-01T08:00:00.000Z', lat:'', lng:'', photo:'', inGeofence:true })).ok, true);
  assert.equal((await checkIn(g, { instanceId:'i1', employeePhone:'p2', at:'2026-07-01T08:00:00.000Z', lat:'', lng:'', photo:'', inGeofence:true })).ok, true);
  const third = await checkIn(g, { instanceId:'i1', employeePhone:'p3', at:'2026-07-01T08:00:00.000Z', lat:'', lng:'', photo:'', inGeofence:true });
  assert.deepEqual(third.ok && third.over, { workers: 3, headcount: 2 });
});
test('checkOut rejects a checkout less than 60s after check-in', async () => {
  const g = createMemoryGateway({ Attendance: [
    ['id','instance_id','employee_phone','date','check_in_at','check_in_lat','check_in_lng','check_in_photo','check_in_in_geofence','check_out_at','check_out_lat','check_out_lng','check_out_photo','check_out_in_geofence','hours','status'],
    ['a1','i1','p1','2026-07-06','2026-07-06T08:00:00.000Z','','','','yes','','','','','','','open'],
  ]});
  const tooSoon = await checkOut(g, { instanceId:'i1', employeePhone:'p1', at:'2026-07-06T08:00:30.000Z', lat:'', lng:'', photo:'', inGeofence:true });
  assert.equal(tooSoon.ok, false);
  const ok = await checkOut(g, { instanceId:'i1', employeePhone:'p1', at:'2026-07-06T08:01:30.000Z', lat:'', lng:'', photo:'', inGeofence:true });
  assert.equal(ok.ok, true);
});
