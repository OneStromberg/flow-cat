import type { Attendance } from './attendance.ts';
import { roundCheckIn, roundCheckOut } from './effective-hours.ts';
import { hmInTz, reportPhoneKey, visitsOf, type ReportShift, type Visit } from './hours-report.ts';
import { notCompared, totalDifference, totalHours, type HoursContext, type TableResult } from './hours-tables.ts';
import type { ShiftAssignment } from './shift-assignments.ts';
import { shiftAttendance, type ManualEntry, type ShiftRow } from './shift-attendance.ts';
import { localWallClockToUTC, shiftEndMs } from '../time/dates.ts';
import { formatHM, formatHMDiff } from '../time/hours-text.ts';

/** Stands in place of the name when nobody checked in to a planned shift. */
export const NO_RECORD = 'No record';

export interface ShiftReportContext extends HoursContext {
  /** Who was put on which shift, and hours typed in by hand: they tell which planned shifts nobody checked in to. */
  assignments: Array<Pick<ShiftAssignment, 'instanceId' | 'employeePhone'>>;
  manual: ManualEntry[];
  /**
   * The chosen places and workers; empty = all. Give `attendance` for everybody, not narrowed: whether a shift was
   * covered depends on everyone who came to it.
   */
  sites: string[];
  phones: string[];
  now: number;
}

export interface ShiftReport extends TableResult {
  /** [row, column] of the times changed by rounding. */
  rounded: Array<[number, number]>;
  /** Rows of planned shifts nobody checked in to. */
  noRecord: number[];
}

/**
 * The hours report, one row per worker and shift, with a total under each hours column.
 *  - A planned shift that has started and is short of a guard who was put on it is listed as "No record", without
 *    hours. When somebody else came instead, the shift is covered and there is no such row. Shifts that have not
 *    started, cancelled shifts and shifts nobody was put on are not listed.
 *  - Without rounding the times are shown as recorded. Early arrival is shown too, but the hours start at the plan.
 */
export function shiftReportTable(ctx: ShiftReportContext): ShiftReport {
  const basis = ctx.basis ?? 'actual';
  const withPlan = basis !== 'actual';
  const withActual = basis !== 'planned';
  const rounding = withActual && ctx.rounding === 'half-hour';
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

  interface Line {
    date: string; name: string; site: string; visit?: Visit; missing: boolean;
    planStart: string; planEnd: string; start: string; end: string; startWas: string; endWas: string; notes: string[];
  }
  const line = (r: ShiftRow): Line | null => {
    if (r.manual && !r.instanceId) return null; // typed hours that belong to no planned shift
    const visit = r.attendance && visitOf.get(r.attendance);
    if (basis === 'planned' && r.attendance && !visit?.planned) return null;
    const missing = r.source === 'missing';
    const planned = !r.attendance || !!visit?.planned;
    const l: Line = {
      date: r.date, name: missing ? NO_RECORD : nameOf.get(r.phone) || r.phone, site: r.location || '—', visit, missing,
      planStart: planned ? r.start : '', planEnd: planned ? r.end : '', start: '', end: '', startWas: '', endWas: '', notes: [],
    };
    if (missing && !r.ended) l.notes.push('Shift is still on');
    if (r.manual) l.notes.push('Hours typed by hand, not counted here');
    if (r.attendance && withActual) recorded(l, r, r.attendance);
    return l;
  };
  /** When the planned shift ends; NaN when an old shift was saved without usable times. */
  const planEnd = (r: ShiftRow) => (r.start && r.end ? shiftEndMs(r.date, r.start, r.end, ctx.tz) : NaN);
  /** Fills in the check-in and check-out as the report shows them. */
  const recorded = (l: Line, r: ShiftRow, a: Attendance): void => {
    const actual = l.visit?.actual;
    if (withPlan && !l.planStart) {
      const inst = ctx.instancesById.get(r.instanceId);
      l.notes.push(!inst ? 'No planned shift' : inst.status === 'cancelled' ? 'Cancelled shift' : 'Second record for this shift');
    }
    if (actual && !actual.start) {
      l.notes.push(a.status === 'corrected' ? 'Hours set by hand' : 'No times recorded');
      return;
    }
    const checkIn = clock(a.checkInAt);
    const checkOut = clock(a.checkOutAt);
    l.start = checkIn;
    l.end = checkOut;
    if (!actual) l.notes.push(r.status === 'in_progress' ? 'On shift now' : 'No check-out');
    if (rounding && r.instanceId) {
      l.start = actual?.start ?? clock(roundCheckIn(localWallClockToUTC(r.date, r.start, ctx.tz), a.checkInAt));
      l.end = actual?.end ?? (Number.isFinite(planEnd(r)) ? clock(roundCheckOut(new Date(planEnd(r)).toISOString(), a.checkOutAt)) : checkOut);
      if (l.start !== checkIn) l.startWas = checkIn;
      if (l.end !== checkOut) l.endWas = checkOut;
    } else if (actual && actual.start !== checkIn) {
      l.notes.push(`Came early, counted from ${actual.start}`);
    }
  };

  const lines = listed.map(line).filter((l): l is Line => l !== null)
    .sort((x, y) => x.date.localeCompare(y.date) || (x.planStart || x.start).localeCompare(y.planStart || y.start) || x.site.localeCompare(y.site) || x.name.localeCompare(y.name));

  const hours = (s: ReportShift | null | undefined) => (s ? formatHM(s.hoursExact) : '');
  const premium = (s: ReportShift | null | undefined) => (s ? formatHM(s.premiumHoursExact) : '');
  interface Column { title: string; cell: (l: Line) => string; total?: string; was?: (l: Line) => string }
  const visits = lines.flatMap((l) => (l.visit ? [l.visit] : []));
  const sum = (side: 'planned' | 'actual', pick: (s: ReportShift) => number) => formatHM(totalHours(visits.flatMap((v) => v[side] ?? []), pick));
  const both = basis === 'both';
  const columns: Column[] = [
    { title: 'Date', cell: (l) => l.date, total: 'Total' },
    { title: 'Worker', cell: (l) => l.name },
    { title: 'Location', cell: (l) => l.site },
    ...(withPlan ? [
      { title: 'Planned start', cell: (l: Line) => l.planStart },
      { title: 'Planned end', cell: (l: Line) => l.planEnd },
      { title: 'Planned hours', cell: (l: Line) => hours(l.visit?.planned), total: sum('planned', (s) => s.hoursExact) },
    ] : []),
    ...(withActual ? [
      { title: both ? 'Actual start' : 'Start', cell: (l: Line) => l.start, was: (l: Line) => l.startWas },
      { title: both ? 'Actual end' : 'End', cell: (l: Line) => l.end, was: (l: Line) => l.endWas },
      { title: both ? 'Actual hours' : 'Hours', cell: (l: Line) => hours(l.visit?.actual), total: sum('actual', (s) => s.hoursExact) },
    ] : []),
    ...(both ? [{ title: 'Difference', cell: (l: Line) => (l.visit?.planned && l.visit.actual ? formatHMDiff(totalDifference([l.visit])) : ''), total: formatHMDiff(totalDifference(visits)) }] : []),
    ...(withPlan ? [{ title: both ? 'Planned Shabbat/holiday hours' : 'Shabbat/holiday hours', cell: (l: Line) => premium(l.visit?.planned), total: sum('planned', (s) => s.premiumHoursExact) }] : []),
    ...(withActual ? [{ title: both ? 'Actual Shabbat/holiday hours' : 'Shabbat/holiday hours', cell: (l: Line) => premium(l.visit?.actual), total: sum('actual', (s) => s.premiumHoursExact) }] : []),
    ...(rounding ? [{ title: 'Rounded from', cell: (l: Line) => [l.startWas && `start ${l.startWas}`, l.endWas && `end ${l.endWas}`].filter(Boolean).join(', ') }] : []),
    { title: 'Notes', cell: (l) => l.notes.join('; '), total: totalNotes() },
  ];

  /** What the totals leave out. */
  function totalNotes(): string {
    const missing = lines.filter((l) => l.missing);
    const skipped = both ? notCompared(visits) : 0;
    return [
      missing.length > 0 && `${NO_RECORD}: ${missing.length}, not counted`,
      skipped > 0 && `Difference leaves out ${skipped} without both times`,
    ].filter(Boolean).join('; ');
  }

  const rounded: Array<[number, number]> = [];
  const rows = lines.map((l, row) => columns.map((c, col) => {
    if (c.was?.(l)) rounded.push([row, col]);
    return c.cell(l);
  }));
  if (rows.length > 0) rows.push(columns.map((c) => c.total ?? ''));
  return { header: columns.map((c) => c.title), rows, rounded, noRecord: lines.flatMap((l, row) => (l.missing ? [row] : [])) };
}
