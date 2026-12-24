import type { SheetsGateway } from '@scourage/sheets-helper';
import { listAttendance } from './attendance.ts';
import { listPlaces } from './places.ts';
import { listAssignments } from './shift-assignments.ts';
import { cancelInstance, listInstances } from './shift-instances.ts';
import { listTemplates } from './shift-templates.ts';
import { localWallClockToUTC, todayISO } from '../time/dates.ts';

export type IdleReason = 'site closed' | 'template deleted' | 'template ended' | 'old time';
export interface IdleShift { id: string; location: string; date: string; start: string; end: string; reason: IdleReason }

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Coming shifts that nobody needs: no guard, no record, and nothing asks for them any more. Everything else is left out,
 * also a shift that is only open (it still needs a guard) and one whose time a manager changed by hand.
 */
export async function findIdleShifts(gw: SheetsGateway, tz: string, now = Date.now()): Promise<IdleShift[]> {
  const today = todayISO(tz, new Date(now));
  const [instances, assignments, attendance, templates, places] = await Promise.all([
    listInstances(gw, { from: today, to: '9999-12-31' }), listAssignments(gw), listAttendance(gw, { from: today }), listTemplates(gw), listPlaces(gw),
  ]);
  const inUse = new Set([...assignments.map((a) => a.instanceId), ...attendance.map((a) => a.instanceId)]);
  const templateById = new Map(templates.map((t) => [t.id, t]));
  const openPlaces = new Set(places.filter((p) => p.active).map((p) => p.name));
  const scheduled = instances.filter((i) => i.status === 'scheduled');
  const starts = new Set(scheduled.map((i) => `${i.templateId}|${i.date}|${i.start}`));

  const out: IdleShift[] = [];
  for (const i of scheduled) {
    if (inUse.has(i.id) || Date.parse(localWallClockToUTC(i.date, i.start, tz)) <= now) continue;
    const reason = ((): IdleReason | null => {
      if (!openPlaces.has(i.location)) return 'site closed';
      if (!i.templateId) return null; // a one-day shift someone made on purpose
      const t = templateById.get(i.templateId);
      if (!t || !t.active) return 'template deleted';
      if ((t.validFrom && i.date < t.validFrom) || (t.validTo && i.date > t.validTo)) return 'template ended';
      const slots = t.dayTimes.filter((d) => d.day === WD[new Date(`${i.date}T00:00:00Z`).getUTCDay()]);
      if (slots.some((s) => s.start === i.start)) return null;
      // Another time than the template's: a leftover only when the day's proper shift exists as well (or the day was dropped).
      return !slots.length || slots.some((s) => starts.has(`${t.id}|${i.date}|${s.start}`)) ? 'old time' : null;
    })();
    if (reason) out.push({ id: i.id, location: i.location, date: i.date, start: i.start, end: i.end, reason });
  }
  return out.sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
}

/** Cancels the chosen ones, after checking again that each is still idle. Returns how many. */
export async function cancelIdleShifts(gw: SheetsGateway, ids: string[], tz: string, now = Date.now()): Promise<number> {
  const want = new Set(ids);
  const idle = (await findIdleShifts(gw, tz, now)).filter((i) => want.has(i.id));
  for (const i of idle) await cancelInstance(gw, i.id);
  return idle.length;
}
