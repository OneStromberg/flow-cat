import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway, rowsToObjects } from '@scourage/sheets-helper';
import { listAssignments } from '@scourage/worklog-core';
import { handleMcp } from './tools';
import { decideAction } from './actions';

const gw = () => createMemoryGateway({
  Workers: [
    ['phone', 'name', 'active', 'teudat_zeut', 'telegram_chat_id', 'last_seen', 'onboarding', 'places'],
    ['972500000001', 'Анна', 'yes', '111111111', '', '', '', 'Azrieli'],
    ['972500000002', 'Борис', 'yes', '222222222', '', '2026-12-01', '', ''],
  ],
  ShiftInstances: [
    ['id', 'template_id', 'location', 'date', 'start', 'end', 'headcount', 'status'],
    ['i1', '', 'Azrieli', '2027-03-17', '08:00', '16:00', '2', 'scheduled'],
    ['i2', '', 'Ayalon', '2027-03-17', '12:00', '20:00', '1', 'scheduled'],
  ],
  ShiftAssignments: [
    ['instance_id', 'employee_phone', 'source', 'status', 'assigned_at', 'assigned_by', 'rate'],
    ['i2', '972500000002', 'manual', 'assigned', '', '', ''],
  ],
  Attendance: [['id', 'instance_id', 'employee_phone', 'date', 'check_in_at', 'status']],
  Calls: [['id']],
  Leave: [['id']],
});

const call = (g: ReturnType<typeof gw>, name: string, args: Record<string, unknown>) =>
  handleMcp(g, { id: 1, method: 'tools/call', params: { name, arguments: args } }, 'Asia/Jerusalem') as Promise<{ result: { content: Array<{ text: string }>; isError?: boolean } }>;
const pending = async (g: ReturnType<typeof gw>) => rowsToObjects(await g.readTab('AgentActions'));

test('MCP handshake, tool list, notifications get no reply', async () => {
  const g = gw();
  const init = (await handleMcp(g, { id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18' } }, 'UTC')) as { result: { protocolVersion: string } };
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.equal(await handleMcp(g, { method: 'notifications/initialized' }, 'UTC'), null);
  const list = (await handleMcp(g, { id: 2, method: 'tools/list' }, 'UTC')) as { result: { tools: Array<{ name: string }> } };
  assert.ok(list.result.tools.some((t) => t.name === 'propose_action'));
  assert.ok('error' in (await handleMcp(g, { id: 3, method: 'nope' }, 'UTC'))!);
});

test('list_workers never exposes ID numbers', async () => {
  const r = await call(gw(), 'list_workers', {});
  assert.doesNotMatch(r.result.content[0].text, /111111111|teudat/);
});

test('free_workers skips someone on an overlapping shift', async () => {
  const free = JSON.parse((await call(gw(), 'free_workers', { instance_id: 'i1' })).result.content[0].text) as Array<{ name: string; knows_place: boolean }>;
  assert.deepEqual(free.map((w) => [w.name, w.knows_place]), [['Анна', true]]);
});

test('assign proposal: clash refused; otherwise pending until a manager taps, runs once', async () => {
  const g = gw();
  const clash = await call(g, 'propose_action', { kind: 'assign_shift', targets: [{ phone: '0500000002', instance_id: 'i1' }], reason: 'x' });
  assert.equal(clash.result.isError, true);
  assert.match(clash.result.content[0].text, /пересекается/);

  const ok = await call(g, 'propose_action', { kind: 'assign_shift', targets: [{ phone: '0500000001', instance_id: 'i1' }], reason: 'Вера не сможет' });
  assert.ok(!ok.result.isError, ok.result.content[0].text);
  const [row] = await pending(g);
  assert.equal(row.status, 'pending');
  assert.equal((await listAssignments(g, { instanceId: 'i1' })).length, 0);

  assert.match((await decideAction(g, row.id, true, 'Рома', 'https://x')).cardNote, /Выполнено \(Рома\): 1/);
  assert.equal((await listAssignments(g, { instanceId: 'i1' }))[0]?.employeePhone, '972500000001');
  assert.equal((await pending(g))[0].status, 'done');
  assert.equal((await pending(g))[0].decided_by, 'Рома');
  assert.match((await decideAction(g, row.id, true, 'Рома', 'https://x')).popup, /Уже решено/);
});

test('denied proposal changes nothing; bad input refused', async () => {
  const g = gw();
  await call(g, 'propose_action', { kind: 'invite_to_app', targets: [{ phone: '0500000001' }], reason: 'нет приложения' });
  const [row] = await pending(g);
  assert.equal((await decideAction(g, row.id, false, 'Рома', 'https://x')).popup, '❌ Отклонено');
  assert.equal((await pending(g))[0].status, 'rejected');
  assert.equal(rowsToObjects(await g.readTab('Workers'))[0].invite_code ?? '', '');
  assert.equal((await call(g, 'propose_action', { kind: 'delete_all', targets: [{ phone: '0500000001' }], reason: '' })).result.isError, true);
  assert.equal((await call(g, 'propose_action', { kind: 'remind_confirm', targets: [{ phone: '0500000001', instance_id: 'i1' }], reason: '' })).result.isError, true);
});

test('approved invite returns a join link', async () => {
  const g = gw();
  await call(g, 'propose_action', { kind: 'invite_to_app', targets: [{ phone: '0500000001' }], reason: 'нет приложения' });
  const [row] = await pending(g);
  assert.match((await decideAction(g, row.id, true, 'Рома', 'https://x')).cardNote, /Выполнено \(Рома\): 1/);
  assert.equal(rowsToObjects(await g.readTab('Workers'))[0].onboarding, 'password');
});

test('one card for many people: app users skipped at proposal, the rest run on one tap', async () => {
  const g = gw();
  const r = await call(g, 'propose_action', { kind: 'invite_to_app', targets: [{ phone: '0500000001' }, { phone: '0500000002' }, { phone: '0500000001' }, { phone: '0509999999' }], reason: 'нет приложения' });
  assert.ok(!r.result.isError, r.result.content[0].text);
  const out = JSON.parse(r.result.content[0].text) as { people: number; skipped: string[] };
  assert.equal(out.people, 2); // Анна + Борис (duplicate dropped); unknown phone skipped
  assert.equal(out.skipped.length, 1);
  const rows = await pending(g);
  assert.equal(rows.length, 1);
  const res = await decideAction(g, rows[0].id, true, 'Рома', 'https://x');
  assert.match(res.cardNote, /Выполнено \(Рома\): 1, не удалось: 1/); // Борис uses the app (last_seen) → refused at tap
  assert.match((await pending(g))[0].result, /уже пользуется приложением/);
});
