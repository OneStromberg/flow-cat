import { queryRows, rowsToObjects, type SheetsGateway } from '@scourage/sheets-helper';
import { createCorrected, type Attendance } from './attendance.ts';
import { listAssignments } from './shift-assignments.ts';
import { listInstances, type ShiftInstance } from './shift-instances.ts';
import { localWallClockToUTC, shiftEndMs } from '../time/dates.ts';

/** Hours a worker (or a manager for them) typed in by hand — a WorkLogs row. */
export interface ManualEntry { id: string; phone: string; date: string; place: string; start: string; end: string; hours: string }

/** app = checked in/out in the app; manager = record entered or corrected by a manager; manual = hand-typed hours;
 * missing = assigned shift with nothing recorded; extra = hand-typed hours that match no assigned shift. */
export type ShiftSource = 'app' | 'manager' | 'manual' | 'missing' | 'extra';

export interface ShiftRow {
  key: string;
  date: string;
  start: string;
  end: string;
  location: string;
  instanceId: string;
  phone: string;
  source: ShiftSource;
  /** The shift's planned end has passed (a missing row can then be recorded per schedule). */
  ended: boolean;
  attendance?: Attendance;
  manual?: ManualEntry;
}

const norm = (s: string) => s.trim().toLowerCase();

/** One row per assigned shift that has started, with what was recorded for it; records and hand-typed hours that fit no assignment are kept too. */
export function shiftAttendance(input: {
  instances: ShiftInstance[];
  assignments: { instanceId: string; employeePhone: string }[];
  attendance: Attendance[];
  manual: ManualEntry[];
  now: number;
  tz: string;
}): ShiftRow[] {
  const { instances, assignments, attendance, manual, now, tz } = input;
  const byId = new Map(instances.map((i) => [i.id, i]));
  const usedAtt = new Set<string>();
  const usedManual = new Set<string>();
  const rows: ShiftRow[] = [];
  const base = (i: ShiftInstance | undefined, phone: string, date: string) => ({
    date: i?.date ?? date, start: i?.start ?? '', end: i?.end ?? '', location: i?.location ?? '', instanceId: i?.id ?? '', phone,
    ended: i ? shiftEndMs(i.date, i.start, i.end, tz) <= now : true,
  });
  const fromAtt = (a: Attendance): ShiftRow => ({
    key: `att:${a.id}`, ...base(byId.get(a.instanceId), a.employeePhone, a.date),
    source: a.status === 'corrected' ? 'manager' : 'app', attendance: a,
  });

  for (const asg of assignments) {
    const i = byId.get(asg.instanceId);
    if (!i || i.status === 'cancelled' || Date.parse(localWallClockToUTC(i.date, i.start, tz)) > now) continue;
    const a = attendance.find((x) => x.instanceId === i.id && x.employeePhone === asg.employeePhone && !usedAtt.has(x.id));
    if (a) { usedAtt.add(a.id); rows.push(fromAtt(a)); continue; }
    const m = manual.find((x) => !usedManual.has(x.id) && x.phone === asg.employeePhone && x.date === i.date && norm(x.place) === norm(i.location));
    if (m) { usedManual.add(m.id); rows.push({ key: `man:${m.id}`, ...base(i, asg.employeePhone, i.date), source: 'manual', manual: m }); continue; }
    rows.push({ key: `miss:${i.id}:${asg.employeePhone}`, ...base(i, asg.employeePhone, i.date), source: 'missing' });
  }
  for (const a of attendance) if (!usedAtt.has(a.id)) rows.push(fromAtt(a));
  for (const m of manual) {
    if (usedManual.has(m.id)) continue;
    rows.push({ key: `man:${m.id}`, date: m.date, start: m.start, end: m.end, location: m.place, instanceId: '', phone: m.phone, source: 'extra', ended: true, manual: m });
  }
  return rows.sort((x, y) => (y.date + y.start).localeCompare(x.date + x.start) || x.phone.localeCompare(y.phone));
}

/** "Record per schedule": a finished, assigned shift with nothing recorded gets a manager record with its planned start and end. */
export async function recordPerSchedule(
  gateway: SheetsGateway,
  params: { instanceId: string; phone: string; now: number; tz: string },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const date = (rowsToObjects(await queryRows(gateway, 'ShiftInstances', { col: 'id', in: [params.instanceId] }))[0]?.date ?? '').trim();
  const i = date ? (await listInstances(gateway, { from: date, to: date })).find((x) => x.id === params.instanceId) : undefined;
  if (!i || i.status === 'cancelled') return { ok: false, error: 'shift not found or cancelled' };
  if (!(await listAssignments(gateway, { instanceId: i.id })).some((a) => a.employeePhone === params.phone)) return { ok: false, error: 'worker is not assigned to this shift' };
  const endMs = shiftEndMs(i.date, i.start, i.end, params.tz);
  if (endMs > params.now) return { ok: false, error: 'shift has not ended yet' };
  return createCorrected(gateway, {
    instanceId: i.id, employeePhone: params.phone, date: i.date,
    checkInAt: localWallClockToUTC(i.date, i.start, params.tz), checkOutAt: new Date(endMs).toISOString(),
  });
}
