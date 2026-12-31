import type { Attendance } from './attendance.ts';
import type { ShiftInstance } from './shift-instances.ts';
import type { ShiftTemplate } from './shift-templates.ts';
import type { ShiftAssignment } from './shift-assignments.ts';
import type { Place } from './places.ts';
import type { Worker } from './workers.ts';
import { computePay, resolveAssignmentRate, type Adjustment, type WorkedItem } from './payroll.ts';
import { createShiftCalculator, reportPhoneKey, visitsOf, type HoursBasis, type ReportShift, type Visit } from './hours-report.ts';
import type { ReportSheet } from './reports.ts';
import { formatHM, formatHMDiff } from '../time/hours-text.ts';

/**
 * The hours tables and the payroll. Every visit goes through the one shared calculation (the place's rounding, its
 * Shabbat/holiday hours and coefficients), the same as the spreadsheets. Workers are matched with the same phone key
 * as the reports, so a number written 050… and 9725… is one worker everywhere: visits, assignment rates, adjustments.
 */
export interface TableResult { header: string[]; rows: string[][] }

export interface HoursContext {
  /** Visits already narrowed to the chosen places and workers. */
  attendance: Attendance[];
  instancesById: Map<string, ShiftInstance>;
  places: Place[];
  workers: Worker[];
  range: { from: string; to: string };
  tz: string;
  /**
   * Adds the columns that show what changed against the hours saved at check-out (what the system added up before
   * the shared calculation): the stored hours and the difference, and for payroll the pay by stored hours.
   */
  compare?: boolean;
  /** Hours by worker and by site: what they are based on. Absent = check-ins. Payroll and Summary always use check-ins. */
  basis?: HoursBasis;
  /** The "Round times" choice of the report. Absent = the rounding set on the place or the worker (payroll, Summary). */
  rounding?: 'off' | 'half-hour';
}

const r2 = (n: number) => Math.round(n * 100) / 100;

function shiftsOf(ctx: HoursContext): Array<{ attendance: Attendance; shift: ReportShift }> {
  const calc = createShiftCalculator(ctx);
  const out: Array<{ attendance: Attendance; shift: ReportShift }> = [];
  for (const attendance of ctx.attendance) {
    const shift = calc(attendance);
    if (shift) out.push({ attendance, shift });
  }
  return out;
}

const text = (n: number) => String(n);
/** Hours added up from the whole minutes each visit shows, so a total equals its lines and the spreadsheets. Pay uses the exact hours. */
const totalHours = (list: ReportShift[], pick: (s: ReportShift) => number) => list.reduce((t, s) => t + Math.round(pick(s) * 60), 0) / 60;
const hoursText = (list: ReportShift[], pick: (s: ReportShift) => number) => formatHM(totalHours(list, pick));

/** Shabbat and holiday hours, a column each: an hour is in one of them at most, and regular hours are the rest. */
const PREMIUM_HEADER = ['Shabbat hours', 'Holiday hours'];
const premiumText = (list: ReportShift[]) => [hoursText(list, (s) => s.shabbatHoursExact), hoursText(list, (s) => s.holidayHoursExact)];

const COMPARE_HOURS_HEADER = ['Stored hours', 'Difference'];

/** The stored hours of the same visits and the difference, new minus stored (both as shown, to the minute). */
function compareHours(list: ReportShift[]): string[] {
  const stored = totalHours(list, (s) => s.storedHours);
  return [formatHM(stored), formatHM(totalHours(list, (s) => s.hoursExact) - stored)];
}

const minutes = (s: ReportShift) => Math.round(s.hoursExact * 60);
/** Actual minus planned hours, over the visits that have both; a visit without a check-out or without a plan has nothing to compare. */
const totalDifference = (visits: Visit[]): number =>
  visits.reduce((t, v) => t + (v.planned && v.actual ? minutes(v.actual) - minutes(v.planned) : 0), 0) / 60;
const notCompared = (visits: Visit[]): number => visits.filter((v) => !v.planned || !v.actual).length;

const present = (list: Array<ReportShift | null>): ReportShift[] => list.filter((s): s is ReportShift => s !== null);

/** Hours added up per worker or per site, by the chosen basis. */
function hoursTable(ctx: HoursContext, first: string, by: { key: (s: ReportShift) => string; name: (s: ReportShift) => string; sorted: boolean }): TableResult {
  const basis = ctx.basis ?? 'actual';
  const groups = new Map<string, { name: string; visits: Visit[] }>();
  for (const v of visitsOf(ctx)) {
    const shift = basis === 'actual' ? v.actual : basis === 'planned' ? v.planned : v.planned ?? v.actual;
    if (!shift) continue;
    const group = groups.get(by.key(shift)) ?? { name: by.name(shift), visits: [] };
    group.visits.push(v);
    groups.set(by.key(shift), group);
  }
  const list = [...groups.entries()];
  if (by.sorted) list.sort((x, y) => x[0].localeCompare(y[0]));

  const hours = (l: ReportShift[]) => hoursText(l, (s) => s.hoursExact);
  const plannedOf = (visits: Visit[]) => present(visits.map((v) => v.planned));
  const actualOf = (visits: Visit[]) => present(visits.map((v) => v.actual));
  if (basis === 'both') {
    return {
      header: [first, 'Planned hours', 'Actual hours', 'Difference', 'Shifts not compared', ...PREMIUM_HEADER.flatMap((h) => [`Planned ${h}`, `Actual ${h}`])],
      rows: list.map(([, { name, visits }]) => {
        const planned = plannedOf(visits);
        const actual = actualOf(visits);
        const [plannedPremium, actualPremium] = [premiumText(planned), premiumText(actual)];
        return [name, hours(planned), hours(actual), formatHMDiff(totalDifference(visits)), text(notCompared(visits)), ...PREMIUM_HEADER.flatMap((_, i) => [plannedPremium[i], actualPremium[i]])];
      }),
    };
  }
  if (basis === 'planned') {
    return {
      header: [first, 'Planned hours', ...PREMIUM_HEADER],
      rows: list.map(([, { name, visits }]) => [name, hours(plannedOf(visits)), ...premiumText(plannedOf(visits))]),
    };
  }
  return {
    header: [first, 'Hours', ...PREMIUM_HEADER, ...(ctx.compare ? COMPARE_HOURS_HEADER : [])],
    rows: list.map(([, { name, visits }]) => {
      const actual = actualOf(visits);
      return [name, hours(actual), ...premiumText(actual), ...(ctx.compare ? compareHours(actual) : [])];
    }),
  };
}

export const hoursByWorkerTable = (ctx: HoursContext): TableResult =>
  hoursTable(ctx, 'Worker', { key: (s) => s.workerPhone, name: (s) => s.workerName, sorted: true });

export const hoursBySiteTable = (ctx: HoursContext): TableResult =>
  hoursTable(ctx, 'Location', { key: (s) => s.site, name: (s) => s.site, sorted: false });

/**
 * The client "Summary table": per month and place, the hours, the Shabbat and the holiday hours among them, the hours the
 * client is billed for, the billing rate and the amount. Billable hours = regular hours + premium hours × the
 * place's coefficient for the client (100% unless set), so the client pays the premium only where it was agreed.
 */
export function summarySheet(ctx: HoursContext): ReportSheet {
  const placeByName = new Map(ctx.places.map((p) => [p.name, p]));
  const byMonth = new Map<string, Map<string, ReportShift[]>>();
  for (const { shift } of shiftsOf(ctx)) {
    const month = shift.date.slice(0, 7); // YYYY-MM
    const sites = byMonth.get(month) ?? new Map<string, ReportShift[]>();
    sites.set(shift.site, [...(sites.get(shift.site) ?? []), shift]);
    byMonth.set(month, sites);
  }
  const rows: string[][] = [];
  const rollup = new Map<string, number>();
  let grand = 0;
  for (const month of [...byMonth.keys()].sort()) {
    for (const [site, list] of byMonth.get(month)!) {
      const place = placeByName.get(site);
      const client = place?.rest.billingMultiplier ?? 1;
      const billable = list.reduce((t, s) => t + s.hoursExact + s.premiumHoursExact * (client - 1), 0);
      const rate = place?.baseRate ?? '';
      const amount = r2(billable * (Number(rate) || 0));
      rows.push([month, site, hoursText(list, (s) => s.hoursExact), ...premiumText(list), formatHM(billable), rate, text(amount)]);
      rollup.set(site, (rollup.get(site) ?? 0) + amount);
      grand += amount;
    }
  }
  for (const [site, amount] of rollup) rows.push([site, '', '', '', '', '', '', text(r2(amount))]);
  rows.push(['Total', '', '', '', '', '', '', text(r2(grand))]);
  return {
    name: 'Summary',
    title: 'Client / Selected places',
    header: ['Date', 'Place', 'Hours', ...PREMIUM_HEADER, 'Billable hours', 'Rate', 'Total amount'],
    rows,
  };
}

export interface PayrollContext extends HoursContext {
  templates: ShiftTemplate[];
  assignments: ShiftAssignment[];
  /** The adjustments (bonuses and penalties) of the period, for everybody. */
  adjustments: Adjustment[];
  /** One worker only (any phone format); empty = every active worker. */
  onlyPhone?: string;
}

/** What one worker earned in the period: the Payroll page shows these numbers, the Payroll report prints them. */
export interface PayrollRow {
  phone: string;
  name: string;
  structure: string;
  hours: number;
  shabbatHours: number;
  holidayHours: number;
  gross: number;
  bonuses: number;
  penalties: number;
  net: number;
  /** The visits behind the row, and the pay for them by the hours saved at check-out (for the comparison columns). */
  shifts: ReportShift[];
  storedGross: number;
}

/** One row per active worker, with or without visits in the period. */
export function payrollRows(ctx: PayrollContext): PayrollRow[] {
  const placeByName = new Map(ctx.places.map((p) => [p.name, p]));
  const templateById = new Map(ctx.templates.map((t) => [t.id, t]));
  const rateByAssignment = new Map(ctx.assignments.map((a) => [`${a.instanceId}|${reportPhoneKey(a.employeePhone)}`, a.rate]));

  const visitsByWorker = new Map<string, Array<{ attendance: Attendance; shift: ReportShift }>>();
  for (const v of shiftsOf(ctx)) visitsByWorker.set(v.shift.workerPhone, [...(visitsByWorker.get(v.shift.workerPhone) ?? []), v]);
  const adjustmentsByWorker = new Map<string, Adjustment[]>();
  for (const adj of ctx.adjustments) {
    const key = reportPhoneKey(adj.employeePhone);
    adjustmentsByWorker.set(key, [...(adjustmentsByWorker.get(key) ?? []), adj]);
  }

  // A phone typed with spaces, dashes or brackets (050-123-4567) is still that worker.
  const only = ctx.onlyPhone ? reportPhoneKey(ctx.onlyPhone.replace(/[\s\-().+]/g, '')) : '';
  return ctx.workers
    .filter((w) => w.active && (!only || reportPhoneKey(w.phone) === only))
    .map((w) => {
      const key = reportPhoneKey(w.phone);
      const visits = visitsByWorker.get(key) ?? [];
      const items: WorkedItem[] = visits.map(({ attendance: a, shift }) => {
        const inst = ctx.instancesById.get(a.instanceId);
        const rate = resolveAssignmentRate(
          rateByAssignment.get(`${a.instanceId}|${key}`) ?? '',
          w.payRate ?? '',
          (inst ? templateById.get(inst.templateId)?.rate : '') ?? '',
          (inst ? placeByName.get(inst.location)?.baseRate : '') ?? '',
        );
        // Pay counts the hours at their coefficient (a Shabbat hour at 150% is 1.5 paid hours), exact: it is
        // multiplied by the rate and added up first and rounded once, at the end.
        return { date: a.date, hours: shift.paidHoursExact, rate };
      });
      const breakdown = computePay('hourly', Number(w.payRate) || 0, items, adjustmentsByWorker.get(key) ?? []);
      const shifts = visits.map((v) => v.shift);
      // The same visits, rates and adjustments, paid by the hours saved at check-out as before.
      const storedItems = items.map((item, i) => ({ ...item, hours: visits[i].shift.storedHours }));
      return {
        phone: w.phone,
        name: w.name,
        structure: 'hourly',
        hours: totalHours(shifts, (s) => s.hoursExact),
        shabbatHours: totalHours(shifts, (s) => s.shabbatHoursExact),
        holidayHours: totalHours(shifts, (s) => s.holidayHoursExact),
        gross: breakdown.gross,
        bonuses: breakdown.bonuses,
        penalties: breakdown.penalties,
        net: breakdown.net,
        shifts,
        storedGross: computePay('hourly', Number(w.payRate) || 0, storedItems, []).gross,
      };
    });
}

export function payrollTable(ctx: PayrollContext): TableResult {
  const rows = payrollRows(ctx).map((p) => {
    const row = [p.name, p.structure, formatHM(p.hours), formatHM(p.shabbatHours), formatHM(p.holidayHours), text(p.gross), text(p.bonuses), text(p.penalties), text(p.net)];
    return ctx.compare ? [...row, ...compareHours(p.shifts), text(p.storedGross), text(r2(p.gross - p.storedGross))] : row;
  });
  const header = ['Worker', 'Structure', 'Hours', ...PREMIUM_HEADER, 'Gross', 'Bonuses', 'Penalties', 'Net'];
  return { header: ctx.compare ? [...header, ...COMPARE_HOURS_HEADER, 'Gross by stored hours', 'Gross difference'] : header, rows };
}
