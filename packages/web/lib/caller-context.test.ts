import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCallerContext } from './caller-context';

const tz = 'Asia/Jerusalem';
const shift = (id: string, date: string, start: string, end: string, location = 'Azrieli') =>
  ({ id, templateId: '', location, date, start, end, headcount: 1, status: 'scheduled' });
const place = (name: string, address: string, contact = '') =>
  ({ name, address, contact, contactName: '', contactPhone: '', arriveEarlyMins: '', roundShiftTimes: false, roundMaxMins: '', rest: { shabbat: false, holidays: false, weeklyStart: 'Fri 16:00', weeklyEnd: 'Sun 04:00', multiplier: 1.5, billingMultiplier: 1, days: [] }, briefing: { howToGetIn: '', qrPoints: '', patrol: '', other: '', videoUrl: '', photos: [] }, active: true, lat: '', lng: '', placeId: '', client: '', geofenceRadiusM: '', baseRate: '99', requiredAttributes: [], notes: 'internal', graceMins: '' });
const worker = { name: 'Моше', phone: '972501234567', places: ['Ayalon'] } as any;

test('unknown caller gets empty context', () => {
  const c = buildCallerContext({ worker: undefined, shifts: [], places: [], attendance: [], calls: [], now: new Date(), tz });
  assert.equal(c.caller_known, 'no');
  assert.equal(c.next_shift, '');
});

test('splits current / future / past shifts and lists their places without rates or notes', () => {
  const now = new Date('2026-11-30T10:00:00+02:00');
  const c = buildCallerContext({
    worker,
    shifts: [
      shift('past', '2026-11-29', '20:00', '06:00'), // overnight, ended this morning
      shift('now', '2026-11-30', '08:00', '16:00', 'Ayalon'),
      shift('later', '2026-12-02', '07:00', '15:00'),
      shift('soon', '2026-12-01', '07:00', '15:00'),
    ],
    places: [place('Azrieli', 'Derech Menachem Begin 132', '03-1234567'), place('Ayalon', 'Ramat Gan'), place('Other', 'x')],
    attendance: [{ instanceId: 'now', checkInAt: '2026-11-30T06:02:00Z', checkOutAt: '' } as any],
    calls: [{ isSpam: false, startedAt: '2026-11-28T09:00:00Z', createdAt: '', reason: 'running_late', summary: 'Опоздает на 20 минут' } as any],
    now,
    tz,
  });
  assert.equal(c.caller_known, 'yes');
  assert.match(c.current_shift, /30.11.2026 08:00–16:00, Ayalon/);
  assert.equal(c.current_checkin, 'отметился в 08:02');
  assert.match(c.next_shift, /^Вт 01.12.2026 07:00/);
  assert.deepEqual(c.future_shifts.split('\n').map((l) => l.split(' ')[1]), ['01.12.2026', '02.12.2026']);
  assert.match(c.past_shifts, /29.11.2026 20:00–06:00/);
  assert.match(c.places, /Azrieli — адрес: Derech Menachem Begin 132 — контакт на объекте: 03-1234567/);
  assert.match(c.places, /Ayalon/);
  assert.doesNotMatch(c.places, /Other|99|internal/);
  assert.match(c.recent_calls, /2026-11-28 Опаздывает: Опоздает на 20 минут/);
});

test('current shift without attendance says not checked in', () => {
  const c = buildCallerContext({ worker, shifts: [shift('now', '2026-11-30', '08:00', '16:00')], places: [], attendance: [], calls: [], now: new Date('2026-11-30T10:00:00+02:00'), tz });
  assert.equal(c.current_checkin, 'не отметился');
});
