import type { SheetsGateway } from '@scourage/sheets-helper';
import {
  listInstances,
  listAssignments,
  listPlaces,
  todayISO,
  yesterdayISO,
  shiftEndMs,
  wazeUrl,
  googleMapsUrl,
  type SiteBriefing,
  type Worker,
} from '@scourage/worklog-core';

// Plain-Node testable: not imported from lib/sheets.ts, which is server-only.
const COMPANY_TZ = process.env.COMPANY_TIMEZONE ?? 'UTC';

/** How far ahead a worker's shifts still bring their site's briefing into view. */
const DAYS_AHEAD = 30;

export interface BriefingSite {
  place: string;
  address: string;
  wazeUrl: string;
  mapsUrl: string;
  /** The worker's next shift at this site (a running one counts). */
  nextShift: { date: string; start: string; end: string } | null;
  briefing: SiteBriefing;
}

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The sites of the worker's current and upcoming shifts, the soonest first, each with its briefing. */
export async function loadWorkerBriefing(gw: SheetsGateway, worker: Worker): Promise<BriefingSite[]> {
  const today = todayISO(COMPANY_TZ);
  const [instances, assignments, places] = await Promise.all([
    listInstances(gw, { from: yesterdayISO(COMPANY_TZ), to: addDays(today, DAYS_AHEAD) }),
    listAssignments(gw, { employeePhone: worker.phone }),
    listPlaces(gw),
  ]);
  const mine = new Set(assignments.map((a) => a.instanceId));
  const now = Date.now();
  const placeByName = new Map(places.map((p) => [p.name, p]));

  const next = new Map<string, { date: string; start: string; end: string }>();
  for (const i of instances
    .filter((x) => mine.has(x.id) && x.status !== 'cancelled' && shiftEndMs(x.date, x.start, x.end, COMPANY_TZ) > now)
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))) {
    if (!next.has(i.location)) next.set(i.location, { date: i.date, start: i.start, end: i.end });
  }

  return [...next.entries()]
    .map(([name, nextShift]) => ({ name, nextShift, place: placeByName.get(name) }))
    .filter((x) => x.place)
    .map(({ name, nextShift, place }) => ({
      place: name,
      address: place!.address,
      wazeUrl: place!.lat && place!.lng ? wazeUrl(place!.lat, place!.lng) : '',
      mapsUrl: place!.lat && place!.lng ? googleMapsUrl(place!.lat, place!.lng, place!.placeId) : '',
      nextShift,
      briefing: place!.briefing,
    }))
    .sort((a, b) => (a.nextShift!.date + a.nextShift!.start).localeCompare(b.nextShift!.date + b.nextShift!.start));
}
