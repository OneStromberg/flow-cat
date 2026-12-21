import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { todayISO, type Worker } from '@scourage/worklog-core';
import { loadWorkerBriefing } from './worker-briefing';

const TZ = process.env.COMPANY_TIMEZONE ?? 'UTC';
const TODAY = todayISO(TZ);
const plus = (n: number) => new Date(Date.parse(`${TODAY}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

const worker: Worker = { phone: '15551230000', name: 'Jane Doe', greeting: '', places: [], active: true, teudatZeut: '' };
const INSTANCES = ['id', 'template_id', 'location', 'date', 'start', 'end', 'headcount', 'status', 'generated_at'];
const ASSIGN = ['instance_id', 'employee_phone', 'source', 'status', 'assigned_at', 'assigned_by', 'rate'];
const PLACES = ['place_name', 'active', 'lat', 'lng', 'address', 'briefing_json'];
const briefing = JSON.stringify({ howToGetIn: 'Gate 2', qrPoints: '', patrol: '', other: '', videoUrl: '', photos: [{ name: 'briefing/abcdef1234.jpg', caption: 'Gate' }] });

test('loadWorkerBriefing: the sites of the worker\'s upcoming shifts, soonest first, with their briefing', async () => {
  const gw = createMemoryGateway({
    ShiftInstances: [INSTANCES,
      ['a', '', 'Site A', plus(3), '08:00', '16:00', '1', 'scheduled', ''],
      ['b', '', 'Site B', plus(1), '08:00', '16:00', '1', 'scheduled', ''],
      ['b2', '', 'Site B', plus(5), '08:00', '16:00', '1', 'scheduled', ''],
      ['c', '', 'Site C', plus(2), '08:00', '16:00', '1', 'scheduled', ''],      // not this worker's
      ['d', '', 'Site D', plus(2), '08:00', '16:00', '1', 'cancelled', ''],      // cancelled
      ['e', '', 'Site E', plus(60), '08:00', '16:00', '1', 'scheduled', ''],     // too far ahead
      ['f', '', 'Site F', plus(-5), '08:00', '16:00', '1', 'scheduled', '']],    // in the past
    ShiftAssignments: [ASSIGN,
      ['a', worker.phone, 'manual', 'assigned', '', '', ''], ['b', worker.phone, 'manual', 'assigned', '', '', ''],
      ['b2', worker.phone, 'manual', 'assigned', '', '', ''], ['c', '15559998888', 'manual', 'assigned', '', '', ''],
      ['d', worker.phone, 'manual', 'assigned', '', '', ''], ['e', worker.phone, 'manual', 'assigned', '', '', ''],
      ['f', worker.phone, 'manual', 'assigned', '', '', '']],
    Places: [PLACES,
      ['Site A', 'yes', '32.0', '34.7', '1 A St', ''],
      ['Site B', 'yes', '32.1', '34.8', '2 B St', briefing],
      ['Site C', 'yes', '', '', '', ''], ['Site D', 'yes', '', '', '', ''], ['Site E', 'yes', '', '', '', ''], ['Site F', 'yes', '', '', '', '']],
  });
  const sites = await loadWorkerBriefing(gw, worker);
  assert.deepEqual(sites.map((s) => s.place), ['Site B', 'Site A']);
  const [b, a] = sites;
  assert.deepEqual(b.nextShift, { date: plus(1), start: '08:00', end: '16:00' }, 'the soonest of the two shifts at B');
  assert.equal(b.address, '2 B St');
  assert.equal(b.briefing.howToGetIn, 'Gate 2');
  assert.deepEqual(b.briefing.photos, [{ name: 'briefing/abcdef1234.jpg', caption: 'Gate' }]);
  assert.match(b.wazeUrl, /waze\.com/);
  assert.equal(a.briefing.photos.length, 0, 'a site without a briefing comes back empty, not missing');
});

test('loadWorkerBriefing: no assigned shifts gives no sites', async () => {
  const gw = createMemoryGateway({ ShiftInstances: [INSTANCES], ShiftAssignments: [ASSIGN], Places: [PLACES] });
  assert.deepEqual(await loadWorkerBriefing(gw, worker), []);
});
