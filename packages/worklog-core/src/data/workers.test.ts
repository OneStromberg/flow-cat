import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { findWorker, findWorkerByToken, authenticateWorker, listWorkers, listBrokenWorkers, parseWorker, linkTelegramChat, findWorkerByChatId } from './workers.ts';

const gw = () =>
  createMemoryGateway({
    Workers: [
      ['phone', 'name', 'greeting', 'places', 'active'],
      ['+1 555-123-0000', 'John', '', 'Warehouse, Office HQ', 'yes'],
      ['15559999999', 'Ghost', '', 'Site', 'no'],
    ],
  });

test('finds worker by normalized phone and parses places', async () => {
  const w = await findWorker(gw(), '15551230000');
  assert.equal(w?.name, 'John');
  assert.deepEqual(w?.places, ['Warehouse', 'Office HQ']);
  assert.equal(w?.active, true);
});

test('inactive worker marked active=false; unknown phone null', async () => {
  assert.equal((await findWorker(gw(), '15559999999'))?.active, false);
  assert.equal(await findWorker(gw(), '10000000000'), null);
});

test('validates worker places against master Places tab; drops typos', async () => {
  const g = createMemoryGateway({
    Workers: [
      ['phone', 'name', 'greeting', 'places', 'active'],
      ['+1 555-123-0001', 'Alice', '', 'Warehouse, Offce HQ', 'yes'],
    ],
    Places: [
      ['place_name', 'active'],
      ['Warehouse', 'yes'],
      ['Office HQ', 'yes'],
    ],
  });
  const w = await findWorker(g, '15551230001');
  assert.deepEqual(w?.places, ['Warehouse']);
});

test('finds worker by token', async () => {
  const g = createMemoryGateway({
    Workers: [
      ['phone', 'name', 'greeting', 'places', 'active', 'token'],
      ['15551230000', 'John', '', 'Warehouse', 'yes', 'abc123'],
    ],
  });
  const w = await findWorkerByToken(g, 'abc123');
  assert.equal(w?.name, 'John');
  assert.equal(w?.token, 'abc123');
  assert.equal(await findWorkerByToken(g, 'nope'), null);
  assert.equal(await findWorkerByToken(g, ''), null);
});

test('parses teudat_zeut and authenticates by phone + teudat', async () => {
  const g = createMemoryGateway({
    Workers: [
      ['phone', 'name', 'greeting', 'places', 'active', 'teudat_zeut'],
      ['15551230000', 'John', '', 'Warehouse', 'yes', '123456782'],
    ],
  });
  const ok = await authenticateWorker(g, '+1 555-123-0000', '123456782');
  assert.equal(ok?.name, 'John');
  assert.equal(ok?.teudatZeut, '123456782');
  assert.equal(await authenticateWorker(g, '15551230000', '999999999'), null); // wrong teudat
  assert.equal(await authenticateWorker(g, '10000000000', '123456782'), null); // wrong phone
});

test('never authenticates a worker whose stored teudat_zeut is empty', async () => {
  const g = createMemoryGateway({
    Workers: [
      ['phone', 'name', 'greeting', 'places', 'active', 'teudat_zeut'],
      ['15551230000', 'NoTeudat', '', 'Warehouse', 'yes', ''],
    ],
  });
  assert.equal(await authenticateWorker(g, '15551230000', ''), null);
  assert.equal(await authenticateWorker(g, '15551230000', '123456782'), null);
});

test('parses admin + profile fields and lists all workers', async () => {
  const g = createMemoryGateway({
    Places: [['place_name', 'active'], ['Warehouse', 'yes']],
    Workers: [
      ['phone', 'name', 'greeting', 'places', 'active', 'teudat_zeut', 'admin', 'city', 'age', 'transportation', 'hebrew_level', 'pay_type', 'pay_amount', 'schedule'],
      ['15551230000', 'Boss', '', 'Warehouse', 'yes', '111', 'yes', 'Tel Aviv', '40', 'car', 'read_write', 'full', '', 'all'],
      ['15559990000', 'Dan', '', 'Warehouse', 'yes', '222', '', 'Haifa', '25', 'electric_bicycle', 'mid', 'amount', '4500', 'nights'],
    ],
  });
  const all = await listWorkers(g);
  assert.equal(all.length, 2);
  const boss = all.find((w) => w.name === 'Boss')!;
  assert.equal(boss.admin, true);
  assert.equal(boss.city, 'Tel Aviv');
  assert.equal(boss.transportation, 'car');
  assert.equal(boss.schedule, 'all');
  const dan = all.find((w) => w.name === 'Dan')!;
  assert.equal(dan.admin, false);
  assert.equal(dan.payType, 'amount');
  assert.equal(dan.payAmount, '4500');
});

test('listWorkers returns RAW worker places (no master filtering) for admin views', async () => {
  const g = createMemoryGateway({
    Places: [['place_name', 'active'], ['Warehouse', 'yes']], // master has only Warehouse
    Workers: [
      ['phone', 'name', 'places', 'active'],
      ['15551230000', 'A', 'Warehouse, New Site', 'yes'],
    ],
  });
  const all = await listWorkers(g);
  // 'New Site' is NOT in the master Places tab, but the admin view must still show it
  assert.deepEqual(all[0].places, ['Warehouse', 'New Site']);
});

test('parseWorker reads gender', () => {
  const w = parseWorker({ phone: '15551230000', name: 'A', places: '', active: 'yes', gender: 'female' }, []);
  assert.equal(w.gender, 'female');
});

test('parseWorker reads pay_structure and pay_rate', () => {
  const w = parseWorker({ phone:'15551230000', name:'A', places:'', active:'yes', pay_structure:'monthly', pay_rate:'8000' }, []);
  assert.equal(w.payStructure, 'monthly'); assert.equal(w.payRate, '8000');
});

test('listBrokenWorkers flags blank and duplicate phones', async () => {
  const g = createMemoryGateway({
    Workers: [
      ['phone', 'name', 'token'],
      ['', 'Roma', 'tk1'],
      ['972500000001', 'A', 'tkA'],
      ['972500000001', 'B', 'tkB'],
      ['972500000009', 'OK', 'tkOK'],
    ],
  });
  const broken = await listBrokenWorkers(g);
  const byToken = Object.fromEntries(broken.map((b) => [b.token, b.reason]));
  assert.equal(byToken['tk1'], 'blank');
  assert.equal(byToken['tkA'], 'duplicate');
  assert.equal(byToken['tkB'], 'duplicate');
  assert.equal(byToken['tkOK'], undefined); // not broken
});

test('findWorkerByChatId matches by telegram_chat_id', async () => {
  const g = createMemoryGateway({ Workers: [
    ['phone','name','greeting','places','active','token','teudat_zeut','admin','city','age','transportation','hebrew_level','pay_type','pay_amount','schedule','gender','pay_structure','pay_rate','telegram_chat_id'],
    ['972501112222','Dana','','','yes','tk','','','','','','','','','','','','','55501'],
  ]});
  assert.equal((await findWorkerByChatId(g,'55501'))?.name, 'Dana');
  assert.equal(await findWorkerByChatId(g,'nope'), null);
});

test('linkTelegramChat writes telegram_chat_id onto the matching worker row', async () => {
  const g = createMemoryGateway({ Workers: [['phone','name','places','active'], ['15551230000','A','','yes']] });
  const ok = await linkTelegramChat(g, '+1 555 123 0000', '987654321');
  assert.equal(ok, true);
  const w = await findWorker(g, '15551230000');
  assert.equal(w?.telegramChatId, '987654321');
  assert.equal(await linkTelegramChat(g, '10000000000', '111'), false); // unknown phone
});

test('parseWorker reads role, falling back from legacy admin flag', () => {
  assert.equal(parseWorker({ phone:'972500000001', admin:'yes' } as any, []).role, 'admin');
  assert.equal(parseWorker({ phone:'972500000001', admin:'yes' } as any, []).admin, true);
  const manager = parseWorker({ phone:'972500000002', role:'manager' } as any, []);
  assert.equal(manager.role, 'manager');
  assert.equal(manager.admin, false);              // manager is NOT admin
  assert.equal(parseWorker({ phone:'972500000003', role:'admin' } as any, []).admin, true); // role=admin ⇒ admin
  const plain = parseWorker({ phone:'972500000004' } as any, []);
  assert.equal(plain.role, 'worker');
  assert.equal(plain.admin, false);
});

// ── MR1: boundary + error-path cases ──────────────────────────────────────
test('parseWorker resolves an uppercase role="ADMIN" to admin (case-insensitive)', () => {
  const w = parseWorker({ phone:'972500000005', role:'ADMIN' } as any, []);
  assert.equal(w.role, 'admin');
  assert.equal(w.admin, true);
});

test('parseWorker falls back to the legacy admin flag for an unrecognized role value', () => {
  // role="supervisor" is not one of worker/manager/admin → falls back to the legacy admin flag
  const withAdminFlag = parseWorker({ phone:'972500000006', role:'supervisor', admin:'yes' } as any, []);
  assert.equal(withAdminFlag.role, 'admin');
  assert.equal(withAdminFlag.admin, true);
  const withoutAdminFlag = parseWorker({ phone:'972500000007', role:'supervisor' } as any, []);
  assert.equal(withoutAdminFlag.role, 'worker');
  assert.equal(withoutAdminFlag.admin, false);
});

test('requireManagerOrAdmin proxy: an inactive worker never resolves as manager/admin-eligible', () => {
  // requireManagerOrAdmin (packages/web/lib/session.ts) is `if (!worker || !worker.active) return null;`
  // — proxied here via parseWorker since the session helper needs cookies()/a live gateway.
  const w = parseWorker({ phone:'972500000008', active:'no', role:'manager' } as any, []);
  assert.equal(w.active, false);
  assert.equal(w.role, 'manager'); // role itself still parses correctly...
  // ...but requireManagerOrAdmin's `!worker.active` guard would reject this worker regardless of role.
});

test('listBrokenWorkers ignores fully blanked (removed) rows but still flags a real person without a phone', async () => {
  const { createMemoryGateway } = await import('@scourage/sheets-helper');
  const g = createMemoryGateway({
    Workers: [
      ['phone', 'name', 'token', 'active'],
      ['', '', '', ''],
      ['', 'Без телефона', 'tok1', 'yes'],
      ['972500000001', 'Анна', 'tok2', 'yes'],
    ],
  });
  const broken = await listBrokenWorkers(g);
  assert.deepEqual(broken.map((b) => b.name), ['Без телефона']);
});
