import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { todayISO, type Worker } from '@scourage/worklog-core';
import { loadWorkerSite } from './worker-site';

const TZ = process.env.COMPANY_TIMEZONE ?? 'UTC';
const TODAY = todayISO(TZ);
const plus = (n: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

const worker: Worker = { phone: '15551230000', name: 'Jane Doe', greeting: '', places: [], active: true, teudatZeut: '' };
const OTHER = '15559998888';
const INSTANCES = ['id', 'template_id', 'location', 'date', 'start', 'end', 'headcount', 'status', 'generated_at'];
const ASSIGN = ['instance_id', 'employee_phone', 'source', 'status', 'assigned_at', 'assigned_by', 'rate'];
const PLACES = ['place_name', 'active', 'lat', 'lng', 'address', 'contact_name', 'contact_phone', 'arrive_early_mins', 'notes', 'briefing_json'];
const TEMPLATES = ['id', 'location', 'label', 'days', 'start', 'end', 'headcount', 'active', 'instructions'];
const ATTENDANCE = ['id', 'instance_id', 'employee_phone', 'date', 'check_in_at', 'status'];
const briefing = JSON.stringify({ howToGetIn: 'Gate 2', qrPoints: '', patrol: '', other: '', videoUrl: '', photos: [{ name: 'briefing/abcdef1234.jpg', caption: 'Gate' }] });

const gateway = () => createMemoryGateway({
  ShiftInstances: [INSTANCES,
    ['today', 'tpl', 'Site A', TODAY, '00:00', '00:01', '1', 'scheduled', ''],
    ['next', 'tpl', 'Site B', plus(1), '08:00', '16:00', '1', 'scheduled', ''],
    ['later', '', 'Site A', plus(30), '08:00', '16:00', '1', 'scheduled', ''],
    ['too-far', '', 'Site A', plus(31), '08:00', '16:00', '1', 'scheduled', ''],
    ['cancelled', '', 'Site A', plus(2), '08:00', '16:00', '1', 'cancelled', ''],
    ['not-mine', '', 'Site B', plus(2), '08:00', '16:00', '1', 'scheduled', ''],
    ['over', '', 'Site A', plus(-1), '00:00', '00:01', '1', 'scheduled', ''],
    ['over-open', '', 'Site A', plus(-1), '00:00', '00:01', '1', 'scheduled', ''],
    ['no-place', '', 'Renamed site', plus(3), '08:00', '16:00', '1', 'scheduled', '']],
  ShiftAssignments: [ASSIGN,
    ...['today', 'next', 'later', 'too-far', 'cancelled', 'over', 'over-open', 'no-place'].map((id) => [id, worker.phone, 'manual', 'assigned', '', '', '']),
    ['not-mine', OTHER, 'manual', 'assigned', '', '', '']],
  ShiftTemplates: [TEMPLATES, ['tpl', 'Site B', 'Guard', 'Mon', '08:00', '16:00', '1', 'yes', 'Wear a vest']],
  Places: [PLACES,
    ['Site A', 'yes', '', '', '1 A St', '', '', '', '', ''],
    ['Site B', 'yes', '32.1', '34.8', '2 B St', 'Dana', '050-0000100', '15', 'client pays late', briefing]],
  Attendance: [ATTENDANCE, ['x', 'over-open', worker.phone, plus(-1), `${plus(-1)}T00:00:00.000Z`, 'open']],
});

test('loadWorkerSite: the shift, how to get there, who to contact and the briefing', async () => {
  const site = await loadWorkerSite(gateway(), worker, 'next');
  assert.ok(site);
  assert.deepEqual([site.place, site.date, site.start, site.end], ['Site B', plus(1), '08:00', '16:00']);
  assert.deepEqual([site.role, site.instructions], ['Guard', 'Wear a vest']);
  assert.deepEqual([site.address, site.contactName, site.contactPhone, site.arriveEarlyMins], ['2 B St', 'Dana', '050-0000100', 15]);
  assert.match(site.wazeUrl, /32\.1,34\.8/);
  assert.equal(site.briefing?.howToGetIn, 'Gate 2');
  assert.deepEqual(site.briefing?.photos, [{ name: 'briefing/abcdef1234.jpg', caption: 'Gate' }]);
  assert.doesNotMatch(JSON.stringify(site), /client pays late/, "the admin's place notes are not sent to workers");
});

test('loadWorkerSite: only the worker\'s own shifts that the shift screen shows', async () => {
  const open = async (id: string) => (await loadWorkerSite(gateway(), worker, id))?.place ?? null;
  assert.equal(await open('today'), 'Site A', 'today, even when already over');
  assert.equal(await open('later'), 'Site A');
  assert.equal(await open('over-open'), 'Site A', 'yesterday, still checked in');
  for (const id of ['too-far', 'cancelled', 'not-mine', 'over', 'unknown', '']) assert.equal(await open(id), null, id);
});

test('loadWorkerSite: a place without coordinates or a briefing, and a place that no longer exists', async () => {
  const a = await loadWorkerSite(gateway(), worker, 'later');
  assert.deepEqual([a?.address, a?.wazeUrl, a?.mapsUrl], ['1 A St', '', '']);
  assert.equal(a?.briefing?.howToGetIn, '');
  const gone = await loadWorkerSite(gateway(), worker, 'no-place');
  assert.deepEqual([gone?.place, gone?.address, gone?.briefing], ['Renamed site', '', null]);
});
