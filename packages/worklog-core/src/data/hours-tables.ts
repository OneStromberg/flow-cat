import type { Attendance } from './attendance.ts';
import type { ShiftInstance } from './shift-instances.ts';
import type { ShiftTemplate } from './shift-templates.ts';
import type { ShiftAssignment } from './shift-assignments.ts';
import type { Place } from './places.ts';
import type { Worker } from './workers.ts';
import { computePay, resolveAssignmentRate, type Adjustment, type WorkedItem } from './payroll.ts';
import { createShiftCalculator, reportPhoneKey, type ReportShift } from './hours-report.ts';
import type { ReportSheet } from './reports.ts';
import { formatHM } from '../time/hours-text.ts';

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

const COMPARE_HOURS_HEADER = ['Stored hours', 'Difference'];

/** The stored hours of the same visits and the difference, new minus stored (both as shown, to the minute). */
function compareHours(list: ReportShift[]): string[] {
  const stored = totalHours(list, (s) => s.storedHours);
  return [formatHM(stored), formatHM(totalHours(list, (s) => s.hoursExact) - stored)];
}

export function hoursByWorkerTable(ctx: HoursContext): TableResult {
  const byWorker = new Map<string, ReportShift[]>();
  for (const { shift } of shiftsOf(ctx)) byWorker.set(shift.workerPhone, [...(byWorker.get(shift.workerPhone) ?? []), shift]);
  const rows = [...byWorker.entries()]
    .sort((x, y) => x[0].localeCompare(y[0]))
    .map(([, list]) => {
      const row = [list[0].workerName, hoursText(list, (s) => s.hoursExact), hoursText(list, (s) => s.premiumHoursExact)];
      return ctx.compare ? [...row, ...compareHours(list)] : row;
    });
  const header = ['Worker', 'Hours', 'Shabbat/holiday hours'];
  return { header: ctx.compare ? [...header, ...COMPARE_HOURS_HEADER] : header, rows };
}

export function hoursBySiteTable(ctx: HoursContext): TableResult {
  const bySite = new Map<string, ReportShift[]>();
  for (const { shift } of shiftsOf(ctx)) bySite.set(shift.site, [...(bySite.get(shift.site) ?? []), shift]);
  const rows = [...bySite.entries()].map(([site, list]) => {
    const row = [site, hoursText(list, (s) => s.hoursExact), hoursText(list, (s) => s.premiumHoursExact)];
    return ctx.compare ? [...row, ...compareHours(list)] : row;
  });
  const header = ['Location', 'Hours', 'Shabbat/holiday hours'];
  return { header: ctx.compare ? [...header, ...COMPARE_HOURS_HEADER] : header, rows };
}

/**
 * The client "Summary table": per month and place, the hours, the Shabbat/holiday hours among them, the hours the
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
      rows.push([month, site, hoursText(list, (s) => s.hoursExact), hoursText(list, (s) => s.premiumHoursExact), formatHM(billable), rate, text(amount)]);
      rollup.set(site, (rollup.get(site) ?? 0) + amount);
      grand += amount;
    }
  }
  for (const [site, amount] of rollup) rows.push([site, '', '', '', '', '', text(r2(amount))]);
  rows.push(['Total', '', '', '', '', '', text(r2(grand))]);
  return {
    name: 'Summary',
    title: 'Client / Selected places',
    header: ['Date', 'Place', 'Hours', 'Shabbat/holiday hours', 'Billable hours', 'Rate', 'Total amount'],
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
  premiumHours: number;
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
        premiumHours: totalHours(shifts, (s) => s.premiumHoursExact),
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
    const row = [p.name, p.structure, formatHM(p.hours), formatHM(p.premiumHours), text(p.gross), text(p.bonuses), text(p.penalties), text(p.net)];
    return ctx.compare ? [...row, ...compareHours(p.shifts), text(p.storedGross), text(r2(p.gross - p.storedGross))] : row;
  });
  const header = ['Worker', 'Structure', 'Hours', 'Shabbat/holiday hours', 'Gross', 'Bonuses', 'Penalties', 'Net'];
  return { header: ctx.compare ? [...header, ...COMPARE_HOURS_HEADER, 'Gross by stored hours', 'Gross difference'] : header, rows };
}
