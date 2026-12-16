import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway, rowsToObjects } from '@scourage/sheets-helper';
import { listAssignments, listTemplates, listRecurring } from '@scourage/worklog-core';
import { handleMcp, dayOf } from './tools';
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
  Places: [['place_name', 'address', 'active'], ['Azrieli', 'Tel Aviv', 'yes']],
});

// Refusals come back as normal replies starting "NOT DONE:" (see the protocol test); isError here means "refused".
const call = async (g: ReturnType<typeof gw>, name: string, args: Record<string, unknown>) => {
  const r = (await handleMcp(g, { id: 1, method: 'tools/call', params: { name, arguments: args } }, 'Asia/Jerusalem')) as { result: { content: Array<{ text: string }>; isError?: boolean } };
  return { result: { ...r.result, isError: r.result.content[0].text.startsWith('NOT DONE:') } };
};
const pending = async (g: ReturnType<typeof gw>) => rowsToObjects(await g.readTab('AgentActions'));

test('a refused call is a normal reply starting "NOT DONE:", not an MCP error (Hermes pauses a server after 3 errors)', async () => {
  const r = (await handleMcp(gw(), { id: 1, method: 'tools/call', params: { name: 'list_shifts', arguments: { from: '2026-12-10', to: '2026-12-10factory' } } }, 'UTC')) as { result: { content: Array<{ text: string }>; isError?: boolean } };
  assert.notEqual(r.result.isError, true);
  assert.match(r.result.content[0].text, /^NOT DONE: from\/to must be YYYY-MM-DD/);
  assert.throws(() => JSON.parse(r.result.content[0].text), 'not JSON, so Hermes does not read it as an error payload');
});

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

test('approved invite goes by SMS; when SMS is not set up the link lands in the group to forward', async () => {
  for (const k of ['TWILIO_ACCOUNT_SID', 'TWILIO_AUTH_TOKEN', 'TWILIO_SMS_FROM']) delete process.env[k];
  const g = gw();
  await call(g, 'propose_action', { kind: 'invite_to_app', targets: [{ phone: '0500000001' }], reason: 'нет приложения' });
  const [row] = await pending(g);
  await decideAction(g, row.id, true, 'Рома', 'https://x');
  const result = (await pending(g))[0].result;
  assert.match(result, /Не ушло по SMS \(SMS не настроены\) — перешлите ссылку/);
  assert.match(result, /\/join\/[A-Za-z0-9]+/);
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

test('create_template: one card, approve creates the recurring pattern Sun–Thu 07–15, Fri 07–13 with the worker on it', async () => {
  const g = gw();
  const r = await call(g, 'propose_action', {
    kind: 'create_template', reason: 'Постоянный график для Анны',
    template: { place: 'Azrieli', label: 'משמרת בוקר', valid_from: '2027-03-01', schedule: [
      { days: [0, 1, 2, 3, 4], start: '07:00', end: '15:00' }, { days: [5], start: '07:00', end: '13:00' }] },
    targets: [{ phone: '0500000001' }],
  });
  assert.ok(!r.result.isError, r.result.content[0].text);
  assert.equal((await listTemplates(g)).length, 0, 'nothing until a manager taps');
  const [row] = await pending(g);
  assert.match((await decideAction(g, row.id, true, 'Рома', 'https://x')).cardNote, /Выполнено/);
  const [t] = await listTemplates(g);
  assert.equal(t.location, 'Azrieli');
  assert.deepEqual(t.dayTimes.map((d) => `${d.day} ${d.start}-${d.end}`), ['Sun 07:00-15:00', 'Mon 07:00-15:00', 'Tue 07:00-15:00', 'Wed 07:00-15:00', 'Thu 07:00-15:00', 'Fri 07:00-13:00']);
  assert.equal(t.validFrom, '2027-03-01');
  assert.deepEqual((await listRecurring(g)).filter((x) => x.templateId === t.id).map((x) => x.employeePhone), ['972500000001']);
});

test('create_template refuses an unknown place or bad times before posting', async () => {
  const g = gw();
  const bad = await call(g, 'propose_action', { kind: 'create_template', reason: 'x', template: { place: 'Nowhere', valid_from: '2027-03-01', schedule: [{ days: [0], start: '07:00', end: '15:00' }] }, targets: [] });
  assert.equal(bad.result.isError, true);
  assert.match(bad.result.content[0].text, /Nowhere/);
  const bad2 = await call(g, 'propose_action', { kind: 'create_template', reason: 'x', template: { place: 'Azrieli', valid_from: '2027-03-01', schedule: [{ days: [9], start: '25:00', end: '15:00' }] }, targets: [] });
  assert.equal(bad2.result.isError, true);
  assert.equal((await pending(g)).length, 0);
});

test('reassign_shift: one tap moves the worker off overlapping shifts onto the new one', async () => {
  const g = gw();
  // Борис is on i2 (Ayalon 12–20), which overlaps i1 (Azrieli 08–16).
  const r = await call(g, 'propose_action', { kind: 'reassign_shift', reason: 'Нужен на Азриэли', targets: [{ phone: '0500000002', instance_id: 'i1' }] });
  assert.ok(!r.result.isError, r.result.content[0].text);
  assert.match((await g.readTab('AgentActions')).slice(1).map((x) => x.join(' ')).join(''), /reassign_shift/);
  const [row] = await pending(g);
  await decideAction(g, row.id, true, 'Рома', 'https://x');
  assert.deepEqual((await listAssignments(g, { employeePhone: '972500000002' })).map((a) => a.instanceId), ['i1']);
});

test('change_sms_template: card shows было/станет; ✅ saves, ❌ keeps, no {link} refused', async () => {
  const { getSmsTemplates, DEFAULT_SMS_TEMPLATES } = await import('@scourage/worklog-core');
  const g = gw();
  const bad = await call(g, 'propose_action', { kind: 'change_sms_template', reason: 'короче', sms_template: { lang: 'ru', text: 'Без ссылки' } });
  assert.equal(bad.result.isError, true);
  const text = 'Рома зовёт тебя в FlowCat: {link}';
  const ok = await call(g, 'propose_action', { kind: 'change_sms_template', reason: 'короче', sms_template: { lang: 'ru', text } });
  assert.ok(!ok.result.isError, ok.result.content[0].text);
  const [row] = await pending(g);
  assert.equal(row.kind, 'change_sms_template');
  await decideAction(g, row.id, false, 'Рома', 'https://x');
  assert.equal((await getSmsTemplates(g)).ru.text, DEFAULT_SMS_TEMPLATES.ru);
  await call(g, 'propose_action', { kind: 'change_sms_template', reason: 'короче', sms_template: { lang: 'ru', text } });
  const row2 = (await pending(g))[1];
  assert.match((await decideAction(g, row2.id, true, 'Рома', 'https://x')).cardNote, /Выполнено/);
  assert.equal((await getSmsTemplates(g)).ru.text, text);
  assert.match((await pending(g))[1].result, /Шаблон SMS \(ru\) обновлён/);
});

test('change_sms_template card text has old, new, segments and price', async () => {
  const { smsCardHeader } = await import('./actions');
  const h = smsCardHeader('ru', 'Старый {link}', 'Новый {name} {link}');
  assert.match(h, /Было: «Старый \{link\}»/);
  assert.match(h, /Станет: «Новый \{name\} \{link\}»/);
  assert.match(h, /≈ \d+ сегм\. · \$0\.\d+ за SMS/);
});

test('unassign_template: only people on the pattern; ✅ takes them off and drops their future shifts from it', async () => {
  const g = gw();
  await call(g, 'propose_action', { kind: 'create_template', reason: 'x', targets: [{ phone: '0500000001' }],
    template: { place: 'Azrieli', valid_from: '2026-01-01', schedule: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '07:00', end: '15:00' }] } });
  await decideAction(g, (await pending(g))[0].id, true, 'Рома', 'https://x');
  const [t] = await listTemplates(g);
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jerusalem' });
  const { listInstances } = await import('@scourage/worklog-core');
  const tplIds = new Set((await listInstances(g, { from: today, to: '9999-12-31' })).filter((i) => i.templateId === t.id && i.date > today).map((i) => i.id));
  const futureOfAnna = async () => (await listAssignments(g, { employeePhone: '972500000001' })).filter((a) => tplIds.has(a.instanceId)).length;
  assert.ok((await futureOfAnna()) > 0, 'precondition: Anna has future shifts from the pattern');

  assert.ok((await call(g, 'propose_action', { kind: 'unassign_template', reason: 'x', template_id: 'nope', targets: [{ phone: '0500000001' }] })).result.isError);
  const r = await call(g, 'propose_action', { kind: 'unassign_template', reason: 'Переводим на Шафдан', template_id: t.id,
    targets: [{ phone: '0500000001' }, { phone: '0500000002' }] });
  assert.ok(!r.result.isError, r.result.content[0].text);
  assert.match(r.result.content[0].text, /не стоит в этом графике/);
  const row = (await pending(g)).at(-1)!;
  assert.equal(row.kind, 'unassign_template');
  assert.ok((await futureOfAnna()) > 0, 'nothing until a manager taps');
  assert.match((await decideAction(g, row.id, true, 'Рома', 'https://x')).cardNote, /Выполнено/);
  assert.equal((await listRecurring(g)).find((x) => x.templateId === t.id && x.employeePhone === '972500000001')!.active, false);
  assert.equal(await futureOfAnna(), 0);
});

test('set_language: card shows the language; ✅ saves it for each person, bad language refused', async () => {
  const g = gw();
  const { findWorker } = await import('@scourage/worklog-core');
  assert.ok((await call(g, 'propose_action', { kind: 'set_language', reason: 'x', lang: 'fr', targets: [{ phone: '0500000001' }] })).result.isError);
  const r = await call(g, 'propose_action', { kind: 'set_language', reason: 'Пишет на иврите', lang: 'he', targets: [{ phone: '0500000001' }, { phone: '0500000002' }] });
  assert.ok(!r.result.isError, r.result.content[0].text);
  assert.equal((await findWorker(g, '972500000001'))!.lang ?? '', '', 'nothing until a manager taps');
  const row = (await pending(g)).at(-1)!;
  assert.match((await decideAction(g, row.id, true, 'Рома', 'https://x')).cardNote, /Выполнено/);
  assert.equal((await findWorker(g, '972500000001'))!.lang, 'he');
  assert.equal((await findWorker(g, '972500000002'))!.lang, 'he');
  const w = JSON.parse((await call(g, 'get_worker', { query: '0500000001' })).result.content[0].text);
  assert.equal((w.worker ?? w).lang, 'he', 'Hermes can see the language');
});

test('workers show app usage: uses_app, last check-in, push on, how FlowCat can reach them', async () => {
  const g = gw();
  await g.appendRow('Attendance', ['a1', 'i1', '972500000001', '2026-12-01', '2026-12-01T06:01:00Z', 'in']);
  await g.writeHeaderRow('PushSubscriptions', ['phone', 'endpoint', 'active']);
  await g.appendRow('PushSubscriptions', ['972500000002', 'https://push/x', 'yes']);
  const list = JSON.parse((await call(g, 'list_workers', {})).result.content[0].text) as Array<Record<string, unknown>>;
  const anna = list.find((w) => w.phone === '972500000001')!;
  const boris = list.find((w) => w.phone === '972500000002')!;
  assert.deepEqual([anna.uses_app, anna.last_check_in, anna.push_on, anna.reachable_by], [true, '2026-12-01T06:01:00Z', false, 'none']);
  assert.deepEqual([boris.uses_app, boris.push_on, boris.reachable_by], [true, true, 'push']);
});

test('unassign_shift: only people on that shift; ✅ removes them from that one shift only', async () => {
  const g = gw();
  await g.appendRow('ShiftAssignments', ['i1', '972500000002', 'recurring', 'assigned', '', '', '']);
  const r = await call(g, 'propose_action', { kind: 'unassign_shift', reason: 'Две смены одновременно',
    targets: [{ phone: '0500000002', instance_id: 'i2' }, { phone: '0500000001', instance_id: 'i2' }] });
  assert.ok(!r.result.isError, r.result.content[0].text);
  assert.match(r.result.content[0].text, /не назначен/);
  assert.ok((await call(g, 'propose_action', { kind: 'unassign_shift', reason: 'x', targets: [{ phone: '0500000002' }] })).result.isError, 'instance_id required');
  const row = (await pending(g)).at(-1)!;
  assert.equal((await listAssignments(g, { employeePhone: '972500000002' })).length, 2, 'nothing until a manager taps');
  assert.match((await decideAction(g, row.id, true, 'Рома', 'https://x')).cardNote, /Выполнено/);
  assert.deepEqual((await listAssignments(g, { employeePhone: '972500000002' })).map((a) => a.instanceId), ['i1']);
});

test('message_worker: card shows the exact text; ✅ tries push/Telegram and says who must be called', async () => {
  const g = gw();
  assert.ok((await call(g, 'propose_action', { kind: 'message_worker', reason: 'x', targets: [{ phone: '0500000001' }] })).result.isError, 'message required');
  const r = await call(g, 'propose_action', { kind: 'message_worker', reason: 'Проверка уведомлений', message: 'Тестовое уведомление FlowCat', targets: [{ phone: '0500000001' }] });
  assert.ok(!r.result.isError, r.result.content[0].text);
  const row = (await pending(g)).at(-1)!;
  assert.ok(row.payload.includes('Тестовое уведомление FlowCat'));
  const d = await decideAction(g, row.id, true, 'Рома', 'https://x');
  assert.match(d.cardNote, /не удалось: 1/);
});

test('create_worker: new person becomes an invited worker (no ID), duplicate phone → worker_exists, never a manager', async () => {
  const g = gw();
  const r = await call(g, 'create_worker', { name: 'Иван Иванов', phone: '050-123-4567', city: 'Ашдод', role: 'admin' });
  assert.ok(!r.result.isError, r.result.content[0].text);
  assert.deepEqual(JSON.parse(r.result.content[0].text), { status: 'created', id: '972501234567', next: 'propose invite_to_app so they get the link and set their ID and password' });
  const w = rowsToObjects(await g.readTab('Workers')).find((o) => o.phone === '972501234567')!;
  assert.equal(w.name, 'Иван Иванов'); assert.equal(w.city, 'Ашдод'); assert.equal(w.onboarding, 'invited');
  assert.equal(w.teudat_zeut, ''); assert.ok(!w.role || w.role === 'worker'); assert.ok(!w.admin);
  const dup = await call(g, 'create_worker', { name: 'X', phone: '0500000001' });
  assert.deepEqual(JSON.parse(dup.result.content[0].text), { refused: 'worker_exists', name: 'Анна' });
  assert.equal(JSON.parse((await call(g, 'create_worker', { name: 'Y', phone: '12' })).result.content[0].text).refused, 'invalid_phone');
  assert.equal(JSON.parse((await call(g, 'create_worker', { name: '', phone: '0509999999' })).result.content[0].text).refused, 'name_required');
});

test('whatsapp_message: shows text and Roma; skips people without WhatsApp; ✅ queues only while sending is on', async () => {
  const { setWaSend } = await import('@scourage/worklog-core');
  const g = gw();
  const { updateWorkerCells } = await import('@scourage/worklog-core');
  await updateWorkerCells(g, '972500000001', { wa_matched: 'yes' });
  await updateWorkerCells(g, '972500000002', { wa_matched: 'no' });
  assert.ok((await call(g, 'propose_action', { kind: 'whatsapp_message', reason: 'x', targets: [{ phone: '0500000001' }] })).result.isError, 'message required');
  const r = await call(g, 'propose_action', { kind: 'whatsapp_message', reason: 'Проверка', message: 'Привет из FlowCat', targets: [{ phone: '0500000001' }, { phone: '0500000002' }] });
  assert.ok(!r.result.isError, r.result.content[0].text);
  const out = JSON.parse(r.result.content[0].text);
  assert.equal(out.people, 1);
  assert.match(out.skipped.join(), /нет WhatsApp/);
  const row = (await pending(g)).at(-1)!;
  await decideAction(g, row.id, true, 'Рома', 'https://x');
  assert.match((await pending(g)).find((o) => o.id === row.id)!.result, /выключена/);
  const r2 = await call(g, 'propose_action', { kind: 'whatsapp_message', reason: 'Проверка', message: 'Привет из FlowCat', targets: [{ phone: '0500000001' }] });
  assert.ok(!r2.result.isError);
  await setWaSend(g, true, 'Рома');
  const id2 = (await pending(g)).at(-1)!.id;
  await decideAction(g, id2, true, 'Рома', 'https://x');
  assert.match((await pending(g)).find((o) => o.id === id2)!.result, /очеред/);
  const ob = rowsToObjects(await g.readTab('WaOutbox'));
  assert.deepEqual(ob.map((o) => [o.phone, o.text, o.status]), [['972500000001', 'Привет из FlowCat', 'pending']]);
  assert.ok((await pending(g)).filter((o) => o.kind === 'whatsapp_message').every((o) => !o.payload.includes('Привет')), 'text not kept in decided cards');
});

test('worker info says who is on WhatsApp and lists it as a channel', async () => {
  const g = gw();
  const { updateWorkerCells } = await import('@scourage/worklog-core');
  await updateWorkerCells(g, '972500000001', { wa_matched: 'yes' });
  const w = JSON.parse((await call(g, 'get_worker', { query: 'Анна' })).result.content[0].text);
  assert.equal(w.on_whatsapp, 'yes');
  assert.equal(w.reachable_by, 'whatsapp');
  const b = JSON.parse((await call(g, 'get_worker', { query: 'Борис' })).result.content[0].text);
  assert.equal(b.on_whatsapp, 'unknown');
  assert.equal(b.reachable_by, 'none');
});

const attGw = () => createMemoryGateway({
    Workers: [['phone', 'name', 'active', 'teudat_zeut'], ['972500000001', 'Анна', 'yes', '111111111']],
    ShiftInstances: [['id', 'template_id', 'location', 'date', 'start', 'end', 'headcount', 'status'], ['i1', '', 'Azrieli', '2026-11-17', '08:00', '16:00', '1', 'scheduled']],
    ShiftAssignments: [['instance_id', 'employee_phone']],
    Attendance: [
      ['id', 'instance_id', 'employee_phone', 'date', 'check_in_at', 'check_out_at', 'hours', 'status'],
      ['a1', 'i1', '972500000001', '2026-11-17', '2026-11-17T06:02:00.000Z', '', '', 'open'],
    ],
    Places: [['place_name', 'address', 'active'], ['Azrieli', 'Tel Aviv', 'yes']],
});

test('list_attendance: records with id and Israel local times', async () => {
  const g = attGw();
  const r = await call(g, 'list_attendance', { from: '2026-11-17', to: '2026-11-17' });
  const [a] = JSON.parse(r.result.content[0].text);
  assert.equal(a.attendance_id, 'a1');
  assert.equal(a.name, 'Анна');
  assert.equal(a.place, 'Azrieli');
  assert.equal(a.check_in, '2026-11-17 08:02');
  assert.equal(a.check_out, '');
});

test('list_attendance: minutes vs the planned shift; get_worker: gender, birth date, preferred shifts', async () => {
  const g = attGw();
  const [a] = JSON.parse((await call(g, 'list_attendance', { from: '2026-11-17', to: '2026-11-17' })).result.content[0].text);
  assert.equal(a.late_min, 2);
  assert.equal(a.left_early_min, null);
  const { updateWorkerCells } = await import('@scourage/worklog-core');
  await updateWorkerCells(g, '972500000001', { gender: 'female', birthdate: '1990-05-01', schedule: 'nights' });
  const w = JSON.parse((await call(g, 'get_worker', { query: 'Анна' })).result.content[0].text);
  assert.equal(w.gender, 'female');
  assert.equal(w.birthdate, '1990-05-01');
  assert.equal(w.preferred_shifts, 'nights');
  assert.ok(!JSON.stringify(w).includes('111111111'), 'no ID number');
});

test('fix_attendance: card shows before → after; ✅ writes the corrected times and hours', async () => {
  const g = attGw();
  const bad = await call(g, 'propose_action', { kind: 'fix_attendance', reason: 'забыла отметить уход', attendance: { id: 'a1', check_out: '2026-11-17 07:00' } });
  assert.ok(bad.result.isError, 'check-out before check-in refused');
  const r = await call(g, 'propose_action', { kind: 'fix_attendance', reason: 'забыла отметить уход', attendance: { id: 'a1', check_out: '2026-11-17 16:00' } });
  assert.ok(!r.result.isError, r.result.content[0].text);
  const [row] = await pending(g);
  assert.equal(row.kind, 'fix_attendance');
  const res = await decideAction(g, row.id, true, 'Алекс', 'https://x');
  assert.match(res.cardNote, /Выполнено/);
  const [att] = rowsToObjects(await g.readTab('Attendance'));
  assert.equal(att.check_out_at, '2026-11-17T14:00:00.000Z');
  assert.equal(att.hours, '7.97');
  assert.equal(att.status, 'corrected');
  assert.match((await pending(g))[0].result, /Анна.*уход 16:00/);
});

test('fix_attendance via do_action: the manager naming the time is the permission; words without that time are refused', async () => {
  const g = attGw();
  const env = { ...process.env };
  process.env.TELEGRAM_BOT_TOKEN = '';
  try {
    const wrong = await call(g, 'do_action', { kind: 'fix_attendance', decision: 'approve', permission: 'Володя, она отработала до 15:00', reason: 'забыла отметить уход', attendance: { id: 'a1', check_out: '2026-11-17 16:00' } });
    assert.ok(wrong.result.isError, 'time not in the manager\'s words');
    assert.match(wrong.result.content[0].text, /16:00/);
    const ok = await call(g, 'do_action', { kind: 'fix_attendance', decision: 'approve', permission: 'Володя, она отработала до 16:00', reason: 'забыла отметить уход', attendance: { id: 'a1', check_out: '2026-11-17 16:00' } });
    assert.ok(!ok.result.isError, ok.result.content[0].text);
    const [att] = rowsToObjects(await g.readTab('Attendance'));
    assert.equal(att.check_out_at, '2026-11-17T14:00:00.000Z');
    assert.equal(att.status, 'corrected');
  } finally {
    process.env = env;
  }
});

const closeGw = () => createMemoryGateway({
    Workers: [['phone', 'name', 'active', 'teudat_zeut'], ['972500000001', 'Анна', 'yes', '111111111'], ['972500000002', 'Борис', 'yes', '222222222']],
    ShiftInstances: [['id', 'template_id', 'location', 'date', 'start', 'end', 'headcount', 'status'], ['i1', '', 'Azrieli', '2026-11-17', '08:00', '16:00', '1', 'scheduled']],
    ShiftAssignments: [['instance_id', 'employee_phone']],
    Attendance: [
      ['id', 'instance_id', 'employee_phone', 'date', 'check_in_at', 'check_out_at', 'hours', 'status'],
      ['a1', 'i1', '972500000001', '2026-11-17', '2026-11-17T06:02:00.000Z', '', '', 'open'],
      ['a2', 'ix', '972500000002', '2026-11-18', '2026-11-18T16:00:00.000Z', '', '', 'open'],
      ['a3', 'i1', '972500000001', '2026-11-19', '2026-11-19T06:00:00.000Z', '2026-11-19T10:00:00.000Z', '4', 'closed'],
      ['a4', 'i1', '972500000001', '2026-12-01', '2026-12-01T06:00:00.000Z', '', '', 'open'],
    ],
    Places: [['place_name', 'address', 'active'], ['Azrieli', 'Tel Aviv', 'yes']],
});

test('close_open_shifts: one card for all open records in the period; ✅ closes them at check-in + N hours', async () => {
  const g = closeGw();
  const r = await call(g, 'propose_action', { kind: 'close_open_shifts', reason: 'Рома: закрыть всё до ноября, +8 часов', close: { from: '2026-07-01', to: '2026-11-30', hours: 8 } });
  assert.ok(!r.result.isError, r.result.content[0].text);
  const [row] = await pending(g);
  assert.equal(row.kind, 'close_open_shifts');
  await decideAction(g, row.id, true, 'Рома', 'https://x');
  const att = rowsToObjects(await g.readTab('Attendance'));
  const by = (id: string) => att.find((a) => a.id === id)!;
  assert.equal(by('a1').check_out_at, '2026-11-17T14:02:00.000Z');
  assert.equal(by('a1').hours, '8');
  assert.equal(by('a1').status, 'corrected');
  assert.equal(by('a2').check_out_at, '2026-11-19T00:00:00.000Z', 'night shift ends next day');
  assert.equal(by('a3').check_out_at, '2026-11-19T10:00:00.000Z', 'closed record untouched');
  assert.equal(by('a4').check_out_at, '', 'December untouched');
  assert.match((await pending(g))[0].result, /2/);
});

test('close_open_shifts: without hours closes at the planned shift end; people filter; no shift → skipped', async () => {
  const g = closeGw();
  const r = await call(g, 'propose_action', { kind: 'close_open_shifts', reason: 'x', close: { from: '2026-11-01', to: '2026-11-30' } });
  assert.ok(!r.result.isError, r.result.content[0].text);
  await decideAction(g, (await pending(g))[0].id, true, 'Рома', 'https://x');
  const att = rowsToObjects(await g.readTab('Attendance'));
  assert.equal(att.find((a) => a.id === 'a1')!.check_out_at, '2026-11-17T14:00:00.000Z');
  assert.equal(att.find((a) => a.id === 'a2')!.check_out_at, '', 'no planned shift → left open');
  const g2 = closeGw();
  await call(g2, 'propose_action', { kind: 'close_open_shifts', reason: 'x', close: { from: '2026-11-01', to: '2026-11-30', hours: 8 }, targets: [{ phone: '972500000002' }] });
  await decideAction(g2, (await pending(g2))[0].id, true, 'Рома', 'https://x');
  const att2 = rowsToObjects(await g2.readTab('Attendance'));
  assert.equal(att2.find((a) => a.id === 'a1')!.check_out_at, '', 'Анна not in the filter');
  assert.notEqual(att2.find((a) => a.id === 'a2')!.check_out_at, '');
});

test('close_open_shifts: refused for today/future periods, nothing open, and via do_action (always a card)', async () => {
  const g = closeGw();
  assert.ok((await call(g, 'propose_action', { kind: 'close_open_shifts', reason: 'x', close: { from: '2026-11-01', to: '2999-01-01', hours: 8 } })).result.isError);
  assert.ok((await call(g, 'propose_action', { kind: 'close_open_shifts', reason: 'x', close: { from: '2026-10-01', to: '2026-10-31', hours: 8 } })).result.isError, 'nothing open');
  assert.ok((await call(g, 'propose_action', { kind: 'close_open_shifts', reason: 'x', close: { from: '2026-11-01', to: '2026-11-30', hours: 30 } })).result.isError, 'hours 1..16');
  const d = await call(g, 'do_action', { kind: 'close_open_shifts', decision: 'approve', permission: 'закрой всё без карточки', reason: 'x', close: { from: '2026-11-01', to: '2026-11-30', hours: 8 } });
  assert.ok(d.result.isError);
  assert.equal(rowsToObjects(await g.readTab('Attendance')).find((a) => a.id === 'a1')!.check_out_at, '');
});

test('fix_attendance: a time far outside the planned shift is flagged (card still posted); list_places shows switched-off places', async () => {
  const g = attGw();
  const r = await call(g, 'propose_action', { kind: 'fix_attendance', reason: 'x', attendance: { id: 'a1', check_out: '2026-11-17 19:30' } });
  assert.ok(!r.result.isError, r.result.content[0].text);
  assert.match(JSON.parse(r.result.content[0].text).warning, /уход на 3 ч 30 мин позже конца смены 08:00–16:00/);
  const ok = await call(g, 'propose_action', { kind: 'fix_attendance', reason: 'x', attendance: { id: 'a1', check_out: '2026-11-17 16:20' } });
  assert.equal(JSON.parse(ok.result.content[0].text).warning, undefined);
  const pg = placeGw();
  await pg.updateRow('Places', 2, ['Azrieli', 'no']);
  const [p] = JSON.parse((await call(pg, 'list_places', {})).result.content[0].text);
  assert.equal(p.active, false);
});

test('fix_attendance: unknown record or no time → error', async () => {
  const g = attGw();
  assert.ok((await call(g, 'propose_action', { kind: 'fix_attendance', reason: 'x', attendance: { id: 'zz', check_out: '2026-11-17 16:00' } })).result.isError);
  assert.ok((await call(g, 'propose_action', { kind: 'fix_attendance', reason: 'x', attendance: { id: 'a1' } })).result.isError);
});

const placeGw = () => createMemoryGateway({
  Workers: [['phone', 'name', 'active', 'teudat_zeut', 'places'], ['972500000001', 'Анна', 'yes', '1', 'Azrieli']],
  Places: [
    ['place_name', 'active', 'lat', 'lng', 'place_id', 'address', 'client', 'geofence_radius_m', 'contact', 'base_rate', 'required_attributes', 'notes', 'grace_mins'],
    ['Azrieli', 'yes', '32.07', '34.79', '', 'Derech Menachem Begin 132', 'Azrieli Group', '150', '', '55', '', '', ''],
  ],
  ShiftTemplates: [['id', 'location', 'label', 'days', 'start', 'end', 'headcount', 'valid_from', 'valid_to', 'active'], ['t1', 'Azrieli', 'утро', 'Sun', '08:00', '16:00', '1', '2026-01-01', '', 'yes']],
  ShiftInstances: [['id', 'template_id', 'location', 'date', 'start', 'end', 'headcount', 'status'], ['i1', 't1', 'Azrieli', '2099-01-04', '08:00', '16:00', '1', 'scheduled']],
  ShiftAssignments: [['instance_id', 'employee_phone']],
});

test('list_places: name, address, client, zone; never the pay rate', async () => {
  const r = await call(placeGw(), 'list_places', {});
  const [p] = JSON.parse(r.result.content[0].text);
  assert.equal(p.name, 'Azrieli');
  assert.equal(p.geofence_radius_m, '150');
  assert.ok(!('base_rate' in p) && !JSON.stringify(p).includes('55'));
});

test('add_place: card with address and map link; ✅ creates it; duplicate refused', async () => {
  const g = placeGw();
  assert.ok((await call(g, 'propose_action', { kind: 'add_place', reason: 'новый объект', place: { name: 'azrieli', lat: 32, lng: 34 } })).result.isError, 'duplicate name');
  const r = await call(g, 'propose_action', { kind: 'add_place', reason: 'новый объект', place: { name: 'Ayalon Mall', address: 'Abba Hillel 301', lat: 32.1, lng: 34.8, client: 'Ayalon' } });
  assert.ok(!r.result.isError, r.result.content[0].text);
  const [row] = await pending(g);
  await decideAction(g, row.id, true, 'Алекс', 'https://x');
  const p = rowsToObjects(await g.readTab('Places')).find((o) => o.place_name === 'Ayalon Mall');
  assert.ok(p);
  assert.equal(p.lat, '32.1');
  assert.equal(p.client, 'Ayalon');
});

test('edit_place: rename moves shifts, templates and worker lists; pay rate untouched', async () => {
  const g = placeGw();
  const r = await call(g, 'propose_action', { kind: 'edit_place', reason: 'новое имя', place: { name: 'Azrieli', new_name: 'Azrieli Tower', notes: 'вход с парковки' } });
  assert.ok(!r.result.isError, r.result.content[0].text);
  const [row] = await pending(g);
  await decideAction(g, row.id, true, 'Алекс', 'https://x');
  const [p] = rowsToObjects(await g.readTab('Places'));
  assert.equal(p.place_name, 'Azrieli Tower');
  assert.equal(p.notes, 'вход с парковки');
  assert.equal(p.base_rate, '55');
  assert.equal(rowsToObjects(await g.readTab('ShiftInstances'))[0].location, 'Azrieli Tower');
  assert.equal(rowsToObjects(await g.readTab('Workers'))[0].places, 'Azrieli Tower');
  assert.match((await pending(g))[0].result, /смен: 1/);
});

test('delete_place: card warns what goes; ✅ switches it off, deletes schedules, cancels future shifts', async () => {
  const g = placeGw();
  const r = await call(g, 'propose_action', { kind: 'delete_place', reason: 'контракт закончился', place: { name: 'Azrieli' } });
  assert.ok(!r.result.isError, r.result.content[0].text);
  const [row] = await pending(g);
  await decideAction(g, row.id, true, 'Алекс', 'https://x');
  assert.equal(rowsToObjects(await g.readTab('Places'))[0].active, 'no');
  assert.equal(rowsToObjects(await g.readTab('ShiftInstances'))[0].status, 'cancelled');
});

test('edit_place active: switches a place off and back on; add_place of a switched-off name points to it', async () => {
  const g = placeGw();
  const off = await call(g, 'propose_action', { kind: 'edit_place', reason: 'пауза', place: { name: 'Azrieli', active: false } });
  assert.ok(!off.result.isError, off.result.content[0].text);
  await decideAction(g, (await pending(g))[0].id, true, 'Алекс', 'https://x');
  assert.equal(rowsToObjects(await g.readTab('Places'))[0].active, 'no');
  const dup = await call(g, 'propose_action', { kind: 'add_place', reason: 'x', place: { name: 'Azrieli', lat: 32, lng: 34 } });
  assert.match(dup.result.content[0].text, /выключен.*edit_place.*active/);
  const on = await call(g, 'propose_action', { kind: 'edit_place', reason: 'снова работаем', place: { name: 'Azrieli', active: true } });
  assert.ok(!on.result.isError, on.result.content[0].text);
  const row = (await pending(g)).find((a) => a.status === 'pending')!;
  await decideAction(g, row.id, true, 'Алекс', 'https://x');
  const [p] = rowsToObjects(await g.readTab('Places'));
  assert.equal(p.active, 'yes');
  assert.equal(p.base_rate, '55');
});

test('cancel_shift: card names the people on it; ✅ cancels it and lists whom to tell', async () => {
  const g = placeGw();
  await g.writeHeaderRow('ShiftAssignments', ['instance_id', 'employee_phone', 'status']);
  await g.appendRow('ShiftAssignments', ['i1', '972500000001', 'assigned']);
  assert.ok((await call(g, 'propose_action', { kind: 'cancel_shift', reason: 'x', instance_id: 'nope' })).result.isError);
  const r = await call(g, 'propose_action', { kind: 'cancel_shift', reason: 'дубль', instance_id: 'i1' });
  assert.ok(!r.result.isError, r.result.content[0].text);
  const [row] = await pending(g);
  await decideAction(g, row.id, true, 'Алекс', 'https://x');
  assert.equal(rowsToObjects(await g.readTab('ShiftInstances'))[0].status, 'cancelled');
  assert.match((await pending(g))[0].result, /Анна.*\+972500000001/);
  assert.ok((await call(g, 'propose_action', { kind: 'cancel_shift', reason: 'x', instance_id: 'i1' })).result.isError, 'already cancelled');
});

test('delete_template: ✅ switches the schedule off and cancels its future shifts', async () => {
  const g = placeGw();
  const r = await call(g, 'propose_action', { kind: 'delete_template', reason: 'не нужен', template_id: 't1' });
  assert.ok(!r.result.isError, r.result.content[0].text);
  await decideAction(g, (await pending(g))[0].id, true, 'Алекс', 'https://x');
  assert.equal(rowsToObjects(await g.readTab('ShiftTemplates'))[0].active, 'no');
  assert.equal(rowsToObjects(await g.readTab('ShiftInstances'))[0].status, 'cancelled');
});

test('edit_template: ✅ changes only the label', async () => {
  const g = placeGw();
  assert.ok((await call(g, 'propose_action', { kind: 'edit_template', reason: 'x', template_id: 't1' })).result.isError, 'label required');
  const r = await call(g, 'propose_action', { kind: 'edit_template', reason: 'опечатка', template_id: 't1', label: 'ночь' });
  assert.ok(!r.result.isError, r.result.content[0].text);
  await decideAction(g, (await pending(g))[0].id, true, 'Алекс', 'https://x');
  const [t] = rowsToObjects(await g.readTab('ShiftTemplates'));
  assert.equal(t.label, 'ночь');
  assert.equal(t.location, 'Azrieli');
  assert.equal(t.start, '08:00');
  assert.equal(t.active, 'yes');
});

test('do_action approve: needs the manager\'s permission words; any kind runs at once, full card to the group', async () => {
  const g = placeGw();
  await g.writeHeaderRow('ShiftAssignments', ['instance_id', 'employee_phone', 'status']);
  await g.appendRow('ShiftAssignments', ['i1', '972500000001', 'assigned']);
  const sent: Array<{ text: string; reply_markup?: unknown }> = [];
  const env = { ...process.env };
  const realFetch = globalThis.fetch;
  process.env.TELEGRAM_BOT_TOKEN = 'tok';
  process.env.TELEGRAM_CALLS_CHAT_ID = '-100';
  globalThis.fetch = (async (_u: unknown, init?: { body?: string }) => { sent.push(JSON.parse(init?.body ?? '{}')); return new Response('{"ok":true}'); }) as typeof fetch;
  try {
    const noDecision = await call(g, 'do_action', { kind: 'unassign_shift', reason: 'x', targets: [{ phone: '972500000001', instance_id: 'i1' }] });
    assert.match(noDecision.result.content[0].text, /YOU decide/);
    const noPerm = await call(g, 'do_action', { kind: 'unassign_shift', decision: 'approve', reason: 'x', targets: [{ phone: '972500000001', instance_id: 'i1' }] });
    assert.ok(noPerm.result.isError);
    assert.match(noPerm.result.content[0].text, /permission/);
    assert.equal(sent.length, 0);
    const un = await call(g, 'do_action', { kind: 'unassign_shift', permission: 'сними её, можно без подтверждения', reason: 'менеджер попросил', targets: [{ phone: '972500000001', instance_id: 'i1' }] });
    assert.ok(!un.result.isError, un.result.content[0].text);
    assert.equal(sent.length, 1, JSON.stringify(sent));
    assert.match(sent[0].text, /Анна/);
    assert.match(sent[0].text, /Почему: менеджер попросил/);
    assert.match(sent[0].text, /✅ Одобрено Володей/);
    assert.match(sent[0].text, /можно без подтверждения/);
    assert.ok(!sent[0].reply_markup, 'no ✅/❌ buttons');
    const [row] = await pending(g);
    assert.equal(row.status, 'done');
    assert.match(row.decided_by, /Володя без подтверждения/);
    // a kind outside the old three: edit_template
    const e = await call(g, 'do_action', { kind: 'edit_template', decision: 'approve', permission: 'переименуй, без карточки', reason: 'x', template_id: 't1', label: 'ночь' });
    assert.ok(!e.result.isError, e.result.content[0].text);
    assert.equal(rowsToObjects(await g.readTab('ShiftTemplates'))[0].label, 'ночь');
    assert.ok((await call(g, 'do_action', { kind: 'cancel_shift', decision: 'approve', permission: 'ok', reason: 'x', instance_id: 'nope' })).result.isError);
  } finally {
    globalThis.fetch = realFetch;
    process.env = env;
  }
});

test('do_action reject: nothing changes, the group sees the rejected card with the reason', async () => {
  const g = placeGw();
  await g.writeHeaderRow('ShiftAssignments', ['instance_id', 'employee_phone', 'status']);
  await g.appendRow('ShiftAssignments', ['i1', '972500000001', 'assigned']);
  const sent: Array<{ text: string }> = [];
  const env = { ...process.env };
  const realFetch = globalThis.fetch;
  process.env.TELEGRAM_BOT_TOKEN = 'tok';
  process.env.TELEGRAM_CALLS_CHAT_ID = '-100';
  globalThis.fetch = (async (_u: unknown, init?: { body?: string }) => { sent.push(JSON.parse(init?.body ?? '{}')); return new Response('{"ok":true}'); }) as typeof fetch;
  try {
    assert.ok((await call(g, 'do_action', { kind: 'cancel_shift', decision: 'reject', reason: 'x', instance_id: 'i1' })).result.isError, 'reject needs a note');
    const r = await call(g, 'do_action', { kind: 'cancel_shift', decision: 'reject', note: 'на смене Анна, её некем заменить', reason: 'дубль?', instance_id: 'i1' });
    assert.ok(!r.result.isError, r.result.content[0].text);
    assert.equal(rowsToObjects(await g.readTab('ShiftInstances'))[0].status === 'cancelled', false);
    assert.equal(sent.length, 1);
    assert.match(sent[0].text, /❌ Отклонено Володей: на смене Анна/);
    assert.equal((await pending(g))[0].status, 'rejected');
  } finally {
    globalThis.fetch = realFetch;
    process.env = env;
  }
});

test('invite_to_app channel whatsapp: Roma\'s text with the link goes to the outbox; off → link posted for a manager', async () => {
  const { setWaSend } = await import('@scourage/worklog-core');
  const g = gw();
  await setWaSend(g, true, 'Рома');
  const r = await call(g, 'propose_action', { kind: 'invite_to_app', channel: 'whatsapp', targets: [{ phone: '0500000001' }], reason: 'нет приложения' });
  assert.ok(!r.result.isError, r.result.content[0].text);
  const [row] = await pending(g);
  await decideAction(g, row.id, true, 'Алекс', 'https://x');
  const [out] = rowsToObjects(await g.readTab('WaOutbox'));
  assert.match(out.text, /^Привет, это Рома, чтобы нам было удобнее работать, я сделал приложение \S+\/join\/\w+, тебе нужно только зарегистрироваться\.$/);
  assert.equal(out.phone, '972500000001');
  assert.equal(rowsToObjects(await g.readTab('SmsLog')).length, 0, 'no SMS');

  const g2 = gw();
  await call(g2, 'propose_action', { kind: 'invite_to_app', channel: 'whatsapp', targets: [{ phone: '0500000001' }], reason: 'x' });
  const [row2] = await pending(g2);
  await decideAction(g2, row2.id, true, 'Алекс', 'https://x');
  assert.match((await pending(g2))[0].result, /выключена.*\/join\//s);
});

test('invite_to_app channel whatsapp: worker known not on WhatsApp is skipped; bad channel refused', async () => {
  const g = gw();
  const { updateWorkerCells } = await import('@scourage/worklog-core');
  await updateWorkerCells(g, '972500000001', { wa_matched: 'no' });
  const r = await call(g, 'propose_action', { kind: 'invite_to_app', channel: 'whatsapp', targets: [{ phone: '0500000001' }], reason: 'x' });
  assert.ok(r.result.isError);
  assert.match(r.result.content[0].text, /нет WhatsApp/);
  assert.ok((await call(g, 'propose_action', { kind: 'invite_to_app', channel: 'pigeon', targets: [{ phone: '0500000002' }], reason: 'x' })).result.isError);
});

test('mark_absent: card lists her shifts in the dates; ✅ records approved leave and takes her off them', async () => {
  const g = placeGw();
  await g.appendRow('ShiftInstances', ['i2', 't1', 'Azrieli', '2099-01-11', '08:00', '16:00', '1', 'scheduled']);
  await g.writeHeaderRow('ShiftAssignments', ['instance_id', 'employee_phone', 'status']);
  await g.appendRow('ShiftAssignments', ['i1', '972500000001', 'assigned']);
  await g.appendRow('ShiftAssignments', ['i2', '972500000001', 'assigned']);
  assert.ok((await call(g, 'propose_action', { kind: 'mark_absent', reason: 'x', targets: [{ phone: '972500000001' }], leave: { type: 'sick', from: '2099-01-05', to: '2099-01-04' } })).result.isError, 'from > to');
  const r = await call(g, 'propose_action', { kind: 'mark_absent', reason: 'болеет', targets: [{ phone: '972500000001' }], leave: { type: 'sick', from: '2099-01-04', to: '2099-01-04' } });
  assert.ok(!r.result.isError, r.result.content[0].text);
  await decideAction(g, (await pending(g))[0].id, true, 'Рома', 'https://x');
  const [lv] = rowsToObjects(await g.readTab('Leave'));
  assert.equal(lv.type, 'sick');
  assert.equal(lv.status, 'approved');
  assert.equal(lv.from, '2099-01-04');
  const left = rowsToObjects(await g.readTab('ShiftAssignments')).filter((x) => x.status === 'assigned').map((x) => x.instance_id);
  assert.deepEqual(left, ['i2'], 'only the shift in the dates is freed');
  assert.match((await pending(g))[0].result, /болеет 04\.01.*нужна замена/);
});

test('list_shifts query: by Hebrew place part or worker name', async () => {
  const g = placeGw();
  await g.writeHeaderRow('ShiftAssignments', ['instance_id', 'employee_phone', 'status']);
  await g.appendRow('ShiftAssignments', ['i1', '972500000001', 'assigned']);
  const q = async (query: string) => JSON.parse((await call(g, 'list_shifts', { from: '2099-01-01', to: '2099-01-20', query })).result.content[0].text).length;
  assert.equal(await q('azri'), 1);
  assert.equal(await q('анна'), 1);
  assert.equal(await q('0500000001'), 1);
  assert.equal(await q('нет такого'), 0);
});

test('dates: weekday + today/tomorrow next to every date; the words today/tomorrow are accepted', async () => {
  const g = placeGw();
  const now = JSON.parse((await call(g, 'now', {})).result.content[0].text);
  const today = now.dates.today as string;
  assert.match(now.today, /\(сегодня\)$/);
  assert.match(now.tomorrow, /\(завтра\)$/);
  assert.equal(dayOf('2026-12-06', 'Asia/Jerusalem').split(' ')[0], 'воскресенье');
  await g.appendRow('ShiftInstances', ['i9', 't1', 'Azrieli', today, '08:00', '16:00', '1', 'scheduled']);
  const rows = JSON.parse((await call(g, 'list_shifts', { from: 'today', to: 'tomorrow' })).result.content[0].text);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].date, today);
  assert.match(rows[0].day, /\(сегодня\)$/);
});

test('edit_template schedule: add Friday in place — template updated, Friday shifts generated', async () => {
  const g = placeGw();
  const r = await call(g, 'propose_action', { kind: 'edit_template', reason: 'добавить пятницу', template_id: 't1', schedule: [{ days: [0], start: '08:00', end: '16:00' }, { days: [5], start: '07:00', end: '13:00' }] });
  assert.ok(!r.result.isError, r.result.content[0].text);
  assert.ok((await call(g, 'propose_action', { kind: 'edit_template', reason: 'x', template_id: 't1', schedule: [{ days: [0], start: '08:00', end: '16:00' }] })).result.isError, 'nothing to change');
  await decideAction(g, (await pending(g))[0].id, true, 'Рома', 'https://x');
  assert.equal((await pending(g))[0].status, 'done', (await pending(g))[0].result);
  const [t] = await listTemplates(g);
  assert.deepEqual(t.dayTimes.map((d) => `${d.day} ${d.start}-${d.end}`), ['Sun 08:00-16:00', 'Fri 07:00-13:00']);
  assert.equal(t.label, 'утро', 'name kept');
  const fri = rowsToObjects(await g.readTab('ShiftInstances')).filter((i) => i.template_id === 't1' && new Date(`${i.date}T12:00:00Z`).getUTCDay() === 5);
  assert.ok(fri.length > 0, 'Friday shifts generated');
  assert.equal(fri[0].start, '07:00');
});

const noShowGw = () => createMemoryGateway({
    Workers: [['phone', 'name', 'active', 'teudat_zeut'], ['972500000001', 'Анна', 'yes', '111111111'], ['972500000002', 'Борис', 'yes', ''], ['972500000003', 'Вера', 'yes', '']],
    ShiftInstances: [['id', 'template_id', 'location', 'date', 'start', 'end', 'headcount', 'status'], ['i1', '', 'Azrieli', '2026-11-17', '08:00', '16:00', '2', 'scheduled']],
    ShiftAssignments: [['instance_id', 'employee_phone', 'source', 'status'], ['i1', '972500000001', 'manual', 'assigned'], ['i1', '972500000002', 'manual', 'assigned']],
    Attendance: [
      ['id', 'instance_id', 'employee_phone', 'date', 'check_in_at', 'check_out_at', 'hours', 'status'],
      ['a1', 'i1', '972500000001', '2026-11-17', '2026-11-17T06:02:00.000Z', '', '', 'open'],
    ],
    Places: [['place_name', 'address', 'active'], ['Azrieli', 'Tel Aviv', 'yes']],
});
const noShow = (o: Record<string, string>) => ({ kind: 'fix_attendance', reason: 'не отметился', attendance: { instance_id: 'i1', check_in: '2026-11-17 08:00', check_out: '2026-11-17 16:00', ...o } });

test('fix_attendance without id: creates a record for an assigned worker who never checked in', async () => {
  const g = noShowGw();
  const r = await call(g, 'propose_action', noShow({ phone: '0500000002' }));
  assert.ok(!r.result.isError, r.result.content[0].text);
  const [row] = await pending(g);
  const res = await decideAction(g, row.id, true, 'Алекс', 'https://x');
  assert.match(res.cardNote, /Выполнено.*Борис.*приход 08:00 уход 16:00/);
  const made = rowsToObjects(await g.readTab('Attendance')).find((a) => a.employee_phone === '972500000002')!;
  assert.equal(made.instance_id, 'i1');
  assert.equal(made.date, '2026-11-17');
  assert.equal(made.check_in_at, '2026-11-17T06:00:00.000Z');
  assert.equal(made.check_out_at, '2026-11-17T14:00:00.000Z');
  assert.equal(made.hours, '8');
  assert.equal(made.status, 'corrected');
  // A second ✅ path can't double it: the worker now has a record for this shift.
  const again = await call(g, 'propose_action', noShow({ phone: '0500000002' }));
  assert.ok(again.result.isError);
});

test('fix_attendance without id: refusals — not on the shift, already has a record, missing time, future', async () => {
  const g = noShowGw();
  const notOn = await call(g, 'propose_action', noShow({ phone: '0500000003' }));
  assert.ok(notOn.result.isError);
  assert.match(notOn.result.content[0].text, /assign_shift/);
  const has = await call(g, 'propose_action', noShow({ phone: '0500000001' }));
  assert.ok(has.result.isError);
  assert.match(has.result.content[0].text, /a1/);
  const noOut = await call(g, 'propose_action', noShow({ phone: '0500000002', check_out: '' }));
  assert.ok(noOut.result.isError, 'both times are required');
  const future = await call(g, 'propose_action', noShow({ phone: '0500000002', check_in: '2099-01-01 08:00', check_out: '2099-01-01 16:00' }));
  assert.ok(future.result.isError);
  assert.equal((await pending(g)).length, 0);
});

test('fix_attendance without id via do_action: the manager must name both times', async () => {
  const g = noShowGw();
  const env = { ...process.env };
  process.env.TELEGRAM_BOT_TOKEN = '';
  try {
    const half = await call(g, 'do_action', { ...noShow({ phone: '0500000002' }), decision: 'approve', permission: 'Борис ушёл в 16:00' });
    assert.ok(half.result.isError, 'check-in time not named');
    const ok = await call(g, 'do_action', { ...noShow({ phone: '0500000002' }), decision: 'approve', permission: 'Борис работал с 8:00 до 16:00, внеси' });
    assert.ok(!ok.result.isError, ok.result.content[0].text);
    assert.ok(rowsToObjects(await g.readTab('Attendance')).some((a) => a.employee_phone === '972500000002' && a.status === 'corrected'));
  } finally {
    process.env = env;
  }
});

test('list_attendance: one row per assigned shift — app record, hand-typed hours, and no record', async () => {
  const g = noShowGw();
  await g.writeHeaderRow('WorkLogs', ['logged_at', 'phone', 'name', 'id', 'place', 'date', 'start', 'end', 'hours']);
  await g.appendRow('WorkLogs', ['', '0500000002', 'Борис', 'w1', 'Azrieli', '2026-11-17', '08:05', '16:00', '7.9']);
  await g.appendRow('ShiftAssignments', ['i1', '972500000003', 'manual', 'assigned']);
  const rows = JSON.parse((await call(g, 'list_attendance', { from: '2026-11-17', to: '2026-11-17' })).result.content[0].text) as Record<string, string>[];
  const of = (n: string) => rows.find((r) => r.name === n)!;
  assert.equal(of('Анна').recorded, 'app');
  assert.equal(of('Анна').attendance_id, 'a1');
  assert.equal(of('Борис').recorded, 'manual');
  assert.equal(of('Борис').hours, '7.9');
  assert.equal(of('Вера').recorded, 'missing');
  assert.equal(of('Вера').status, 'no record');
  assert.equal(of('Вера').instance_id, 'i1');
});

test('fix_attendance: an unknown id (e.g. a shift id or "new") answers with how to create the record instead', async () => {
  const g = noShowGw();
  for (const id of ['i1', 'new']) {
    const r = await call(g, 'propose_action', { kind: 'fix_attendance', reason: 'x', attendance: { id, check_in: '2026-11-17 08:00', check_out: '2026-11-17 16:00' } });
    assert.ok(r.result.isError);
    assert.match(r.result.content[0].text, /phone, instance_id, check_in, check_out/);
  }
});

test('fix_attendance with id "" and phone/instance_id in targets: read as the new-record form', async () => {
  const g = noShowGw();
  const r = await call(g, 'propose_action', { kind: 'fix_attendance', reason: 'задним числом', targets: [{ phone: '972500000002', instance_id: 'i1' }], attendance: { id: '', check_in: '2026-11-17 08:00', check_out: '2026-11-17 16:00' } });
  assert.ok(!r.result.isError, r.result.content[0].text);
  const [row] = await pending(g);
  const res = await decideAction(g, row.id, true, 'Алекс', 'https://x');
  assert.match(res.cardNote, /Выполнено.*Борис/);
  const made = rowsToObjects(await g.readTab('Attendance')).find((a) => a.employee_phone === '972500000002')!;
  assert.equal(made.instance_id, 'i1');
  assert.equal(made.status, 'corrected');
});
