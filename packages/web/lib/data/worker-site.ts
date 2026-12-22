import type { SheetsGateway } from '@scourage/sheets-helper';
import {
  listInstances,
  listAssignments,
  listAttendance,
  listPlaces,
  listTemplates,
  todayISO,
  yesterdayISO,
  shiftEndMs,
  type SiteBriefing,
  type Worker,
} from '@scourage/worklog-core';
import { placeInfo, type PlaceInfo } from './place-info';
import { addDaysISO, DAYS_AHEAD } from './worker-checkin';

// Plain-Node testable: not imported from lib/sheets.ts, which is server-only.
const COMPANY_TZ = process.env.COMPANY_TIMEZONE ?? 'UTC';

export interface WorkerSite extends PlaceInfo {
  place: string;
  date: string;
  start: string;
  end: string;
  role: string;
  instructions: string;
  briefing: SiteBriefing | null;
}

/**
 * The site of one of the worker's own shifts, with its briefing. Null for anything the shift screen does not
 * show them: someone else's shift, a cancelled one, one that is over, or one further ahead than the list goes.
 */
export async function loadWorkerSite(gw: SheetsGateway, worker: Worker, instanceId: string): Promise<WorkerSite | null> {
  const today = todayISO(COMPANY_TZ);
  const [instances, assignments, places, templates] = await Promise.all([
    listInstances(gw, { from: yesterdayISO(COMPANY_TZ), to: addDaysISO(today, DAYS_AHEAD) }),
    listAssignments(gw, { employeePhone: worker.phone }),
    listPlaces(gw),
    listTemplates(gw),
  ]);
  const shift = instances.find((i) => i.id === instanceId);
  if (!shift || shift.status === 'cancelled' || !assignments.some((a) => a.instanceId === instanceId)) return null;
  // Yesterday's shift stays on the shift screen only while it runs or is still checked in.
  if (shift.date < today && Date.now() >= shiftEndMs(shift.date, shift.start, shift.end, COMPANY_TZ)) {
    const mine = await listAttendance(gw, { employeePhone: worker.phone });
    if (!mine.some((a) => a.instanceId === instanceId && a.status === 'open')) return null;
  }

  const place = places.find((p) => p.name === shift.location);
  const template = templates.find((tpl) => tpl.id === shift.templateId);
  return {
    place: shift.location,
    date: shift.date,
    start: shift.start,
    end: shift.end,
    role: template?.label ?? '',
    instructions: template?.instructions ?? '',
    ...placeInfo(place),
    briefing: place?.briefing ?? null,
  };
}
