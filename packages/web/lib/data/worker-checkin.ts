import type { SheetsGateway } from '@scourage/sheets-helper';
import {
  listInstances,
  listAssignments,
  listAttendance,
  listTemplates,
  listPlaces,
  todayISO,
  yesterdayISO,
  shiftEndMs,
  placeGraceMins,
  localWallClockToUTC,
  wazeUrl,
  googleMapsUrl,
  type ShiftInstance,
  type Attendance,
  type Place,
  type Worker,
} from '@scourage/worklog-core';

// NOT imported from `lib/sheets.ts` on purpose — that module is marked
// `server-only`, which throws when loaded outside Next's server-component
// bundler (e.g. this file's own `node --test` unit test). Same constant,
// computed locally so `loadCheckinData` stays plain-Node testable.
const COMPANY_TZ = process.env.COMPANY_TIMEZONE ?? 'UTC';

export interface InstanceWithAttendance {
  instance: ShiftInstance;
  attendance: Attendance | null;
  role: string;
  instructions: string;
  address: string;
  contact: string;
  /** Who to contact at the place (shown on the "Tell / Call" buttons) and how to reach them. */
  contactName: string;
  contactPhone: string;
  /** Minutes before the start the worker should be at the place (0 = no requirement). */
  arriveEarlyMins: number;
  wazeUrl: string;
  mapsUrl: string;
  selfieStart: boolean;
  selfieEnd: boolean;
  /** Site centre + zone radius (null when the place has no coordinates). */
  site: { lat: number; lng: number; radiusM: number } | null;
  /** Scheduled start as ISO — paid time starts here even if the worker checks in earlier. */
  startAt: string;
  /** Scheduled end as ISO (night shifts end the next day). */
  endAt: string;
  /** Minutes after the start before it counts as late (place setting, default 10). */
  graceMins: number;
}

export interface CheckinData {
  items: InstanceWithAttendance[];
  /** Company-timezone "today" (server-computed) — the header date must not drift to the browser's local date. */
  today: string;
  /** Company timezone, so times show as the site's wall clock, not the phone's. */
  tz: string;
  /** The worker's next shift after today (within 30 days), so an empty day still says what's coming. */
  next: { date: string; start: string; end: string; location: string } | null;
  /** Older shifts still checked in (forgot to check out); only the manager can fix the hours. */
  stale: Array<{ instanceId: string; date: string; location: string; contactName?: string; contactPhone?: string }>;
  /** Number the "Call my manager" button dials (MANAGER_PHONE); '' hides the button. */
  managerPhone: string;
  /** Tomorrow's shifts with the worker's answer to "are you coming?" ('' = not answered). */
  /** A shift today still to do or checked in: the "tomorrow" card stays hidden (unless opened from the reminder). */
  currentShift?: boolean;
  tomorrow?: Array<{ instanceId: string; date: string; start: string; end: string; location: string; confirmed: '' | 'yes' | 'no' }>;
}

/**
 * Loads everything the Checkin screen's shift-list needs, pre-resolved to
 * plain JSON so the client only has to render — no Sheets/Firestore access
 * happens client-side. Does NOT touch the check-in/out action flow, which
 * stays client-side (geolocation + selfie capture + POST /api/checkin).
 */
export async function loadCheckinData(gw: SheetsGateway, worker: Worker): Promise<CheckinData> {
  const today = todayISO(COMPANY_TZ);
  const yesterday = yesterdayISO(COMPANY_TZ);

  // Load all today's instances, templates, places, and this worker's active assignments + attendance
  const [todayInstances, templates, places, workerAssignments, workerAttendance] = await Promise.all([
    listInstances(gw, { from: yesterday, to: addDaysISO(today, 30) }),
    listTemplates(gw),
    listPlaces(gw),
    listAssignments(gw, { employeePhone: worker.phone }),
    listAttendance(gw, { employeePhone: worker.phone }),
  ]);

  const templateMap = new Map(templates.map((tpl) => [tpl.id, tpl]));
  const placeByName = new Map(places.map((p) => [p.name, p]));

  // Filter instances assigned to this worker
  const assignedInstanceIds = new Set(workerAssignments.map((a) => a.instanceId));
  // Yesterday's shift stays on screen while it's still running (night shift past midnight)
  // or while the worker is still checked in to it.
  const nowMs = Date.now();
  const upcoming = todayInstances
    .filter((i) => assignedInstanceIds.has(i.id) && i.date > today && i.status !== 'cancelled')
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))[0];
  const assignedInstances = todayInstances.filter((i) =>
    i.date <= today &&
    assignedInstanceIds.has(i.id) && (
      i.date === today ||
      nowMs < shiftEndMs(i.date, i.start, i.end, COMPANY_TZ) ||
      workerAttendance.some((a) => a.instanceId === i.id && a.status === 'open')
    ));

  // Attach attendance + template + place info per instance
  const items: InstanceWithAttendance[] = assignedInstances.map((instance) => {
    // Find the most relevant attendance record: prefer open, then closed
    const records = workerAttendance.filter((a) => a.instanceId === instance.id);
    const openRecord = records.find((a) => a.status === 'open') ?? null;
    // Latest finished visit (older data may hold more than one per shift)
    const closedRecord = records
      .filter((a) => a.status === 'closed' || a.status === 'corrected')
      .sort((a, b) => b.checkInAt.localeCompare(a.checkInAt))[0] ?? null;
    const tpl = templateMap.get(instance.templateId);
    const place = placeByName.get(instance.location);
    return {
      instance,
      attendance: openRecord ?? closedRecord ?? null,
      role: tpl?.label ?? '',
      instructions: tpl?.instructions ?? '',
      address: place?.address ?? '',
      contact: place?.contact ?? '',
      contactName: place?.contactName ?? '',
      contactPhone: place?.contactPhone ?? '',
      arriveEarlyMins: Number(place?.arriveEarlyMins) > 0 ? Number(place?.arriveEarlyMins) : 0,
      wazeUrl: place ? wazeUrl(place.lat, place.lng) : '',
      mapsUrl: place ? googleMapsUrl(place.lat, place.lng, place.placeId) : '',
      selfieStart: tpl?.selfieStart ?? false,
      selfieEnd: tpl?.selfieEnd ?? false,
      graceMins: placeGraceMins(place),
      endAt: new Date(shiftEndMs(instance.date, instance.start, instance.end, COMPANY_TZ)).toISOString(),
      startAt: localWallClockToUTC(instance.date, instance.start, COMPANY_TZ),
      site: place && Number.isFinite(Number(place.lat)) && Number.isFinite(Number(place.lng)) && place.lat && place.lng
        ? { lat: Number(place.lat), lng: Number(place.lng), radiusM: Number(place.geofenceRadiusM) || 100 }
        : null,
    };
  });

  // Sort: currently-open shift first, then by nearest upcoming start relative to now.
  const now = Date.now();
  // Done = finished, cancelled, or already over without a check-in.
  const isDone = (item: InstanceWithAttendance) => (item.attendance ? item.attendance.status !== 'open' : item.instance.status === 'cancelled' || now > Date.parse(item.endAt));
  const withStartMs = items.map((item) => {
    const startMs = Date.parse(localWallClockToUTC(item.instance.date, item.instance.start, COMPANY_TZ));
    return { item, startMs: Number.isFinite(startMs) ? startMs : Number.POSITIVE_INFINITY };
  });
  withStartMs.sort((a, b) => {
    const aOpen = a.item.attendance?.status === 'open';
    const bOpen = b.item.attendance?.status === 'open';
    if (aOpen !== bOpen) return aOpen ? -1 : 1;
    // Finished shifts go to the bottom; the one still to do is the big card.
    const aDone = isDone(a.item);
    const bDone = isDone(b.item);
    if (aDone !== bDone) return aDone ? 1 : -1;
    return Math.abs(a.startMs - now) - Math.abs(b.startMs - now);
  });
  items.length = 0;
  items.push(...withStartMs.map(({ item }) => item));

  return {
    items,
    today,
    tz: COMPANY_TZ,
    currentShift: items.some((i) => !isDone(i)),
    stale: await staleOpen(gw, workerAttendance, new Set(items.map((i) => i.instance.id)), placeByName),
    next: upcoming ? { date: upcoming.date, start: upcoming.start, end: upcoming.end, location: upcoming.location } : null,
    managerPhone: (process.env.MANAGER_PHONE ?? '').replace(/[^\d+]/g, ''),
    tomorrow: todayInstances
      .filter((i) => i.date === addDaysISO(today, 1) && assignedInstanceIds.has(i.id) && i.status !== 'cancelled')
      .sort((a, b) => a.start.localeCompare(b.start))
      .map((i) => ({
        instanceId: i.id, date: i.date, start: i.start, end: i.end, location: i.location,
        confirmed: workerAssignments.find((a) => a.instanceId === i.id)?.confirmed ?? '',
      })),
  };
}

export function addDaysISO(iso: string, n: number): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

async function staleOpen(gw: SheetsGateway, attendance: Attendance[], onScreen: Set<string>, placeByName: Map<string, Place>): Promise<CheckinData['stale']> {
  const open = attendance.filter((a) => a.status === 'open' && !onScreen.has(a.instanceId));
  if (!open.length) return [];
  const dates = open.map((a) => a.date).filter(Boolean).sort();
  const instances = dates.length ? await listInstances(gw, { from: dates[0], to: dates[dates.length - 1] }) : [];
  const where = new Map(instances.map((i) => [i.id, i.location]));
  return open
    .map((a) => {
      const location = where.get(a.instanceId) ?? '';
      const place = placeByName.get(location);
      return {
        instanceId: a.instanceId, date: a.date, location,
        ...(place?.contactName || place?.contactPhone ? { contactName: place.contactName, contactPhone: place.contactPhone } : {}),
      };
    })
    .sort((a, b) => b.date.localeCompare(a.date));
}
