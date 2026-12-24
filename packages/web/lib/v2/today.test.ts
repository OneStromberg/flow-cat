import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Attendance, Call, CoverRequest, Leave, Place, ShiftAssignment, ShiftInstance, Worker } from '@scourage/worklog-core';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { buildToday, loadToday, type TodayInput } from './today';

const NOW = Date.parse('2026-12-22T08:12:00Z');
const inst = (id: string, start: string, end: string, over: Partial<ShiftInstance> = {}): ShiftInstance =>
  ({ id, templateId: 't', location: 'Mall', date: '2026-12-22', start, end, headcount: 1, status: 'scheduled', ...over });
const asg = (instanceId: string, employeePhone: string, confirmed: '' | 'yes' | 'no' = ''): ShiftAssignment =>
  ({ instanceId, employeePhone, source: 'manual', status: 'assigned', rate: '', confirmed });
const att = (instanceId: string, employeePhone: string, inAt: string, outAt = ''): Attendance =>
  ({ id: instanceId + employeePhone, instanceId, employeePhone, date: '2026-12-22', checkInAt: `2026-12-22T${inAt}:00Z`, checkOutAt: outAt && `2026-12-22T${outAt}:00Z`, status: outAt ? 'closed' : 'open', hours: '' }) as Attendance;
const worker = (phone: string, name: string): Worker => ({ phone, name, greeting: '', places: [], active: true, teudatZeut: '' });
const build = (o: Partial<TodayInput>, now = NOW) => buildToday({
  now, tz: 'UTC', instances: [], assignments: [], attendance: [], workers: [worker('1', 'Ann'), worker('2', 'Bob')],
  places: [], templates: [], leaves: [], calls: [], covers: [], ...o,
});

test('on time, late and later: counted, and only the late one needs a decision', () => {
  const d = build({
    instances: [inst('a', '07:00', '15:00'), inst('b', '08:00', '16:00'), inst('c', '15:00', '23:00')],
    assignments: [asg('a', '1'), asg('b', '2'), asg('c', '1')],
    attendance: [att('a', '1', '07:03')],
  });
  assert.deepEqual(d.counts, { on: 1, late: 1, open: 0, later: 1 });
  assert.equal(d.queue.length, 1);
  assert.equal(d.queue[0].kind, 'late');
  assert.equal(d.queue[0].kind === 'late' && d.queue[0].slot.mins, 12);
  assert.equal(d.queue[0].kind === 'late' && d.queue[0].slot.person?.name, 'Bob');
});

test('late starts after the grace period of the site', () => {
  const o = { instances: [inst('b', '08:00', '16:00')], assignments: [asg('b', '2')] };
  assert.equal(build(o, Date.parse('2026-12-22T08:09:00Z')).counts.late, 0);
  assert.equal(build({ ...o, places: [{ name: 'Mall', graceMins: '20' } as Place] }).counts.late, 0);
  assert.equal(build({ ...o, places: [{ name: 'Mall', graceMins: '5' } as Place] }).counts.late, 1);
});

test('what a late guard said on the phone today is shown with them', () => {
  const call = { workerPhone: '2', isSpam: false, createdAt: '2026-12-22T08:05:00Z', summary: 'Bus is stuck' } as Call;
  const old = { ...call, createdAt: '2026-12-21T08:05:00Z', summary: 'Yesterday' };
  const d = build({ instances: [inst('b', '08:00', '16:00')], assignments: [asg('b', '2')], calls: [old, call] });
  assert.deepEqual(d.queue[0].kind === 'late' && d.queue[0].said, { time: '08:05', text: 'Bus is stuck', call: true });
});

test('missing people: headcount not filled, today and tomorrow', () => {
  const d = build({
    instances: [inst('a', '20:00', '08:00', { headcount: 2 }), inst('b', '09:00', '17:00', { date: '2026-12-23' }), inst('x', '09:00', '17:00', { status: 'cancelled' })],
    assignments: [asg('a', '1')],
  });
  assert.equal(d.counts.open, 1); // tomorrow is in the queue but not in today's counts
  assert.equal(d.counts.later, 1);
  assert.deepEqual(d.queue.map((q) => q.kind === 'open' && [q.slot.instanceId, q.slot.date, q.urgent]), [['a', '2026-12-22', false], ['b', '2026-12-23', false]]);
});

test('someone who said they cannot come leaves an open place, with the reason', () => {
  const d = build({ instances: [inst('b', '09:00', '17:00', { date: '2026-12-23' })], assignments: [asg('b', '2', 'no')] });
  const q = d.queue[0];
  assert.ok(q.kind === 'open');
  assert.equal(q.because?.state, 'cant');
  assert.equal(q.because?.person?.name, 'Bob');
});

test('leaving early leaves the site without a guard until the end of the shift', () => {
  const o = { instances: [inst('b', '06:00', '16:00')], assignments: [asg('b', '2')], attendance: [att('b', '2', '06:00', '08:00')] };
  const d = build(o);
  assert.deepEqual(d.counts, { on: 0, late: 0, open: 1, later: 0 });
  assert.ok(d.queue[0].kind === 'open' && d.queue[0].urgent && d.queue[0].because?.state === 'left');
  assert.equal(build(o, Date.parse('2026-12-22T16:30:00Z')).queue.length, 0); // over: nothing to cover any more
  // A few minutes before the end is not "early".
  assert.equal(build({ ...o, instances: [inst('b', '06:00', '08:15')] }).queue.length, 0);
});

test('an extra guard already covers for the one who left', () => {
  const d = build({ instances: [inst('b', '06:00', '16:00')], assignments: [asg('b', '1'), asg('b', '2')], attendance: [att('b', '2', '06:00', '08:00'), att('b', '1', '08:05')] });
  assert.equal(d.counts.open, 0);
  assert.equal(d.counts.on, 1);
});

test('forgotten check-out is in the queue, a night shift from yesterday is still on', () => {
  const night = inst('n', '23:00', '09:00', { date: '2026-12-21' });
  const day = inst('d', '00:00', '07:00');
  const d = build({ instances: [night, day], assignments: [asg('n', '1'), asg('d', '2')], attendance: [att('n', '1', '00:00'), att('d', '2', '00:00')] });
  assert.equal(d.counts.on, 1);
  assert.deepEqual(d.queue.map((q) => q.kind), ['overdue']);
});

test('cover that said yes is on the way, not late; a request still open is marked', () => {
  const cover = (o: Partial<CoverRequest>): CoverRequest => ({ id: 'cv', instanceId: 'b', freedPhone: '2', source: 'v2', status: 'open', filledBy: '', filledAt: '', ...o });
  const o = { instances: [inst('b', '08:00', '16:00')] };
  const coming = build({ ...o, assignments: [asg('b', '1')], covers: [cover({ status: 'filled', filledBy: '1', filledAt: '2026-12-22T08:10:00Z' })] });
  assert.equal(coming.counts.later, 1);
  assert.equal(coming.queue.length, 0);
  assert.equal(coming.sites[0].slots[0].state, 'coming');
  const waiting = build({ ...o, assignments: [asg('b', '2')], covers: [cover({})] });
  assert.equal(waiting.queue[0].kind === 'late' && waiting.queue[0].asked, true);
});

test('leave requests come last, with the number of shifts on those days', () => {
  const leave = (o: Partial<Leave>): Leave => ({ id: 'l', employeePhone: '1', type: 'vacation', from: '2026-12-23', to: '2026-12-24', status: 'pending', reason: 'Family', ...o });
  const d = build({
    instances: [inst('b', '08:00', '16:00'), inst('c', '09:00', '17:00', { date: '2026-12-23' }), inst('e', '09:00', '17:00', { date: '2026-12-24' })],
    assignments: [asg('b', '2'), asg('c', '1'), asg('e', '1')],
    leaves: [leave({}), leave({ id: 'past', from: '2026-12-01', to: '2026-12-02' })],
  });
  assert.deepEqual(d.queue.map((q) => q.kind), ['late', 'leave']);
  assert.equal(d.queue[1].kind === 'leave' && d.queue[1].shifts, 2);
});

test('sites: finished shifts are left out, the same phone written differently still matches', () => {
  const d = build({
    instances: [inst('a', '05:00', '07:00'), inst('b', '07:00', '15:00', { location: 'Tower' })],
    assignments: [asg('a', '1'), asg('b', '972501234567')],
    attendance: [att('a', '1', '05:00', '07:00'), att('b', '0501234567', '07:00')],
    workers: [worker('972501234567', 'Cat')],
  });
  assert.deepEqual(d.sites.map((s) => [s.name, s.slots.map((x) => x.state)]), [['Tower', ['on']]]);
});

test('a leave that ends far ahead still counts the shifts it touches', async () => {
  const gw = createMemoryGateway({
    Workers: [['phone', 'name'], ['972500000001', 'Ann']], Places: [['place_name', 'active']], ShiftTemplates: [['id', 'location']],
    ShiftInstances: [['id', 'template_id', 'location', 'date', 'start', 'end', 'headcount', 'status'], ['i', 't', 'Mall', '2027-01-05', '08:00', '16:00', '1', 'scheduled']],
    ShiftAssignments: [['instance_id', 'employee_phone', 'status'], ['i', '972500000001', 'assigned']],
    Leave: [['id', 'employee_phone', 'type', 'from', 'to', 'status'], ['l', '972500000001', 'vacation', '2026-12-28', '2027-03-20', 'pending']],
    Attendance: [['id']],
  });
  const q = (await loadToday(gw, 'UTC', NOW)).queue.find((x) => x.kind === 'leave');
  assert.equal(q?.kind === 'leave' && q.shifts, 1);
});

test('a call for help from the app comes first and replaces the late card; checking in ends it', () => {
  const help = (o: object) => ({ id: 'h', instanceId: 'b', phone: '2', kind: 'zone', problem: '', meters: '240', at: '2026-12-22T08:10:00Z', ...o });
  const o = { instances: [inst('a', '08:00', '16:00'), inst('b', '08:00', '16:00')], assignments: [asg('a', '1'), asg('b', '2')] };
  const d = build({ ...o, helps: [help({})] });
  assert.deepEqual(d.queue.map((q) => q.kind), ['help', 'late']);
  assert.deepEqual(d.queue[0].kind === 'help' && [d.queue[0].person.name, d.queue[0].time, d.queue[0].meters], ['Bob', '08:10', '240']);
  assert.equal(d.counts.late, 2); // the counts still say how it is
  assert.deepEqual(build({ ...o, helps: [help({})], attendance: [att('b', '2', '08:11')] }).queue.map((q) => q.kind), ['late']);
  assert.deepEqual(build({ ...o, helps: [help({ at: '2026-12-22T05:00:00Z' })] }).queue.map((q) => q.kind), ['late', 'late']);
});

test('"I am late" from the app is shown on the late card, unless they called after it', () => {
  const o = { instances: [inst('b', '08:00', '16:00')], assignments: [asg('b', '2')], helps: [{ id: 'h', instanceId: 'b', phone: '2', kind: 'late', problem: '20', meters: '', at: '2026-12-22T08:06:00Z' }] };
  const said = (x: object) => { const q = build({ ...o, ...x }).queue[0]; return q.kind === 'late' && q.said; };
  assert.deepEqual(said({}), { time: '08:06', text: '20', call: false });
  assert.deepEqual(said({ calls: [{ workerPhone: '2', isSpam: false, createdAt: '2026-12-22T08:09:00Z', summary: 'Here soon' } as Call] }), { time: '08:09', text: 'Here soon', call: true });
});

test('someone at work without a shift is listed once', () => {
  const h = { instanceId: '', phone: '2', kind: 'noshift', problem: '', meters: '' };
  const d = build({ helps: [{ ...h, id: 'n', at: '2026-12-22T08:10:00Z' }, { ...h, id: 'o', at: '2026-12-22T07:50:00Z' }] });
  assert.deepEqual(d.queue.map((q) => q.kind === 'help' && [q.id, q.slot]), [['n', null]]);
});
