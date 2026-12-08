import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway, queryRows, type SheetsGateway } from '@scourage/sheets-helper';
import { findMissedCheckins, lastAlertAtByKey, recordAlerts, shouldRealert } from './missed-checkins.ts';

function seed(extra: Record<string, string[][]> = {}) {
  return createMemoryGateway({
    ShiftInstances: [['id','template_id','location','date','start','end','headcount','status','generated_at'],
      ['i1','t1','Site A','2026-07-01','08:00','16:00','1','scheduled','']],
    ShiftAssignments: [['instance_id','employee_phone','source','status','assigned_at','assigned_by'],
      ['i1','972501234567','manual','assigned','','']],
    Attendance: [['id','instance_id','employee_phone','date','check_in_at','check_in_lat','check_in_lng','check_in_photo','check_in_in_geofence','check_out_at','check_out_lat','check_out_lng','check_out_photo','check_out_in_geofence','hours','status']],
    Alerts: [['instance_id','employee_phone','type','sent_at']],
    ...extra,
  });
}

test('missed check-IN: start+grace passed, no attendance', async () => {
  const g = seed();
  const m = await findMissedCheckins(g, '2026-07-01T08:15:00.000Z', 10); // 15min after 08:00
  assert.equal(m.length, 1); assert.equal(m[0].type, 'in'); assert.equal(m[0].employeePhone, '972501234567'); assert.equal(m[0].location, 'Site A');
});

test('not missed before grace', async () => {
  const g = seed();
  assert.equal((await findMissedCheckins(g, '2026-07-01T08:05:00.000Z', 10)).length, 0);
});

test('checked in → no missed check-in; missed check-OUT after end+grace while still open', async () => {
  const g = seed({ Attendance: [
    ['id','instance_id','employee_phone','date','check_in_at','check_in_lat','check_in_lng','check_in_photo','check_in_in_geofence','check_out_at','check_out_lat','check_out_lng','check_out_photo','check_out_in_geofence','hours','status'],
    ['a1','i1','972501234567','2026-07-01','2026-07-01T08:00:00.000Z','','','','no','','','','','no','','open'],
  ]});
  const inM = await findMissedCheckins(g, '2026-07-01T08:15:00.000Z', 10);
  assert.equal(inM.length, 0); // checked in
  const outM = await findMissedCheckins(g, '2026-07-01T16:20:00.000Z', 10); // 20min after 16:00 end, still open
  assert.equal(outM.length, 1); assert.equal(outM[0].type, 'out');
});

test('start time is interpreted in the given tz (Jerusalem)', async () => {
  const g = seed({ Places: [
    ['place_name','active','lat','lng','place_id','address','client','geofence_radius_m','contact','base_rate','required_attributes','notes','grace_mins'],
    ['Site A','yes','','','','','','100','','','','',''],
  ]});
  // 08:20 Jerusalem (IDT, UTC+3) = 05:20 UTC; >10min after 05:00 UTC start
  const m = await findMissedCheckins(g, '2026-07-01T05:20:00.000Z', 10, 'Asia/Jerusalem');
  assert.equal(m.length, 1); assert.equal(m[0].type, 'in');
  // 08:05 Jerusalem = 05:05 UTC; within grace → not missed
  assert.equal((await findMissedCheckins(g, '2026-07-01T05:05:00.000Z', 10, 'Asia/Jerusalem')).length, 0);
});

test('missed check-OUT uses a fixed 15-min grace regardless of place grace', async () => {
  const g = seed({ Attendance: [
    ['id','instance_id','employee_phone','date','check_in_at','check_in_lat','check_in_lng','check_in_photo','check_in_in_geofence','check_out_at','check_out_lat','check_out_lng','check_out_photo','check_out_in_geofence','hours','status'],
    ['a1','i1','972501234567','2026-07-01','2026-07-01T08:00:00.000Z','','','','no','','','','','no','','open'],
  ]});
  assert.equal((await findMissedCheckins(g, '2026-07-01T16:14:00.000Z', 10)).filter((m) => m.type === 'out').length, 0); // <15m
  assert.equal((await findMissedCheckins(g, '2026-07-01T16:16:00.000Z', 10)).filter((m) => m.type === 'out').length, 1); // >15m
  assert.equal((await findMissedCheckins(g, '2026-07-01T16:16:00.000Z', 60)).filter((m) => m.type === 'out').length, 1); // big check-in grace irrelevant
});

// ── AL1: boundary + error-path cases ──────────────────────────────────────
test('missed check-OUT: checkout exactly at inEnd + 15min does NOT fire (strict >)', async () => {
  const g = seed({ Attendance: [
    ['id','instance_id','employee_phone','date','check_in_at','check_in_lat','check_in_lng','check_in_photo','check_in_in_geofence','check_out_at','check_out_lat','check_out_lng','check_out_photo','check_out_in_geofence','hours','status'],
    ['a1','i1','972501234567','2026-07-01','2026-07-01T08:00:00.000Z','','','','no','','','','','no','','open'],
  ]});
  // end=16:00 UTC + checkoutGraceMins(15) = exactly 16:15:00.000Z → must NOT fire (strict `>`, not `>=`)
  const atBoundary = await findMissedCheckins(g, '2026-07-01T16:15:00.000Z', 10);
  assert.equal(atBoundary.filter((m) => m.type === 'out').length, 0);
  // one ms later it does fire
  const pastBoundary = await findMissedCheckins(g, '2026-07-01T16:15:00.001Z', 10);
  assert.equal(pastBoundary.filter((m) => m.type === 'out').length, 1);
});

test('missed check-OUT: a very large per-place check-in grace does not delay the checkout firing at +16min', async () => {
  const g = seed({
    Places: [
      ['place_name','active','lat','lng','place_id','address','client','geofence_radius_m','contact','base_rate','required_attributes','notes','grace_mins'],
      ['Site A','yes','','','','','','100','','','','','1440'], // absurdly large 24h check-in grace
    ],
    Attendance: [
      ['id','instance_id','employee_phone','date','check_in_at','check_in_lat','check_in_lng','check_in_photo','check_in_in_geofence','check_out_at','check_out_lat','check_out_lng','check_out_photo','check_out_in_geofence','hours','status'],
      ['a1','i1','972501234567','2026-07-01','2026-07-01T08:00:00.000Z','','','','no','','','','','no','','open'],
    ],
  });
  // Checkout grace is fixed at 15min regardless of the place's check-in grace_mins.
  const m = await findMissedCheckins(g, '2026-07-01T16:16:00.000Z', 10);
  assert.equal(m.filter((mm) => mm.type === 'out').length, 1);
});

test('a closed (non-open) attendance record never yields a missed check-OUT event', async () => {
  const g = seed({ Attendance: [
    ['id','instance_id','employee_phone','date','check_in_at','check_in_lat','check_in_lng','check_in_photo','check_in_in_geofence','check_out_at','check_out_lat','check_out_lng','check_out_photo','check_out_in_geofence','hours','status'],
    ['a1','i1','972501234567','2026-07-01','2026-07-01T08:00:00.000Z','','','','no','2026-07-01T16:05:00.000Z','','','','no','8','closed'],
  ]});
  // Well past end+grace, but attendance is closed (not open) → no missed check-out.
  const m = await findMissedCheckins(g, '2026-07-01T17:00:00.000Z', 10);
  assert.equal(m.filter((mm) => mm.type === 'out').length, 0);
});

test('mixed phone forms: assignment 0506… vs attendance 972506… join correctly (no false missed check-in); event phone normalized', async () => {
  // Worker DID check in, but the assignment stores the local form and attendance the 972 form.
  const g = seed({
    ShiftAssignments: [['instance_id','employee_phone','source','status','assigned_at','assigned_by'],
      ['i1','0506918673','manual','assigned','','']],
    Attendance: [['id','instance_id','employee_phone','date','check_in_at','check_in_lat','check_in_lng','check_in_photo','check_in_in_geofence','check_out_at','check_out_lat','check_out_lng','check_out_photo','check_out_in_geofence','hours','status'],
      ['a1','i1','972506918673','2026-07-01','2026-07-01T08:00:00.000Z','','','','no','','','','','no','','open']],
  });
  // Normalized join must find the attendance → NO false "missed check-in" (raw-key join would miss).
  assert.equal((await findMissedCheckins(g, '2026-07-01T08:15:00.000Z', 10)).filter((m) => m.type === 'in').length, 0);

  // With no attendance, the missed event carries the NORMALIZED phone (972…), so the dedup key + push lookup are consistent.
  const g2 = seed({ ShiftAssignments: [['instance_id','employee_phone','source','status','assigned_at','assigned_by'],
    ['i1','0506918673','manual','assigned','','']] });
  const m2 = await findMissedCheckins(g2, '2026-07-01T08:15:00.000Z', 10);
  assert.equal(m2.length, 1);
  assert.equal(m2[0].employeePhone, '972506918673');
});

test('lastAlertAtByKey returns latest sent_at; shouldRealert respects the window', async () => {
  const g = createMemoryGateway({ Alerts: [
    ['instance_id','employee_phone','type','sent_at'],
    ['i1','p1','in','2026-07-06T08:00:00.000Z'],
    ['i1','p1','in','2026-07-06T08:05:00.000Z'],
  ]});
  const m = await lastAlertAtByKey(g);
  assert.equal(m.get('i1|p1|in'), '2026-07-06T08:05:00.000Z');
  assert.equal(shouldRealert(m.get('i1|p1|in'), '2026-07-06T08:09:00.000Z', 5*60000), false);
  assert.equal(shouldRealert(m.get('i1|p1|in'), '2026-07-06T08:11:00.000Z', 5*60000), true);
  assert.equal(shouldRealert(undefined, '2026-07-06T08:11:00.000Z', 5*60000), true);
});

test('recordAlerts appends in column order without reading the whole Alerts tab', async () => {
  // Prod's Alerts tab has a data row where the header should be; reading it to find columns blanked every row.
  const g = seed({ Alerts: [['tpl_x', '972500000000', 'offsite', '2026-07-08T11:56:13.665Z']] });
  let reads = 0;
  const readTab = g.readTab.bind(g);
  g.readTab = async (tab: string) => { if (tab === 'Alerts') reads++; return readTab(tab); };
  await recordAlerts(g, [{ instanceId: 'i1', employeePhone: '972501234567', type: 'in', location: 'Site A', expectedAt: '' }]);
  assert.equal(reads, 0);
  const rows = await readTab('Alerts');
  assert.deepEqual(rows[1].slice(0, 3), ['i1', '972501234567', 'in']);
  assert.match(rows[1][3], /^\d{4}-\d\d-\d\dT/);
});

test('looks only at shifts from the last few days, without reading whole shift tables', async () => {
  const mem = seed({
    ShiftInstances: [['id','template_id','location','date','start','end','headcount','status','generated_at'],
      ['old','t1','Site A','2026-01-01','08:00','16:00','1','scheduled',''],
      ['i1','t1','Site A','2026-07-01','08:00','16:00','1','scheduled','']],
    ShiftAssignments: [['instance_id','employee_phone','source','status','assigned_at','assigned_by'],
      ['old','972501234567','manual','assigned','',''],
      ['i1','972501234567','manual','assigned','','']],
  });
  const fullReads: string[] = [];
  const g: SheetsGateway = { ...mem,
    readTab: async (t) => { fullReads.push(t); return mem.readTab(t); },
    queryRows: (t, q) => queryRows(mem, t, q) };
  const m = await findMissedCheckins(g, '2026-07-01T08:15:00.000Z', 10);
  assert.deepEqual(m.map((x) => x.instanceId), ['i1']);
  assert.deepEqual(fullReads.filter((t) => ['ShiftInstances', 'ShiftAssignments', 'Attendance'].includes(t)), []);
});
