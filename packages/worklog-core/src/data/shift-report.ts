import type { Attendance } from './attendance.ts';
import { roundCheckIn } from './effective-hours.ts';
import { hmInTz, reportPhoneKey, visitsOf, type CounterArgs, type HoursBasis, type ReportShift, type Visit } from './hours-report.ts';
import type { ShiftAssignment } from './shift-assignments.ts';
import { shiftAttendance, type ManualEntry, type ShiftRow } from './shift-attendance.ts';
import { localWallClockToUTC } from '../time/dates.ts';

/** Stands in place of the name when nobody checked in to a planned shift. */
export const NO_RECORD = 'No record';

export interface ReportLinesContext extends CounterArgs {
  /** For everybody, not narrowed to the chosen places and workers: whether a shift was covered depends on all who came to it. */
  attendance: Attendance[];
  basis: HoursBasis;
  /** Who was put on which shift, and hours typed in by hand: they tell which planned shifts nobody checked in to. */
  assignments: Array<Pick<ShiftAssignment, 'instanceId' | 'employeePhone'>>;
  manual: ManualEntry[];
  /** The chosen places and workers; empty = all. */
  sites: string[];
  phones: string[];
  now: number;
}

/**
 * Company wall-clock "HH:MM". `hours` is null when the times are shown but do not count. `overtime` is there only for a
 * night shift that is counted as one (see night-shift.ts): the hours above its norm, which are part of `hours`. `shabbat`
 * and `holiday` are there only when there are such hours and they are counted; they are part of `hours` too.
 */
export interface LineTimes { start: string; end: string; hours: number | null; overtime?: number; shabbat?: number; holiday?: number }

/** One row of the By site and By worker spreadsheets: a guard and a shift. */
export interface ReportLine {
  date: string;
  site: string;
  workerPhone: string;
  workerName: string;
  /**
   * visit = the guard came; no-record = the guard was put on the shift and nobody came; typed = the hours were typed in
   * by hand, which these reports do not count yet.
   */
  kind: 'visit' | 'no-record' | 'typed';
  /** Null when the report is not based on it, or the visit has no planned shift. */
  planned: LineTimes | null;
  actual: LineTimes | null;
  /** The recorded times, where rounding changed them. */
  startWas: string;
  endWas: string;
  /** The guard has not checked out: the shift is still on, or the check-out was forgotten. */
  open?: 'on-shift' | 'no-checkout';
}

/**
 * The rows of By site and By worker, by date and start.
 *  - Actual: every finished visit, with the times it counts for (coming early counts from the planned start).
 *  - Planned: the planned times of the same visits, finished or not.
 *  - Both: every visit with the two side by side.
 * Planned and Both also list a shift that has started and is short of a guard who was put on it. When somebody else came
 * instead, the shift is covered. Shifts that have not started, cancelled ones and those nobody was put on are not listed.
 */
export function reportLines(ctx: ReportLinesContext): ReportLine[] {
  const withPlan = ctx.basis !== 'actual';
  const withActual = ctx.basis !== 'planned';
  const rounding = ctx.rounding === 'half-hour';
  const key = reportPhoneKey;

  const attendance = ctx.attendance.map((a) => ({ ...a, employeePhone: key(a.employeePhone) }));
  const visitOf = new Map<Attendance, Visit>(visitsOf({ ...ctx, attendance }).map((v) => [v.attendance, v]));
  const nameOf = new Map(ctx.workers.map((w) => [key(w.phone), w.name]));
  const phones = new Set(ctx.phones.map(key));
  const assigned = new Map<string, { instanceId: string; employeePhone: string }>();
  for (const a of withPlan ? ctx.assignments : []) {
    const employeePhone = key(a.employeePhone);
    assigned.set(`${a.instanceId}|${employeePhone}`, { instanceId: a.instanceId, employeePhone });
  }
  const everything = shiftAttendance({
    instances: [...ctx.instancesById.values()], assignments: [...assigned.values()], attendance, manual: withPlan ? ctx.manual : [], now: ctx.now, tz: ctx.tz,
  });
  /** Guards a shift is short of: its headcount less everybody who came. */
  const came = new Map<string, Set<string>>();
  for (const r of everything) if (r.source !== 'missing') came.set(r.instanceId, (came.get(r.instanceId) ?? new Set()).add(r.phone));
  const short = new Map([...ctx.instancesById].map(([id, inst]) => [id, (inst.headcount || 1) - (came.get(id)?.size ?? 0)]));
  const listed = everything.filter((r) => {
    if (ctx.sites.length > 0 && !ctx.sites.includes(r.location)) return false;
    if (phones.size > 0 && !phones.has(r.phone)) return false;
    if (r.source !== 'missing') return true;
    const left = short.get(r.instanceId) ?? 0;
    short.set(r.instanceId, left - 1);
    return left > 0;
  });

  /** A recorded time as HH:MM, to the nearest minute like every time in the reports. */
  const clock = (iso: string) => {
    const ms = Math.round(Date.parse(iso) / 60000) * 60000;
    return Number.isFinite(ms) ? hmInTz(ms, ctx.tz) : '';
  };
  const times = (s: ReportShift | null | undefined): LineTimes | null => (s
    ? {
      start: s.start, end: s.end, hours: s.hoursExact,
      ...(s.overtime === undefined ? {} : { overtime: s.overtime }),
      ...(s.shabbatHoursExact > 0 ? { shabbat: s.shabbatHoursExact } : {}),
      ...(s.holidayHoursExact > 0 ? { holiday: s.holidayHoursExact } : {}),
    } : null);
  const about = (r: ShiftRow) => ({ site: r.location || '—', workerPhone: r.phone, workerName: nameOf.get(r.phone) || r.phone, startWas: '', endWas: '' });

  const visitLine = (r: ShiftRow, a: Attendance): ReportLine | null => {
    const visit = visitOf.get(a);
    const line: ReportLine = { ...about(r), date: a.date, kind: 'visit', planned: withPlan ? times(visit?.planned) : null, actual: withActual ? times(visit?.actual) : null };
    if (ctx.basis === 'planned') return line.planned && line;
    if (!line.actual) {
      if (ctx.basis === 'actual') return null; // not finished: nothing to count yet
      const plan = r.instanceId ? localWallClockToUTC(r.date, r.start, ctx.tz) : '';
      const early = Date.parse(a.checkInAt) < Date.parse(plan);
      line.actual = { start: clock(rounding ? roundCheckIn(plan, a.checkInAt) : early ? plan : a.checkInAt), end: '', hours: null };
      line.open = r.status === 'in_progress' ? 'on-shift' : 'no-checkout';
    }
    if (rounding && line.actual.start) { // no start = hours an admin typed in on a correction
      if (line.actual.start !== clock(a.checkInAt)) line.startWas = clock(a.checkInAt);
      if (line.actual.end !== clock(a.checkOutAt)) line.endWas = clock(a.checkOutAt);
    }
    return line;
  };

  const lines = listed.map((r): ReportLine | null => {
    if (r.attendance) return visitLine(r, r.attendance);
    if (!r.instanceId) return null; // typed hours that belong to no planned shift
    return { ...about(r), date: r.date, kind: r.manual ? 'typed' : 'no-record', planned: { start: r.start, end: r.end, hours: null }, actual: null };
  });
  const start = (l: ReportLine) => l.planned?.start || l.actual?.start || '';
  return lines.filter((l): l is ReportLine => l !== null && l.date >= ctx.range.from && l.date <= ctx.range.to)
    .sort((x, y) => x.date.localeCompare(y.date) || start(x).localeCompare(start(y)) || x.workerName.localeCompare(y.workerName));
}
