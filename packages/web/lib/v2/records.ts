import type { SheetsGateway } from '@scourage/sheets-helper';
import {
  addOneOffShift, assignManual, cancelInstance, createCorrected, createShiftCalculator, hoursApproved, instancesOverlap, listAssignments, listAttendance, listHolidays,
  listInstances, listManualEntries, listPlaces, listWorkers, localWallClockToUTC, normalizePhone, shiftAttendance, shiftEndMs, todayISO,
  type Attendance, type ShiftInstance,
} from '@scourage/worklog-core';
import { formatHmInTz } from '../format-time';
import { addDays } from './schedule';
import { isTime } from './time';

/** ok: both times. open: on site now. noOut: over, never checked out. missing: over, nothing recorded. absent: marked as not worked. typed: hours a guard typed in, not a check-in. */
export type RecordState = 'ok' | 'open' | 'noOut' | 'missing' | 'absent' | 'typed';
export interface RecordRow {
  key: string; id: string; instanceId: string; date: string; phone: string; name: string; location: string;
  start: string; end: string; in: string; out: string; hours: number; state: RecordState;
  /** Manager who entered or corrected it. */
  by: string;
  approved: boolean;
}
export interface RecordsData { from: string; to: string; today: string; rows: RecordRow[]; holidays: Record<string, string>; shortened: boolean }

export const MAX_DAYS = 400;
const HOUR = 3_600_000;
/** Longer than this is a typing mistake, not a shift. */
const MAX_HOURS = 16;

export async function loadRecords(gw: SheetsGateway, range: { from: string; to: string }, tz: string, now = Date.now()): Promise<RecordsData> {
  const today = todayISO(tz, new Date(now));
  const to = range.to > today ? today : range.to;
  const earliest = addDays(to, -(MAX_DAYS - 1));
  const from = range.from < earliest ? earliest : range.from;
  const [attendance, workers, instances, assignments, manual, places, holidays] = await Promise.all([
    listAttendance(gw, { from, to }), listWorkers(gw), listInstances(gw, { from, to }), listAssignments(gw), listManualEntries(gw, { from, to }), listPlaces(gw), listHolidays(gw),
  ]);
  const byPhone = new Map(workers.map((w) => [normalizePhone(w.phone), w]));
  const nameOf = (phone: string) => byPhone.get(normalizePhone(phone))?.name || phone;
  const ids = new Set(instances.map((i) => i.id));
  const mine = assignments.filter((a) => ids.has(a.instanceId));
  const absent = new Set(mine.filter((a) => a.confirmed === 'no').map((a) => `${a.instanceId}|${normalizePhone(a.employeePhone)}`));
  const count = createShiftCalculator({ instancesById: new Map(instances.map((i) => [i.id, i])), places, workers, range: { from, to }, tz });

  const rows: RecordRow[] = [];
  for (const r of shiftAttendance({ instances, assignments: mine, attendance, manual, now, tz })) {
    const a = r.attendance, typed = r.source === 'manual' || r.source === 'extra';
    const worker = byPhone.get(normalizePhone(r.phone));
    const isAbsent = absent.has(`${r.instanceId}|${normalizePhone(r.phone)}`);
    if (r.source === 'missing' && !r.ended) continue; // still time to check in: that is Today's business
    const state: RecordState = typed ? 'typed' : r.source === 'missing' ? (isAbsent ? 'absent' : 'missing') : a!.checkOutAt ? 'ok' : r.ended ? 'noOut' : 'open';
    rows.push({
      key: r.key, id: a?.id ?? '', instanceId: r.instanceId, date: r.date, phone: r.phone, name: nameOf(r.phone), location: r.location,
      start: r.start, end: r.end,
      in: typed ? r.manual!.start : a?.checkInAt ? formatHmInTz(a.checkInAt, tz) : '', out: typed ? r.manual!.end : a?.checkOutAt ? formatHmInTz(a.checkOutAt, tz) : '',
      hours: typed ? Number(r.manual!.hours) || 0 : a ? count(a)?.hours ?? 0 : 0, state,
      by: a?.editedBy ? nameOf(a.editedBy) : a?.status === 'corrected' ? 'Manager' : '',
      approved: !!worker && hoursApproved(r.date, worker),
    });
  }
  return { from, to, today, rows, holidays: Object.fromEntries(holidays.filter((h) => h.date >= from && h.date <= to).map((h) => [h.date, h.name])), shortened: from !== range.from };
}

type Times = { ok: true; checkInAt: string; checkOutAt: string } | { ok: false; error: string };
/**
 * Two typed times of a day → exact moments. An end before the start is the next day. For a night shift, a start just
 * after midnight belongs to the next day too: it is the one nearer to the planned start.
 */
export function recordTimes(p: { date: string; planned?: string; in: string; out: string; tz: string; now: number }): Times {
  if (!isTime(p.in) || !isTime(p.out)) return { ok: false, error: 'Use 24-hour times, like 08:05' };
  if (p.in === p.out) return { ok: false, error: 'Both times are the same' };
  const at = (day: string, hm: string) => Date.parse(localWallClockToUTC(day, hm, p.tz));
  let start = at(p.date, p.in), day = p.date;
  if (p.planned && at(p.date, p.planned) - start > 12 * HOUR) { day = addDays(p.date, 1); start = at(day, p.in); }
  const end = at(p.out > p.in ? day : addDays(day, 1), p.out);
  if (end - start > MAX_HOURS * HOUR) return { ok: false, error: `That is more than ${MAX_HOURS} hours. Check both times.` };
  if (end > p.now) return { ok: false, error: 'The end is in the future' };
  return { ok: true, checkInAt: new Date(start).toISOString(), checkOutAt: new Date(end).toISOString() };
}

export interface Overlap { location: string; date: string; in: string; out: string }
export type AddResult = { ok: true; id: string } | { ok: false; error: string; overlap?: Overlap };

/**
 * Hours a manager adds for someone. They become a normal record, so reports and payroll count them like any other: on the
 * planned shift when there is one without a record, otherwise on a one-day shift made for it.
 */
export async function addHours(gw: SheetsGateway, p: { phone: string; location: string; date: string; in: string; out: string; by: string; force: boolean; tz: string; now?: number }): Promise<AddResult> {
  const now = p.now ?? Date.now(), phone = normalizePhone(p.phone);
  const [workers, places] = await Promise.all([listWorkers(gw), listPlaces(gw)]);
  if (!workers.some((w) => w.phone === phone)) return { ok: false, error: 'Choose a guard' };
  if (!places.some((x) => x.name === p.location)) return { ok: false, error: 'Choose a site' };
  const t = recordTimes({ ...p, now });
  if (!t.ok) return t;
  const near = { from: addDays(p.date, -1), to: addDays(p.date, 1) };
  const [records, instances, assignments] = await Promise.all([
    listAttendance(gw, near), listInstances(gw, near), listAssignments(gw),
  ]);
  const own = records.filter((a) => normalizePhone(a.employeePhone) === phone);
  const clash = own.find((a) => Date.parse(a.checkInAt) < Date.parse(t.checkOutAt) && Date.parse(t.checkInAt) < (a.checkOutAt ? Date.parse(a.checkOutAt) : now));
  if (clash && !p.force) {
    return {
      ok: false, error: 'overlap',
      overlap: { location: instances.find((i) => i.id === clash.instanceId)?.location ?? '', date: clash.date, in: formatHmInTz(clash.checkInAt, p.tz), out: clash.checkOutAt ? formatHmInTz(clash.checkOutAt, p.tz) : '' },
    };
  }

  const assigned = new Set(assignments.filter((a) => normalizePhone(a.employeePhone) === phone).map((a) => a.instanceId));
  const recorded = new Set(own.map((a) => a.instanceId));
  const planned = instances.find((i: ShiftInstance) => i.status !== 'cancelled' && i.date === p.date && i.location === p.location && assigned.has(i.id) && !recorded.has(i.id)
    && instancesOverlap(i, { id: '', date: p.date, start: p.in, end: p.out }));
  let instanceId = planned?.id ?? '';
  if (!instanceId) {
    const made = await addOneOffShift(gw, { location: p.location, date: p.date, start: p.in, end: p.out });
    if (!made.ok) return made;
    instanceId = made.id;
    await assignManual(gw, instanceId, phone, p.by);
  }
  const r = await createCorrected(gw, { instanceId, employeePhone: phone, date: p.date, checkInAt: t.checkInAt, checkOutAt: t.checkOutAt, by: p.by });
  if (!r.ok && !planned) await cancelInstance(gw, instanceId); // no half-made shift is left behind
  return r;
}

/** The moment a shift was planned to end, for "ended as planned". */
export const plannedEnd = (i: Pick<ShiftInstance, 'date' | 'start' | 'end'>, tz: string): string => new Date(shiftEndMs(i.date, i.start, i.end, tz)).toISOString();
export const isFinished = (a: Attendance): boolean => a.status === 'closed' || a.status === 'corrected';
