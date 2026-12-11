import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGateway } from '@scourage/sheets-helper';
import { listTemplates, addTemplate, copyTemplate, deleteTemplate, formatTemplateOffer, parseTemplate, sortTemplatesForDisplay, parseTemplateSort } from './shift-templates.ts';
import { listRecurring, addRecurring } from './shift-assignments.ts';

const WEEKDAYS = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];

test('addTemplate validates and stores a template', async () => {
  const g = createMemoryGateway({ ShiftTemplates: [['id','location','label','days','start','end','headcount','valid_from','valid_to','active']] });
  const r = await addTemplate(g, { location: 'Site A', label: 'Night', days: ['Mon','Wed','Fri'], start: '22:00', end: '06:00', headcount: '2', validFrom: '2026-07-01', validTo: '', rate: '', instructions: '' });
  assert.equal(r.ok, true);
  const ts = await listTemplates(g);
  assert.equal(ts.length, 1);
  assert.deepEqual(ts[0].days, ['Mon','Wed','Fri']);
  assert.equal(ts[0].headcount, 2);
  assert.equal(ts[0].active, true);
  assert.equal(ts[0].end, '06:00');
});

test('addTemplate stores an optional rate', async () => {
  const g = createMemoryGateway({ ShiftTemplates: [['id','location','label','days','start','end','headcount','valid_from','valid_to','active','rate']] });
  const r = await addTemplate(g, { location:'A', label:'Night', days:['Mon'], start:'22:00', end:'06:00', headcount:'1', validFrom:'', validTo:'', rate:'55', instructions: '' });
  assert.equal(r.ok, true);
  const t = (await listTemplates(g))[0];
  assert.equal(t.rate, '55');
});

test('addTemplate rejects bad weekday, time, headcount, and identical start/end', async () => {
  const g = createMemoryGateway({ ShiftTemplates: [['id','location','label','days','start','end','headcount','valid_from','valid_to','active']] });
  const noDay = await addTemplate(g, { location:'A', label:'D', days:[], start:'08:00', end:'16:00', headcount:'1', validFrom:'', validTo:'', rate:'', instructions:'' });
  assert.equal(noDay.ok, false); if (!noDay.ok) assert.ok(noDay.errors.days);
  const badTime = await addTemplate(g, { location:'A', label:'D', days:['Mon'], start:'25:00', end:'16:00', headcount:'1', validFrom:'', validTo:'', rate:'', instructions:'' });
  assert.equal(badTime.ok, false); if (!badTime.ok) assert.ok(badTime.errors.start);
  const badHc = await addTemplate(g, { location:'A', label:'D', days:['Mon'], start:'08:00', end:'16:00', headcount:'0', validFrom:'', validTo:'', rate:'', instructions:'' });
  assert.equal(badHc.ok, false); if (!badHc.ok) assert.ok(badHc.errors.headcount);
  const same = await addTemplate(g, { location:'A', label:'D', days:['Mon'], start:'08:00', end:'08:00', headcount:'1', validFrom:'', validTo:'', rate:'', instructions:'' });
  assert.equal(same.ok, false); if (!same.ok) assert.ok(same.errors.end);
});

test('addTemplate stores instructions; round-trips', async () => {
  const g = createMemoryGateway({ ShiftTemplates: [['id','location','label','days','start','end','headcount','valid_from','valid_to','active','rate','instructions']] });
  const r = await addTemplate(g, { location:'Site A', label:'Guard 1', days:['Sun'], start:'09:00', end:'19:00', headcount:'1', validFrom:'', validTo:'', rate:'', instructions:'Patrol the perimeter hourly. Log entries.' });
  assert.equal(r.ok, true);
  const t = (await listTemplates(g))[0];
  assert.equal(t.instructions, 'Patrol the perimeter hourly. Log entries.');
});

test('copyTemplate to another location keeps schedule + instructions, new location', async () => {
  const g = createMemoryGateway({ ShiftTemplates: [['id','location','label','days','start','end','headcount','valid_from','valid_to','active','rate','instructions']], RecurringAssignments: [['template_id','employee_phone','active','created_at']] });
  const src = await addTemplate(g, { location:'Site A', label:'Guard 1', days:['Sun','Mon'], start:'09:00', end:'19:00', headcount:'1', validFrom:'2026-01-01', validTo:'2026-12-31', rate:'40', instructions:'patrol' });
  const cp = await copyTemplate(g, src.ok?src.id:'', { location:'Site B', carryAssignments:false });
  assert.equal(cp.ok, true);
  const t = (await listTemplates(g)).find((x)=>x.id===(cp.ok?cp.id:''))!;
  assert.equal(t.location, 'Site B'); assert.equal(t.instructions, 'patrol'); assert.equal(t.validFrom, '2026-01-01'); assert.deepEqual(t.days, ['Sun','Mon']);
});

test('parseTemplate derives dayTimes from legacy days+start+end', async () => {
  const g = createMemoryGateway({ ShiftTemplates: [
    ['id','location','label','days','start','end','headcount','valid_from','valid_to','active','rate','instructions'],
    ['t1','A','Day','Mon,Wed','08:00','16:00','1','','','yes','',''],
  ]});
  const t = (await listTemplates(g))[0];
  assert.deepEqual(t.dayTimes, [{day:'Mon',start:'08:00',end:'16:00'},{day:'Wed',start:'08:00',end:'16:00'}]);
});

test('addTemplate with per-day dayTimes serializes day_times and round-trips', async () => {
  const g = createMemoryGateway({ ShiftTemplates: [['id','location','label','days','start','end','headcount','valid_from','valid_to','active','rate','instructions','day_times']] });
  const r = await addTemplate(g, { location:'A', label:'Day', days:[], start:'', end:'', headcount:'1', validFrom:'', validTo:'', rate:'', instructions:'',
    dayTimes:[{day:'Sun',start:'09:00',end:'19:00'},{day:'Fri',start:'08:00',end:'15:00'}] });
  assert.equal(r.ok, true);
  const t = (await listTemplates(g))[0];
  assert.deepEqual(t.dayTimes, [{day:'Sun',start:'09:00',end:'19:00'},{day:'Fri',start:'08:00',end:'15:00'}]);
  assert.deepEqual(t.days, ['Sun','Fri']); // derived
});

test('addTemplate rejects an invalid per-day time', async () => {
  const g = createMemoryGateway({ ShiftTemplates: [['id','location','label','days','start','end','headcount','valid_from','valid_to','active','rate','instructions','day_times']] });
  const r = await addTemplate(g, { location:'A', label:'D', days:[], start:'', end:'', headcount:'1', validFrom:'', validTo:'', rate:'', instructions:'',
    dayTimes:[{day:'Sun',start:'25:00',end:'19:00'}] });
  assert.equal(r.ok, false);
});

test('addTemplate rejects dayTimes where any one entry is invalid even if others are valid', async () => {
  const g = createMemoryGateway({ ShiftTemplates: [['id','location','label','days','start','end','headcount','valid_from','valid_to','active','rate','instructions','day_times']] });
  // Sun entry is valid; Mon entry has invalid start — whole input must be rejected
  const r = await addTemplate(g, { location:'A', label:'D', days:[], start:'', end:'', headcount:'1', validFrom:'', validTo:'', rate:'', instructions:'',
    dayTimes:[{day:'Sun',start:'09:00',end:'19:00'},{day:'Mon',start:'25:00',end:'19:00'}] });
  assert.equal(r.ok, false);
  if (!r.ok) assert.ok(r.errors.dayTimes);
});

test('parseTemplate sets start/end from dayTimes[0] for new-format templates', async () => {
  const g = createMemoryGateway({ ShiftTemplates: [
    ['id','location','label','days','start','end','headcount','valid_from','valid_to','active','rate','instructions','day_times'],
    ['t1','A','Day','Wed,Fri','','','1','','','yes','','','Wed=09:00-19:00;Fri=08:00-15:00'],
  ]});
  const t = (await listTemplates(g))[0];
  assert.equal(t.start, '09:00'); // derived from first dayTime entry
  assert.equal(t.end, '19:00');
});

test('copyTemplate duplicates fields with new validity and carries assignments', async () => {
  const g = createMemoryGateway({
    ShiftTemplates: [['id','location','label','days','start','end','headcount','valid_from','valid_to','active','rate']],
    RecurringAssignments: [['template_id','employee_phone','active','created_at']],
  });
  const src = await addTemplate(g, { location:'Site A', label:'Day', days:['Mon','Wed'], start:'08:00', end:'16:00', headcount:'2', validFrom:'2026-01-01', validTo:'2026-06-30', rate:'40', instructions:'' });
  const srcId = src.ok ? src.id : '';
  await addRecurring(g, srcId, '15551230000');
  const cp = await copyTemplate(g, srcId, { validFrom:'2026-07-01', validTo:'2026-12-31', carryAssignments:true });
  assert.equal(cp.ok, true);
  const newId = cp.ok ? cp.id : '';
  const t = (await listTemplates(g)).find((x)=>x.id===newId)!;
  assert.deepEqual(t.days, ['Mon','Wed']); assert.equal(t.start,'08:00'); assert.equal(t.validFrom,'2026-07-01'); assert.equal(t.rate,'40');
  const rec = (await listRecurring(g, newId)).filter((r)=>r.active);
  assert.equal(rec.length, 1); assert.equal(rec[0].employeePhone, '15551230000');
});

// ── FIX 3 regression: duplicate (day, start) in dayTimes must be rejected ─
test('validate rejects dayTimes with duplicate (day, start) pairs', async () => {
  const g = createMemoryGateway({ ShiftTemplates: [['id', 'location', 'label', 'days', 'start', 'end', 'headcount', 'valid_from', 'valid_to', 'active', 'rate', 'instructions', 'day_times']] });
  const r = await addTemplate(g, {
    location: 'A', label: 'D', days: [], start: '', end: '', headcount: '1',
    validFrom: '', validTo: '', rate: '', instructions: '',
    dayTimes: [
      { day: 'Mon', start: '08:00', end: '16:00' },
      { day: 'Mon', start: '08:00', end: '20:00' }, // duplicate (Mon, 08:00)
    ],
  });
  assert.equal(r.ok, false);
  if (!r.ok) assert.ok(r.errors.dayTimes, 'should have a dayTimes validation error for duplicate (day, start)');
});

test('formatTemplateOffer lists the full weekly schedule incl. multi-slot days', () => {
  const t = { id:'t1', location:'Big Gedera', label:'Guard', validFrom:'2026-07-10', validTo:'', headcount:1,
    dayTimes:[{day:'mon',start:'06:00',end:'14:00'},{day:'mon',start:'14:00',end:'22:00'},{day:'tue',start:'08:00',end:'16:00'}] } as any;
  const s = formatTemplateOffer(t, { contact:'972500000000' });
  assert.ok(s.includes('Big Gedera') && s.includes('Guard'));
  assert.ok(s.includes('06:00') && s.includes('14:00') && s.includes('22:00') && s.includes('08:00'));
  assert.ok(s.includes('972500000000'));
});

test('formatTemplateOffer reads as a recurring weekly shift with validity window', () => {
  const t = { location:'Big Gedera', label:'Guard', validFrom:'2026-07-10', validTo:'',
    dayTimes:[{day:'mon',start:'06:00',end:'14:00'},{day:'mon',start:'14:00',end:'22:00'},{day:'tue',start:'08:00',end:'16:00'}] } as any;
  const s = formatTemplateOffer(t, { contact:'972500000000' });
  assert.ok(s.includes('еженедельно'));           // recurring/weekly signal
  assert.ok(s.includes('Big Gedera') && s.includes('Guard'));
  assert.ok(s.includes('06:00') && s.includes('22:00') && s.includes('08:00'));
  assert.ok(s.includes('2026-07-10'));
  assert.ok(s.includes('постоянно'));              // open-ended validTo
});

test('deleteTemplate soft-deletes (active=no) so listTemplates marks it inactive', async () => {
  const g = createMemoryGateway({ ShiftTemplates: [
    ['id','location','label','days','start','end','headcount','valid_from','valid_to','active','rate','instructions','day_times'],
    ['t1','Site A','Day','mon','08:00','16:00','1','','','yes','','',''],
  ]});
  const r = await deleteTemplate(g, 't1');
  assert.equal(r.ok, true);
  const t = (await listTemplates(g)).find((x) => x.id === 't1');
  assert.equal(t?.active, false);
  assert.equal((await deleteTemplate(g, 'nope')).ok, false);
});

test('template round-trips selfieStart/selfieEnd flags', async () => {
  const g = createMemoryGateway({ ShiftTemplates: [] });
  const r = await addTemplate(g, {
    location:'Site A', label:'Guard', days:['Mon'], start:'08:00', end:'16:00',
    headcount:'1', validFrom:'', validTo:'', rate:'', instructions:'',
    selfieStart:true, selfieEnd:false,
  } as any);
  assert.equal(r.ok, true);
  const t = (await listTemplates(g)).find((x) => x.location === 'Site A')!;
  assert.equal(t.selfieStart, true);
  assert.equal(t.selfieEnd, false);
});

// ── S3: boundary + error-path cases ───────────────────────────────────────
test('template round-trips both selfie flags false', async () => {
  const g = createMemoryGateway({ ShiftTemplates: [] });
  const r = await addTemplate(g, {
    location:'Site B', label:'Guard', days:['Mon'], start:'08:00', end:'16:00',
    headcount:'1', validFrom:'', validTo:'', rate:'', instructions:'',
    selfieStart:false, selfieEnd:false,
  } as any);
  assert.equal(r.ok, true);
  const t = (await listTemplates(g)).find((x) => x.location === 'Site B')!;
  assert.equal(t.selfieStart, false);
  assert.equal(t.selfieEnd, false);
});

test('copyTemplate carries the selfieStart/selfieEnd flags to the new template', async () => {
  const g = createMemoryGateway({ ShiftTemplates: [] });
  const src = await addTemplate(g, {
    location:'Site A', label:'Guard', days:['Mon'], start:'08:00', end:'16:00',
    headcount:'1', validFrom:'', validTo:'', rate:'', instructions:'',
    selfieStart:true, selfieEnd:true,
  } as any);
  assert.equal(src.ok, true);
  const cp = await copyTemplate(g, src.ok ? src.id : '', { location:'Site B', carryAssignments:false });
  assert.equal(cp.ok, true);
  const t = (await listTemplates(g)).find((x) => x.id === (cp.ok ? cp.id : ''))!;
  assert.equal(t.selfieStart, true);
  assert.equal(t.selfieEnd, true);
});

test('parseTemplate reads a legacy row without selfie_start/selfie_end columns as false', async () => {
  const g = createMemoryGateway({ ShiftTemplates: [
    ['id','location','label','days','start','end','headcount','valid_from','valid_to','active','rate','instructions'], // no selfie columns
    ['t1','Legacy Site','Day','Mon','08:00','16:00','1','','','yes','',''],
  ]});
  const t = (await listTemplates(g))[0];
  assert.equal(t.selfieStart, false);
  assert.equal(t.selfieEnd, false);
});

const tpl = (id: string, location: string, label: string, start = '08:00', headcount = '1') =>
  parseTemplate({ id, location, label, days: 'Mon', start, end: '16:00', headcount });
const order = (ts: { id: string }[]) => ts.map((t) => t.id);

test('sortTemplatesForDisplay sorts by site, then by name', () => {
  const ts = [tpl('1', 'Site B', 'Night'), tpl('2', 'Site A', 'Morning'), tpl('3', 'Site B', 'Day'), tpl('4', 'Site A', 'Evening')];
  assert.deepEqual(order(sortTemplatesForDisplay(ts)), ['4', '2', '3', '1']);
});

test('sortTemplatesForDisplay orders scripts Hebrew, then Russian, then English, ignoring case', () => {
  assert.deepEqual(Intl.Collator.supportedLocalesOf('he'), ['he'], 'Node needs full ICU for Hebrew collation');
  const ts = [tpl('ru2', 'Склад', 'x'), tpl('en', 'Demo Site', 'Morning'), tpl('he2', 'קניון עזריאלי', 'x'), tpl('ru1', 'Аптека', 'x'), tpl('he1', 'בית חולים', 'x'), tpl('en-lc', 'Demo Site', 'evening')];
  assert.deepEqual(order(sortTemplatesForDisplay(ts)), ['he1', 'he2', 'ru1', 'ru2', 'en-lc', 'en']);
});

test('sortTemplatesForDisplay script order also applies to names inside a site', () => {
  const ts = [tpl('en', 'Site A', 'Gate'), tpl('ru', 'Site A', 'Обход'), tpl('he', 'Site A', 'שומר')];
  assert.deepEqual(order(sortTemplatesForDisplay(ts)), ['he', 'ru', 'en']);
});

test('sortTemplatesForDisplay puts names with no letters after English', () => {
  const ts = [tpl('num', '24/7', 'x'), tpl('en', 'Zulu Park', 'x'), tpl('he', 'אלון', 'x')];
  assert.deepEqual(order(sortTemplatesForDisplay(ts)), ['he', 'en', 'num']);
});

test('sortTemplatesForDisplay orders numbers by value', () => {
  const ts = [tpl('10', 'Site 10', 'Post 10'), tpl('2', 'Site 2', 'Post 2'), tpl('2b', 'Site 2', 'Post 10')];
  assert.deepEqual(order(sortTemplatesForDisplay(ts)), ['2', '2b', '10']);
});

test('sortTemplatesForDisplay ignores start time and keeps stored order for equal site and name', () => {
  const ts = [tpl('late', 'Site A', 'Guard', '20:00'), tpl('early', 'Site A', 'Guard', '06:00')];
  assert.deepEqual(order(sortTemplatesForDisplay(ts)), ['late', 'early']);
});

test('sortTemplatesForDisplay returns a new array and handles empty input', () => {
  const ts = [tpl('b', 'B', ''), tpl('a', 'A', '')];
  const sorted = sortTemplatesForDisplay(ts);
  assert.deepEqual(order(ts), ['b', 'a']);
  assert.deepEqual(order(sorted), ['a', 'b']);
  assert.deepEqual(sortTemplatesForDisplay([]), []);
});

test('sortTemplatesForDisplay puts a template with no name first within its site', () => {
  const ts = [tpl('named', 'Site A', 'Guard'), tpl('blank', 'Site A', '')];
  assert.deepEqual(order(sortTemplatesForDisplay(ts)), ['blank', 'named']);
});

test('sortTemplatesForDisplay sorts by site descending: groups reversed, names still ascending', () => {
  const ts = [tpl('en-b', 'Demo', 'B'), tpl('he', 'אלון', 'x'), tpl('en-a', 'Demo', 'A'), tpl('ru', 'Склад', 'x')];
  assert.deepEqual(order(sortTemplatesForDisplay(ts, { key: 'site', dir: 'desc' })), ['en-a', 'en-b', 'ru', 'he']);
});

test('sortTemplatesForDisplay sorts by shift name both ways, ties broken by site', () => {
  const ts = [tpl('b-night', 'B', 'Night'), tpl('a-day', 'A', 'Day'), tpl('b-day', 'B', 'Day'), tpl('a-night', 'A', 'Night')];
  assert.deepEqual(order(sortTemplatesForDisplay(ts, { key: 'shift', dir: 'asc' })), ['a-day', 'b-day', 'a-night', 'b-night']);
  assert.deepEqual(order(sortTemplatesForDisplay(ts, { key: 'shift', dir: 'desc' })), ['a-night', 'b-night', 'a-day', 'b-day']);
});

test('sortTemplatesForDisplay sorts by start time both ways, ties broken by site then name', () => {
  const ts = [tpl('b-6', 'B', 'x', '06:00'), tpl('a-23', 'A', 'x', '23:00'), tpl('a-6', 'A', 'y', '06:00'), tpl('a-6x', 'A', 'x', '06:00')];
  assert.deepEqual(order(sortTemplatesForDisplay(ts, { key: 'time', dir: 'asc' })), ['a-6x', 'a-6', 'b-6', 'a-23']);
  assert.deepEqual(order(sortTemplatesForDisplay(ts, { key: 'time', dir: 'desc' })), ['a-23', 'a-6x', 'a-6', 'b-6']);
});

test('sortTemplatesForDisplay sorts unpadded legacy start times by value', () => {
  const ts = [tpl('16', 'A', 'x', '16:00'), tpl('8', 'A', 'y', '8:00')];
  assert.deepEqual(order(sortTemplatesForDisplay(ts, { key: 'time', dir: 'asc' })), ['8', '16']);
});

test('sortTemplatesForDisplay sorts by staff (headcount) as numbers', () => {
  const ts = [tpl('ten', 'A', 'x', '08:00', '10'), tpl('two', 'A', 'y', '08:00', '2'), tpl('one', 'B', 'x', '08:00', '1')];
  assert.deepEqual(order(sortTemplatesForDisplay(ts, { key: 'staff', dir: 'asc' })), ['one', 'two', 'ten']);
  assert.deepEqual(order(sortTemplatesForDisplay(ts, { key: 'staff', dir: 'desc' })), ['ten', 'two', 'one']);
});

test('parseTemplateSort reads the URL values and falls back to the default', () => {
  assert.deepEqual(parseTemplateSort('time', 'desc', 'site'), { key: 'time', dir: 'desc' });
  assert.deepEqual(parseTemplateSort('staff', undefined, 'site'), { key: 'staff', dir: 'asc' });
  assert.deepEqual(parseTemplateSort(undefined, undefined, 'shift'), { key: 'shift', dir: 'asc' });
  assert.deepEqual(parseTemplateSort('days', 'desc', 'site'), { key: 'site', dir: 'asc' });
  assert.deepEqual(parseTemplateSort('site', 'sideways', 'site'), { key: 'site', dir: 'asc' });
  assert.deepEqual(parseTemplateSort(['time', 'site'], ['desc'], 'site'), { key: 'site', dir: 'asc' });
});
