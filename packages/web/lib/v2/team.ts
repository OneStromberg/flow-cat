import type { SheetsGateway } from '@scourage/sheets-helper';
import {
  buildReportShifts, hasHistory, listAssignments, listAttendance, listCoverRequests, listInstances, listPlaces, listRecurring, listTemplates, listWorkers, normalizePhone, shiftEndMs, todayISO,
} from '@scourage/worklog-core';
import { addDays } from './schedule';
import { slotMaker, type Slot, type SlotState } from './today';

export interface TeamPerson { phone: string; name: string; role: string; hours: number; /** Got an invitation and has not finished signing up. */ invited: boolean; today: { state: SlotState; location: string; start: string; time: string } | null }
export interface TeamSite { name: string; address: string; contactName: string; contactPhone: string; shifts: number; open: number; late: number }
export interface TeamData { today: string; people: TeamPerson[]; archived: Array<{ phone: string; name: string }>; sites: TeamSite[] }

export async function loadTeam(gw: SheetsGateway, tz: string, now = Date.now()): Promise<TeamData> {
  const today = todayISO(tz, new Date(now)), from = `${today.slice(0, 7)}-01`;
  const [workers, places, templates, instances, assignments, attendance, covers] = await Promise.all([
    listWorkers(gw), listPlaces(gw), listTemplates(gw), listInstances(gw, { from, to: today }), listAssignments(gw), listAttendance(gw, { from, to: today }), listCoverRequests(gw).catch(() => []),
  ]);
  const slotsOf = slotMaker({ now, tz, assignments, attendance, workers, places, templates, covers });
  const slots = instances.filter((i) => i.date === today && i.status !== 'cancelled').flatMap(slotsOf);
  const hours = new Map<string, number>();
  for (const s of buildReportShifts({ attendance, instancesById: new Map(instances.map((i) => [i.id, i])), places, workers, range: { from, to: today }, tz })) {
    hours.set(s.workerPhone, (hours.get(s.workerPhone) ?? 0) + s.hoursExact);
  }
  // With two shifts today, the one that says most: on site or late before one that is over.
  const order: SlotState[] = ['late', 'on', 'overdue', 'coming', 'later', 'left', 'cant', 'missed', 'absent', 'done', 'open'];
  const todayOf = (phone: string): TeamPerson['today'] => {
    const mine = slots.filter((s) => s.person && normalizePhone(s.person.phone) === phone).sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state))[0];
    return mine ? { state: mine.state, location: mine.location, start: mine.start, time: mine.time } : null;
  };
  const count = (site: string, state: Slot['state']) => slots.filter((s) => s.location === site && s.state === state).length;
  return {
    today,
    people: workers.filter((w) => w.active).map((w) => ({ phone: w.phone, name: w.name || w.phone, role: w.role ?? 'worker', invited: !!w.onboarding, hours: Math.round((hours.get(w.phone) ?? 0) * 10) / 10, today: todayOf(w.phone) })),
    archived: workers.filter((w) => !w.active).map((w) => ({ phone: w.phone, name: w.name || w.phone })),
    sites: places.filter((p) => p.active).map((p) => ({
      name: p.name, address: p.address, contactName: p.contactName, contactPhone: p.contactPhone,
      shifts: new Set(slots.filter((s) => s.location === p.name).map((s) => s.instanceId)).size, open: count(p.name, 'open'), late: count(p.name, 'late'),
    })),
  };
}

export interface PersonDetail {
  coming: Array<{ id: string; date: string; location: string; start: string; end: string }>;
  comingTotal: number; templates: number; history: boolean; approvedUntil: string; telegram: boolean; lastSeen: string; places: string[];
}

export async function loadPerson(gw: SheetsGateway, phone: string, tz: string, now = Date.now()): Promise<PersonDetail | null> {
  const p = normalizePhone(phone), today = todayISO(tz, new Date(now));
  const w = (await listWorkers(gw)).find((x) => x.phone === p);
  if (!w) return null;
  const [assignments, instances, regular, history, done] = await Promise.all([
    listAssignments(gw), listInstances(gw, { from: addDays(today, -1), to: '9999-12-31' }), listRecurring(gw), hasHistory(gw, p), listAttendance(gw, { employeePhone: p }),
  ]);
  const mine = new Set(assignments.filter((a) => normalizePhone(a.employeePhone) === p).map((a) => a.instanceId));
  const recorded = new Set(done.map((a) => a.instanceId));
  const coming = instances.filter((i) => mine.has(i.id) && i.status !== 'cancelled' && !recorded.has(i.id) && shiftEndMs(i.date, i.start, i.end, tz) > now)
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));
  return {
    coming: coming.slice(0, 7).map((i) => ({ id: i.id, date: i.date, location: i.location, start: i.start, end: i.end })), comingTotal: coming.length,
    templates: new Set(regular.filter((r) => r.active && normalizePhone(r.employeePhone) === p).map((r) => r.templateId)).size,
    history, approvedUntil: w.hoursApprovedUntil ?? '', telegram: !!(w.telegramChatId ?? '').trim(), lastSeen: (w.lastSeen ?? '').slice(0, 10), places: w.places,
  };
}
