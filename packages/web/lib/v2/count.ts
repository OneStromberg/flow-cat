import type { SheetsGateway } from '@scourage/sheets-helper';
import {
  effectiveWorkedTimes, listAssignments, listAttendance, listHolidays, listInstances, listManualEntries, listPlaces, listTemplates, listWorkers, localWallClockToUTC,
  normalizePhone, parseClockTime, parseShiftPremium, placeRestIntervals, resolveAssignmentRate, restForShift, shiftAttendance, shiftEndMs, splitPremiumHours, stateHolidayIntervals,
  type Attendance, type Interval, type ManualEntry, type Place, type PlaceRest, type ShiftAssignment, type ShiftInstance, type ShiftTemplate, type Worker,
} from '@scourage/worklog-core';
import { formatHmInTz } from '../format-time';
import type { CountOptions } from './count-options';
import type { DayMarks } from './day-look';
import { dayMarks } from './day-marks';
import { addDays } from './schedule';

/**
 * The one calculation of hours in the new design: Approve, Report, Records, My days and the files all read it, so the same
 * choices always give the same hours and the same money. Rounding settings stored on a site or a guard are not used.
 */

/** ok: both times. open: on site now. due: the shift is on, not checked in. noOut: over, never checked out. missing: over, nothing recorded. absent: marked as not worked. typed: hours typed in by hand, not a check-in. */
export type RecordState = 'ok' | 'open' | 'due' | 'noOut' | 'missing' | 'absent' | 'typed';
/** rounded: shown as planned, `was` keeps the recorded time. off: further from the plan than the limit, kept as recorded. */
export interface TimeCell { text: string; look: '' | 'rounded' | 'off'; was: string }
export interface Line {
  key: string; state: RecordState; date: string; phone: string; name: string; site: string; instanceId: string;
  /** The plan, HH:MM ('' without one) and its length in hours. */
  start: string; end: string; planned: number;
  in: TimeCell; out: TimeCell;
  /** What counts, unrounded: hours, those inside Shabbat or a holiday, and hours to pay (premium hours times their coefficient). */
  hours: number; premium: number; paid: number;
  /** A manager typed the number of hours instead of the times. */
  byHand: boolean;
  /** Typed hours that overlap another record of the same person, and how many of them were left out so that nothing counts twice. */
  clash: boolean; overlap: number;
  attendance?: Attendance; manual?: ManualEntry;
}
export interface CountData {
  range: { from: string; to: string }; tz: string; now: number;
  attendance: Attendance[]; workers: Worker[]; instances: ShiftInstance[]; assignments: ShiftAssignment[]; manual: ManualEntry[]; places: Place[]; templates: ShiftTemplate[];
  marks: DayMarks;
}

const MIN = 60_000, HOUR = 3_600_000;
/** A record nobody closed and without a plan is taken to last at most this long when looking for overlaps. */
const LONGEST = 16 * HOUR;
/** Stored hours further than this from the times were typed by a manager (the same limit as in the shared calculation). */
const TYPED = 0.02;
const minute = (ms: number) => Math.round(ms / MIN) * MIN;
const iso = (ms: number) => new Date(ms).toISOString();
const nameKey = (s: string) => s.trim().toLowerCase();
const NONE: TimeCell = { text: '', look: '', was: '' };

export async function loadCountData(gw: SheetsGateway, range: { from: string; to: string }, tz: string, now: number): Promise<CountData> {
  // A day more on both sides: a night shift dated outside the period can overlap hours inside it, whatever period is asked for.
  const wide = { from: addDays(range.from, -1), to: addDays(range.to, 1) };
  const [attendance, workers, instances, assignments, manual, places, templates, special] = await Promise.all([
    listAttendance(gw, wide), listWorkers(gw), listInstances(gw, wide), listAssignments(gw), listManualEntries(gw, wide), listPlaces(gw), listTemplates(gw), listHolidays(gw),
  ]);
  const ids = new Set(instances.map((i) => i.id));
  return { range, tz, now, attendance, workers, instances, assignments: assignments.filter((a) => ids.has(a.instanceId)), manual, places, templates, marks: dayMarks(special, range.from, range.to) };
}

/** What is left of [start, end] outside the taken stretches. */
function free(start: number, end: number, taken: Array<{ start: number; end: number }>): Array<{ start: number; end: number }> {
  let left = [{ start, end }];
  for (const t of taken) {
    left = left.flatMap((s) => (t.end <= s.start || t.start >= s.end ? [s] : [{ start: s.start, end: t.start }, { start: t.end, end: s.end }].filter((x) => x.end > x.start)));
  }
  return left;
}

export function countLines(d: CountData, o: CountOptions): Line[] {
  const { tz, now } = d;
  const at = (date: string, hhmm: string) => Date.parse(localWallClockToUTC(date, hhmm, tz));
  const show = (ms: number) => formatHmInTz(iso(ms), tz);
  const byId = new Map(d.instances.map((i) => [i.id, i]));
  const personOf = new Map(d.workers.map((w) => [normalizePhone(w.phone), w]));
  const placeOf = new Map(d.places.map((p) => [nameKey(p.name), p]));
  const windows = new Map<string, Interval[]>();
  const wFrom = at(addDays(d.range.from, -3), '00:00'), wTo = at(addDays(d.range.to, 4), '00:00');
  const windowsOf = (p: Place | undefined, rest: PlaceRest): Interval[] => {
    const key = `${rest.shabbat}|${rest.holidays}|${p?.name ?? ''}`;
    if (!windows.has(key)) windows.set(key, [...placeRestIntervals(rest, wFrom, wTo, tz), ...stateHolidayIntervals(rest, wFrom, wTo, tz)]);
    return windows.get(key)!;
  };
  /** Hours of a stretch, with Shabbat and holiday hours at the coefficient of the site, or of the shift when it has its own. */
  const split = (start: number, end: number, p: Place | undefined, i: ShiftInstance | undefined) => {
    const own = parseShiftPremium(i?.premium);
    const s = splitPremiumHours(iso(start), iso(end), own.all !== null ? [{ kind: 'holiday', start, end, multiplier: own.all }] : windowsOf(p, restForShift(p?.rest, own)));
    return { hours: s.totalHoursExact, premium: s.premiumHoursExact, paid: s.paidHoursExact };
  };
  const cell = (actual: number, plan: number | undefined, round: number): TimeCell => {
    const text = show(actual), diff = plan === undefined ? 0 : Math.abs(actual - plan);
    if (!round || !diff) return { text, look: '', was: '' };
    return diff <= round * MIN ? { text: show(plan!), look: 'rounded', was: text } : { text, look: 'off', was: '' };
  };

  const absent = new Set(d.assignments.filter((a) => a.confirmed === 'no').map((a) => `${a.instanceId}|${normalizePhone(a.employeePhone)}`));
  const assigned = new Map(d.assignments.map((a) => [`${a.instanceId}|${normalizePhone(a.employeePhone)}`, { instanceId: a.instanceId, employeePhone: normalizePhone(a.employeePhone) }]));
  const rows = shiftAttendance({
    instances: d.instances, assignments: [...assigned.values()], attendance: d.attendance.map((a) => ({ ...a, employeePhone: normalizePhone(a.employeePhone) })), manual: d.manual, now, tz,
  });
  /** Where each person was: times that count, and records still without an end. */
  const taken = new Map<string, Array<{ start: number; end: number; counts: boolean }>>();
  const take = (phone: string, start: number, end: number, counts: boolean) => { if (end > start) taken.set(phone, [...(taken.get(phone) ?? []), { start, end, counts }]); };

  const line = (r: (typeof rows)[number], state: RecordState, site: string): Line => {
    const i = byId.get(r.instanceId);
    return {
      key: r.key, state, date: r.date, phone: r.phone, name: personOf.get(r.phone)?.name || r.phone, site, instanceId: r.instanceId, start: i?.start ?? '', end: i?.end ?? '',
      planned: i ? (shiftEndMs(i.date, i.start, i.end, tz) - at(i.date, i.start)) / HOUR : 0, in: NONE, out: NONE, hours: 0, premium: 0, paid: 0, byHand: false, clash: false, overlap: 0,
      attendance: r.attendance, manual: r.manual,
    };
  };

  const out: Line[] = [];
  for (const r of rows) {
    if (r.manual) continue;
    const i = byId.get(r.instanceId), place = placeOf.get(nameKey(r.location)), a = r.attendance;
    const plan = i && { start: at(i.date, i.start), end: shiftEndMs(i.date, i.start, i.end, tz) };
    if (!a) {
      out.push(line(r, absent.has(`${r.instanceId}|${r.phone}`) ? 'absent' : r.status === 'missing' ? 'missing' : 'due', r.location));
      continue;
    }
    const ci = minute(Date.parse(a.checkInAt)), co = minute(Date.parse(a.checkOutAt));
    const l = line(r, r.status === 'finished' ? 'ok' : r.status === 'no_checkout' ? 'noOut' : 'open', r.location);
    out.push(l);
    const span = (Date.parse(a.checkOutAt) - Date.parse(a.checkInAt)) / HOUR, stored = Number(a.hours) || 0;
    l.byHand = l.state === 'ok' && a.status === 'corrected' && !(Math.abs(stored - span) <= TYPED);
    if (Number.isFinite(ci)) l.in = cell(ci, plan?.start, l.byHand ? 0 : o.round);
    if (Number.isFinite(co)) l.out = cell(co, plan?.end, l.byHand ? 0 : o.round);
    if (l.state !== 'ok') { take(r.phone, ci, l.state === 'open' ? now : plan ? plan.end : ci + LONGEST, false); continue; }
    if (o.mode === 'planned' && plan) {
      Object.assign(l, split(plan.start, plan.end, place, i));
      take(r.phone, plan.start, plan.end, true);
      continue;
    }
    // Arriving early is paid only when asked for, and then from the recorded time unless rounding pulls it to the plan.
    const fromCheckIn = o.early && plan && plan.start - ci > o.round * MIN;
    const w = effectiveWorkedTimes({
      scheduledStart: plan && !fromCheckIn ? iso(plan.start) : '', scheduledEnd: plan ? iso(plan.end) : '', checkIn: a.checkInAt, checkOut: a.checkOutAt, rounding: { enabled: o.round > 0, maxMins: o.round },
    });
    if (l.byHand || !w.start) {
      Object.assign(l, { hours: stored, premium: 0, paid: stored }); // the manager's word, or an old record without times
      take(r.phone, ci, co, true);
    } else {
      Object.assign(l, split(Date.parse(w.start), Date.parse(w.end), place, i));
      take(r.phone, Date.parse(w.start), Date.parse(w.end), true);
    }
  }

  // Hours typed by hand count too, but never the part another record of the same person covers already.
  const typed = rows.filter((r) => r.manual).sort((x, y) => (x.date + x.manual!.start + x.manual!.id).localeCompare(y.date + y.manual!.start + y.manual!.id));
  for (const r of typed) {
    const m = r.manual!, i = byId.get(r.instanceId), place = placeOf.get(nameKey(r.location || m.place));
    const l = line(r, 'typed', place?.name ?? r.location);
    out.push(l);
    const s = parseClockTime(m.start), e = parseClockTime(m.end), hhmm = (t: { h: number; m: number }) => `${String(t.h).padStart(2, '0')}:${String(t.m).padStart(2, '0')}`;
    l.in = { ...NONE, text: s ? hhmm(s) : '' };
    l.out = { ...NONE, text: e ? hhmm(e) : '' };
    const plan = o.mode === 'planned' && i ? { start: at(i.date, i.start), end: shiftEndMs(i.date, i.start, i.end, tz) } : null;
    const own = s && e && l.in.text !== l.out.text ? { start: at(m.date, l.in.text), end: at(l.out.text > l.in.text ? m.date : addDays(m.date, 1), l.out.text) } : null;
    const base = plan ?? own;
    if (!base) { const h = Math.max(0, Number(m.hours) || 0); Object.assign(l, { hours: h, paid: h }); continue; }
    const others = (taken.get(r.phone) ?? []).filter((t) => t.start < base.end && t.end > base.start);
    for (const part of free(base.start, base.end, others.filter((t) => t.counts))) {
      const x = split(part.start, part.end, place, i);
      l.hours += x.hours; l.premium += x.premium; l.paid += x.paid;
    }
    l.clash = others.length > 0;
    l.overlap = Math.round(((base.end - base.start) / HOUR - l.hours) * 60) / 60;
    take(r.phone, base.start, base.end, true);
  }
  return out.filter((l) => l.date >= d.range.from && l.date <= d.range.to).sort((x, y) => (x.date + (x.start || x.in.text)).localeCompare(y.date + (y.start || y.in.text)) || x.name.localeCompare(y.name, 'he'));
}

export interface Uncovered { key: string; date: string; site: string; start: string; end: string; hours: number }
/** Places on finished shifts that nobody filled: one entry for each guard who was missing. */
export function uncoveredShifts(d: CountData, lines: Line[], site?: string): Uncovered[] {
  const came = new Map<string, Set<string>>();
  for (const l of lines) if (l.instanceId && (l.attendance || l.manual)) came.set(l.instanceId, (came.get(l.instanceId) ?? new Set()).add(l.phone));
  return d.instances.filter((i) => i.status !== 'cancelled' && i.date >= d.range.from && i.date <= d.range.to && (!site || i.location === site) && shiftEndMs(i.date, i.start, i.end, d.tz) <= d.now).flatMap((i) => {
    const hours = (shiftEndMs(i.date, i.start, i.end, d.tz) - Date.parse(localWallClockToUTC(i.date, i.start, d.tz))) / HOUR;
    return Array.from({ length: Math.max(0, (i.headcount || 1) - (came.get(i.id)?.size ?? 0)) }, (_, n) => ({ key: `open:${i.id}:${n}`, date: i.date, site: i.location, start: i.start, end: i.end, hours }));
  });
}

/** What an hour of a line is worth: the rate of that shift for that guard, then the guard's, the template's, the site's. */
export function rateOf(d: CountData): (l: Line) => number {
  const byId = new Map(d.instances.map((i) => [i.id, i]));
  const template = new Map(d.templates.map((t) => [t.id, t])), place = new Map(d.places.map((p) => [nameKey(p.name), p]));
  const person = new Map(d.workers.map((w) => [normalizePhone(w.phone), w]));
  const own = new Map(d.assignments.map((a) => [`${a.instanceId}|${normalizePhone(a.employeePhone)}`, a.rate]));
  return (l) => resolveAssignmentRate(
    own.get(`${l.instanceId}|${l.phone}`) ?? '', person.get(l.phone)?.payRate ?? '', template.get(byId.get(l.instanceId)?.templateId ?? '')?.rate ?? '', place.get(nameKey(l.site))?.baseRate ?? '',
  );
}

/** Adds up whole minutes, as every line shows them, so a total is always the sum of its lines. */
export const total = <T,>(list: T[], pick: (x: T) => number): number => list.reduce((sum, x) => sum + Math.round(pick(x) * 60), 0) / 60;
