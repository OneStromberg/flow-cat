import type { SheetsGateway } from '@scourage/sheets-helper';
import {
  listWorkers, listInstances, listAssignments, listCalls, listPlaces, listAttendance, normalizePhone, shiftEndMs, todayISO,
  CALL_REASON_LABEL, type Worker, type ShiftInstance, type Call, type Place, type Attendance,
} from '@scourage/worklog-core';
import { formatHmInTz } from './format-time';
import { addDaysISO } from './data/worker-checkin';

/**
 * Vapi variableValues for Ester's prompt: the caller's shifts, places and recent calls.
 * Only work facts: caller ID can be spoofed, so no pay, rates, hours totals or ID numbers go in here.
 */
export interface CallerContext {
  caller_known: 'yes' | 'no';
  caller_name: string;
  current_shift: string;
  current_checkin: string; // '' without a current shift, else 'отметился в 08:02' / 'ушёл в 15:50' / 'не отметился'
  next_shift: string;
  future_shifts: string; // one per line, up to 10, next 30 days
  past_shifts: string; // one per line, newest first, up to 10, last 30 days
  places: string; // places of those shifts + the worker's usual places: name — address, site contact
  recent_calls: string;
}

const EMPTY: CallerContext = {
  caller_known: 'no', caller_name: '', current_shift: '', current_checkin: '', next_shift: '', future_shifts: '', past_shifts: '', places: '', recent_calls: '',
};

const WD = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
// "Пн 30.11.2026 23:00–06:00, Place": read by Ester and shown in the Telegram card.
const line = (i: ShiftInstance) =>
  `${WD[new Date(i.date + 'T12:00:00Z').getUTCDay()]} ${i.date.split('-').reverse().join('.')} ${i.start}–${i.end}, ${i.location}`;

export function buildCallerContext(input: {
  worker: Worker | undefined;
  shifts: ShiftInstance[]; // this worker's, not cancelled
  places: Place[];
  attendance: Attendance[]; // this worker's
  calls: Call[]; // this worker's, newest first
  now: Date;
  tz: string;
}): CallerContext {
  const { worker, now, tz } = input;
  if (!worker) return EMPTY;
  const t = now.getTime();
  // shiftEndMs with start '00:00' and end = shift start gives the shift's start instant.
  const startMs = (i: ShiftInstance) => shiftEndMs(i.date, '00:00', i.start, tz);
  const endMs = (i: ShiftInstance) => shiftEndMs(i.date, i.start, i.end, tz);
  const sorted = [...input.shifts].sort((a, b) => startMs(a) - startMs(b));
  const current = sorted.find((i) => startMs(i) <= t && t < endMs(i));
  const att = current && input.attendance.find((a) => a.instanceId === current.id);
  const checkin = !current ? ''
    : att?.checkOutAt ? `ушёл в ${formatHmInTz(att.checkOutAt, tz)}`
    : att?.checkInAt ? `отметился в ${formatHmInTz(att.checkInAt, tz)}`
    : 'не отметился';
  const future = sorted.filter((i) => startMs(i) > t).slice(0, 10);
  const past = sorted.filter((i) => endMs(i) <= t).reverse().slice(0, 10);

  const names = new Set([...(current ? [current] : []), ...future, ...past].map((i) => i.location).concat(worker.places));
  const places = input.places
    .filter((p) => names.has(p.name))
    .map((p) => [p.name, p.address && `адрес: ${p.address}`, p.contact && `контакт на объекте: ${p.contact}`].filter(Boolean).join(' — '));

  const recent = input.calls
    .filter((c) => !c.isSpam)
    .slice(0, 3)
    .map((c) => `${(c.startedAt || c.createdAt).slice(0, 10)} ${CALL_REASON_LABEL[c.reason]}: ${c.summary}`.slice(0, 200));

  return {
    caller_known: 'yes',
    caller_name: worker.name,
    current_shift: current ? line(current) : '',
    current_checkin: checkin,
    next_shift: future[0] ? line(future[0]) : '',
    future_shifts: future.map(line).join('\n'),
    past_shifts: past.map(line).join('\n'),
    places: places.join('\n'),
    recent_calls: recent.join('\n'),
  };
}

export async function loadCallerContext(gw: SheetsGateway, callerNumber: string, tz: string, now = new Date()): Promise<CallerContext> {
  const phone = normalizePhone(callerNumber);
  if (!phone) return EMPTY;
  const worker = (await listWorkers(gw)).find((w) => w.phone === phone);
  if (!worker) return EMPTY;
  const today = todayISO(tz, now);
  const [instances, assignments, places, calls, attendance] = await Promise.all([
    listInstances(gw, { from: addDaysISO(today, -30), to: addDaysISO(today, 30) }),
    listAssignments(gw, { employeePhone: phone }),
    listPlaces(gw),
    listCalls(gw),
    listAttendance(gw, { employeePhone: phone, from: addDaysISO(today, -1) }),
  ]);
  const mine = new Set(assignments.map((a) => a.instanceId));
  return buildCallerContext({
    worker,
    shifts: instances.filter((i) => mine.has(i.id) && i.status !== 'cancelled'),
    places,
    attendance,
    calls: calls.filter((c) => c.workerPhone === phone),
    now,
    tz,
  });
}
