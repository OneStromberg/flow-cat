import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { addCoverRequest, claimCover, listAssignments, listCoverRequests, todayISO, type Worker } from '@scourage/worklog-core';
import { askCover, assignCover, eligibleForCover, finishCover, isV2Cover } from './cover';
import { withHeldMessages } from './held';

const DAY = '2030-01-10'; // far ahead, so nothing here depends on the clock
const seed = () => createMemoryGateway({
  Workers: [
    ['phone', 'name', 'places', 'active', 'role', 'admin', 'telegram_chat_id', 'onboarding'],
    ['972500000001', 'Knows Site', 'Mall', 'yes', 'worker', '', 'chat-1', ''],
    ['972500000002', 'New Here', 'Tower', 'yes', 'worker', '', 'chat-2', ''],
    ['972500000003', 'No Telegram', 'Mall', 'yes', 'worker', '', '', ''],
    ['972500000004', 'Busy Then', 'Mall', 'yes', 'worker', '', 'chat-4', ''],
    ['972500000005', 'On Leave', 'Mall', 'yes', 'worker', '', 'chat-5', ''],
    ['972500000006', 'Late One', 'Mall', 'yes', 'worker', '', 'chat-6', ''],
    ['972500000007', 'Old Worker', 'Mall', 'no', 'worker', '', 'chat-7', ''],
    ['972500000008', 'The Owner', 'Mall', 'yes', 'admin', 'yes', 'chat-8', ''],
    ['972500000009', 'Not Registered', 'Mall', 'yes', 'worker', '', '', 'invited'],
  ],
  Places: [['place_name', 'active'], ['Mall', 'yes'], ['Tower', 'yes']],
  ShiftInstances: [
    ['id', 'template_id', 'location', 'date', 'start', 'end', 'headcount', 'status'],
    ['i1', 't', 'Mall', DAY, '08:00', '16:00', '1', 'scheduled'],
    ['i2', 't', 'Tower', DAY, '15:00', '23:00', '1', 'scheduled'],
    ['i3', 't', 'Mall', DAY, '08:00', '16:00', '1', 'cancelled'],
  ],
  ShiftAssignments: [
    ['instance_id', 'employee_phone', 'source', 'status'],
    ['i1', '972500000006', 'manual', 'assigned'],
    ['i2', '972500000004', 'manual', 'assigned'],
  ],
  Leave: [['id', 'employee_phone', 'type', 'from', 'to', 'status'], ['l1', '972500000005', 'vacation', DAY, DAY, 'approved']],
  Attendance: [['id', 'instance_id', 'employee_phone', 'date', 'check_in_at', 'check_out_at', 'hours', 'status']],
  CoverRequests: [['id', 'instance_id', 'freed_phone', 'source', 'status', 'filled_by', 'created_at', 'filled_at']],
});
const LATE = '972500000006';

let sent: Array<{ chat_id: string; reply_markup: { inline_keyboard: Array<Array<{ callback_data: string }>> } }> = [];
const realFetch = globalThis.fetch;
const telegramOn = () => {
  sent = [];
  process.env.TELEGRAM_BOT_TOKEN = 'test';
  globalThis.fetch = (async (_u: unknown, init?: RequestInit) => { sent.push(JSON.parse(String(init?.body))); return new Response('{}'); }) as typeof fetch;
};
afterEach(() => { globalThis.fetch = realFetch; delete process.env.TELEGRAM_BOT_TOKEN; });

test('candidates: free, active, registered guards; those who know the site first', async () => {
  const r = await eligibleForCover(seed(), 'i1', 'UTC');
  assert.ok(r.ok);
  assert.deepEqual(r.people.map((p) => [p.name, p.knows, p.canMessage]), [['Knows Site', true, true], ['No Telegram', true, false], ['New Here', false, true]]);
});

test('candidates: nothing for a cancelled, unknown or finished shift', async () => {
  assert.deepEqual(await eligibleForCover(seed(), 'i3', 'UTC'), { ok: false, error: 'shift gone' });
  assert.deepEqual(await eligibleForCover(seed(), 'nope', 'UTC'), { ok: false, error: 'shift gone' });
  assert.deepEqual(await eligibleForCover(seed(), 'i1', 'UTC', Date.parse('2030-01-10T16:01:00Z')), { ok: false, error: 'shift gone' });
});

test('ask: one offer per chosen guard, never to someone who is not eligible', async () => {
  telegramOn();
  const gw = seed();
  const r = await askCover(gw, { instanceId: 'i1', replace: LATE, phones: ['972500000001', '972500000002', '972500000004'], tz: 'UTC' });
  assert.deepEqual(r, { ok: true, sent: 2 });
  assert.deepEqual(sent.map((s) => s.chat_id), ['chat-1', 'chat-2']);
  const [cover] = await listCoverRequests(gw);
  assert.equal(sent[0].reply_markup.inline_keyboard[0][0].callback_data, `cover:${cover.id}`);
  assert.equal(cover.freedPhone, LATE);
  assert.ok(isV2Cover(cover));
});

test('ask: asking more people later keeps one offer, so only one guard can take the place', async () => {
  telegramOn();
  const gw = seed();
  await askCover(gw, { instanceId: 'i1', replace: LATE, phones: ['972500000001'], tz: 'UTC' });
  await askCover(gw, { instanceId: 'i1', replace: LATE, phones: ['972500000002'], tz: 'UTC' });
  const covers = await listCoverRequests(gw);
  assert.equal(covers.length, 1);
  assert.equal((await claimCover(gw, covers[0].id, '972500000002')).ok, true);
  assert.equal((await claimCover(gw, covers[0].id, '972500000001')).ok, false);
});

test('ask: when nobody can be reached, no request is left open', async () => {
  telegramOn();
  const gw = seed();
  const nobody = { ok: false, error: 'nobody reachable' };
  assert.deepEqual(await askCover(gw, { instanceId: 'i1', replace: '', phones: ['972500000003'], tz: 'UTC' }), nobody);
  // Test mode: the chosen guards are real people, so nothing is sent.
  assert.deepEqual(await withHeldMessages([{ phone: 'x', telegramChatId: 'chat-x' } as Worker], () => askCover(gw, { instanceId: 'i1', replace: '', phones: ['972500000001'], tz: 'UTC' })), nobody);
  assert.equal((await listCoverRequests(gw)).length, 0);
  assert.equal(sent.length, 0);
});

test('the first yes takes the shift, and the guard who never came comes off it', async () => {
  const gw = seed();
  const cover = await addCoverRequest(gw, 'i1', LATE, 'v2');
  assert.deepEqual((await listAssignments(gw, { instanceId: 'i1' })).map((a) => a.employeePhone), [LATE]); // still on it while waiting
  const r = await claimCover(gw, cover.id, '972500000001');
  assert.ok(r.ok);
  await finishCover(gw, r.cover);
  assert.deepEqual((await listAssignments(gw, { instanceId: 'i1' })).map((a) => a.employeePhone), ['972500000001']);
  assert.equal((await claimCover(gw, cover.id, '972500000002')).ok, false);
});

test('a guard who did check in stays on the shift when cover arrives', async () => {
  const gw = seed();
  await gw.appendRow('Attendance', ['a1', 'i1', LATE, DAY, `${DAY}T08:00:00Z`, '', '', 'open']);
  const cover = await addCoverRequest(gw, 'i1', LATE, 'v2');
  const r = await claimCover(gw, cover.id, '972500000001');
  assert.ok(r.ok);
  await finishCover(gw, r.cover);
  assert.equal((await listAssignments(gw, { instanceId: 'i1' })).length, 2);
});

test('assign: puts the guard on the shift at once, records who did it, refuses someone busy', async () => {
  const gw = seed();
  assert.deepEqual(await assignCover(gw, { instanceId: 'i1', replace: LATE, phone: '972500000004', by: 'boss', tz: 'UTC' }), { ok: false, error: 'not free' });
  const r = await assignCover(gw, { instanceId: 'i1', replace: LATE, phone: '972500000003', by: 'boss', tz: 'UTC' });
  assert.ok(r.ok);
  assert.deepEqual((await listAssignments(gw, { instanceId: 'i1' })).map((a) => a.employeePhone), ['972500000003']);
  const rows = await gw.readTab('ShiftAssignments');
  assert.equal(rows.at(-1)![rows[0].indexOf('assigned_by')], 'boss');
  assert.equal((await listCoverRequests(gw))[0].filledBy, '972500000003');
});

test('assign: closes the requests still open for that shift, so nobody else can take it', async () => {
  const gw = seed();
  const waiting = await addCoverRequest(gw, 'i1', '', 'v2');
  assert.ok((await assignCover(gw, { instanceId: 'i1', replace: '', phone: '972500000001', by: 'boss', tz: 'UTC' })).ok);
  assert.deepEqual(await claimCover(gw, waiting.id, '972500000002'), { ok: false, reason: 'taken' });
  assert.equal(todayISO('UTC') < DAY, true);
});
