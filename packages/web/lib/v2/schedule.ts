import type { SheetsGateway } from '@scourage/sheets-helper';
import {
  listAssignments, listAttendance, listCoverRequests, listHolidays, listInstances, listPlaces, listTemplates, listWorkers, todayISO,
  type ShiftInstance, type ShiftTemplate,
} from '@scourage/worklog-core';
import { formatHmInTz } from '../format-time';
import { dayLook, type DayLook } from './day-look';
import { dayMarks } from './day-marks';
import { slotMaker, type Slot } from './today';

export interface ScheduleShift {
  id: string; templateId: string; location: string; date: string; start: string; end: string; headcount: number; role: string; slots: Slot[];
}
/** A site to plan at: its usual times (from the weekly templates), the busiest sites first. */
export interface SiteOption { name: string; times: Array<{ start: string; end: string }> }
export interface ScheduleData {
  today: string;
  /** Company time now, HH:MM. */
  clock: string;
  days: Array<{ date: string; look: DayLook; /** Name of the holiday or special day. */ mark: string; shifts: ScheduleShift[] }>;
  sites: SiteOption[];
}

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const weekday = (iso: string): number => new Date(`${iso}T00:00:00Z`).getUTCDay();
/** Weeks start on Sunday. Anything that is not a date gives the week of `today`. */
export function weekStart(date: string | undefined, today: string): string {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(date ?? '') && !Number.isNaN(Date.parse(`${date}T00:00:00Z`)) ? date! : today;
  return addDays(d, -weekday(d));
}

export function siteOptions(active: string[], templates: ShiftTemplate[], shifts: Pick<ShiftInstance, 'location'>[]): SiteOption[] {
  const uses = new Map<string, number>();
  for (const s of shifts) uses.set(s.location, (uses.get(s.location) ?? 0) + 1);
  const times = new Map<string, Map<string, number>>();
  for (const t of templates) {
    if (!t.active) continue;
    const m = times.get(t.location) ?? new Map<string, number>();
    for (const d of t.dayTimes) m.set(`${d.start}-${d.end}`, (m.get(`${d.start}-${d.end}`) ?? 0) + 1);
    times.set(t.location, m);
  }
  return active
    .map((name) => ({
      name,
      times: [...(times.get(name) ?? new Map<string, number>())].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 4)
        .map(([k]) => ({ start: k.slice(0, 5), end: k.slice(6) })).sort((a, b) => a.start.localeCompare(b.start)),
    }))
    .sort((a, b) => (uses.get(b.name) ?? 0) - (uses.get(a.name) ?? 0) || a.name.localeCompare(b.name, 'he'));
}

export async function loadSchedule(gw: SheetsGateway, tz: string, week?: string, now = Date.now()): Promise<ScheduleData> {
  const today = todayISO(tz, new Date(now));
  const from = weekStart(week, today), to = addDays(from, 6);
  const [instances, assignments, attendance, workers, places, templates, covers, special] = await Promise.all([
    listInstances(gw, { from, to }), listAssignments(gw), listAttendance(gw, { from, to }), listWorkers(gw), listPlaces(gw), listTemplates(gw),
    listCoverRequests(gw).catch(() => []), listHolidays(gw),
  ]);
  const slotsOf = slotMaker({ now, tz, assignments, attendance, workers, places, templates, covers });
  const marks = dayMarks(special, from, to);
  const role = new Map(templates.map((t) => [t.id, t.label]));
  const live = instances.filter((i) => i.status !== 'cancelled').sort((a, b) => a.start.localeCompare(b.start) || a.location.localeCompare(b.location, 'he'));
  return {
    today, clock: formatHmInTz(new Date(now).toISOString(), tz),
    days: Array.from({ length: 7 }, (_, n) => addDays(from, n)).map((date) => ({
      date, look: dayLook(date, marks), mark: marks[date]?.name ?? '',
      shifts: live.filter((i) => i.date === date).map((i) => ({
        id: i.id, templateId: i.templateId, location: i.location, date, start: i.start, end: i.end, headcount: i.headcount || 1, role: role.get(i.templateId) ?? '', slots: slotsOf(i),
      })),
    })),
    sites: siteOptions(places.filter((p) => p.active).map((p) => p.name), templates, live),
  };
}
