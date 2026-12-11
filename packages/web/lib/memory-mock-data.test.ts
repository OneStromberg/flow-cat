import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway, rowsToObjects } from '@scourage/sheets-helper';
import { listTemplates, listInstances, listPlaces, listAttendance, todayISO } from '@scourage/worklog-core';
import { buildMemorySeed, DEMO_ADMIN, DEMO_WORKER } from './memory-storage';

const NOW = new Date('2026-12-09T10:00:00Z'); // Wednesday, 12:00 in Israel
const TODAY = todayISO('Asia/Jerusalem', NOW);
const seed = buildMemorySeed(NOW);
const objs = (tab: string) => rowsToObjects(seed[tab] ?? []);

const MOCKED_TABLES = [
  'Workers', 'Places', 'Cities', 'ShiftTemplates', 'ShiftInstances', 'ShiftAssignments', 'RecurringAssignments',
  'Attendance', 'Leave', 'Adjustments', 'Calls', 'CoverRequests', 'SmsLog', 'WaGroups', 'Alerts', 'WorkLogs',
];

test('every on-screen table has at least 5 mock rows', () => {
  for (const tab of MOCKED_TABLES) assert.ok(objs(tab).length >= 5, `${tab} has ${objs(tab).length} rows`);
  assert.equal(objs('SmsTemplates').length, 3, 'one SMS template per language (ru, he, en)');
  assert.ok(objs('Workers').filter((w) => w.wa_listen === 'yes').length >= 5, 'WhatsApp listen list has 5+ people');
  assert.equal(objs('Questions').length, 4, 'worker questions are config, left as they were');
});

test('demo logins are unchanged', () => {
  const workers = objs('Workers');
  const admin = workers.find((w) => w.phone === '972' + DEMO_ADMIN.phone.slice(1));
  const guard = workers.find((w) => w.phone === '972' + DEMO_WORKER.phone.slice(1));
  assert.equal(admin?.teudat_zeut, DEMO_ADMIN.teudatZeut);
  assert.equal(admin?.role, 'admin');
  assert.equal(guard?.teudat_zeut, DEMO_WORKER.teudatZeut);
  assert.equal(guard?.role, 'worker');
});

test('every mock worker has a unique phone and a valid Israeli ID', () => {
  const workers = objs('Workers');
  assert.equal(new Set(workers.map((w) => w.phone)).size, workers.length);
  for (const w of workers) {
    if (w.onboarding === 'invited') continue; // invited, not registered yet: no ID on file
    const sum = [...w.teudat_zeut].reduce((s, ch, i) => {
      const n = Number(ch) * (i % 2 === 0 ? 1 : 2);
      return s + (n > 9 ? n - 9 : n);
    }, 0);
    assert.ok(/^\d{9}$/.test(w.teudat_zeut) && sum % 10 === 0, `${w.name}: ${w.teudat_zeut}`);
  }
});

test('references between tables all resolve', () => {
  const phones = new Set(objs('Workers').map((w) => w.phone));
  const places = new Set(objs('Places').map((p) => p.place_name));
  const templates = new Set(objs('ShiftTemplates').map((t) => t.id));
  const instances = new Set(objs('ShiftInstances').map((i) => i.id));
  for (const t of objs('ShiftTemplates')) assert.ok(places.has(t.location), `template ${t.id} → ${t.location}`);
  for (const i of objs('ShiftInstances')) assert.ok(templates.has(i.template_id), `instance ${i.id}`);
  for (const r of objs('RecurringAssignments')) assert.ok(templates.has(r.template_id) && phones.has(r.employee_phone));
  for (const tab of ['ShiftAssignments', 'Attendance', 'Alerts']) {
    for (const r of objs(tab)) {
      assert.ok(instances.has(r.instance_id), `${tab} → ${r.instance_id}`);
      assert.ok(phones.has(r.employee_phone), `${tab} → ${r.employee_phone}`);
    }
  }
  for (const c of objs('CoverRequests')) assert.ok(instances.has(c.instance_id) && phones.has(c.freed_phone));
  for (const tab of ['Leave', 'Adjustments']) for (const r of objs(tab)) assert.ok(phones.has(r.employee_phone), tab);
});

test('no worker is assigned twice on the same instance', () => {
  const keys = objs('ShiftAssignments').map((a) => `${a.instance_id}|${a.employee_phone}`);
  assert.equal(new Set(keys).size, keys.length);
});

test('regulars work their own shift and nobody has two shifts on one day', () => {
  // The app re-adds a template's recurring worker on read, so if the rota gave the
  // regular another shift that day the regular would end up double-booked.
  const regularByTpl = new Map(objs('RecurringAssignments').map((r) => [r.template_id, r.employee_phone]));
  const instById = new Map(objs('ShiftInstances').map((i) => [i.id, i]));
  const assigned = objs('ShiftAssignments');
  for (const inst of instById.values()) {
    const regular = regularByTpl.get(inst.template_id);
    if (!regular || inst.status === 'cancelled') continue;
    assert.ok(assigned.some((a) => a.instance_id === inst.id && a.employee_phone === regular), `${inst.id} misses its regular`);
  }
  const perDay = assigned.map((a) => `${instById.get(a.instance_id)!.date}|${a.employee_phone}`);
  assert.equal(new Set(perDay).size, perDay.length);
});

test('shift data spans the past week and the next two weeks, relative to today', async () => {
  const gw = createMemoryGateway(seed);
  const all = await listInstances(gw, { from: '2000-01-01', to: '2099-12-31' });
  assert.ok(all.some((i) => i.date < TODAY), 'has past shifts');
  assert.ok(all.some((i) => i.date === TODAY), 'has shifts today');
  assert.ok(all.some((i) => i.date > TODAY), 'has upcoming shifts');
  assert.ok(all.some((i) => i.status === 'cancelled'), 'has a cancelled shift');
  const att = await listAttendance(gw, {});
  assert.ok(att.some((a) => a.status === 'closed' && a.date < TODAY), 'has closed past attendance');
  assert.ok(att.some((a) => a.status === 'open' && a.date === TODAY), 'has someone checked in now');
});

test('domain readers parse the mock data', async () => {
  const gw = createMemoryGateway(seed);
  const templates = await listTemplates(gw);
  assert.ok(templates.filter((t) => t.active).length >= 5);
  assert.ok(templates.some((t) => !t.active), 'has an inactive template');
  assert.ok((await listPlaces(gw)).every((p) => p.lat !== '' && p.lng !== ''), 'every place has coordinates');
});

test('the seed is deterministic for a given moment', () => {
  assert.deepEqual(buildMemorySeed(NOW), seed);
});
