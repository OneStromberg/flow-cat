import type { SheetsGateway } from '@scourage/sheets-helper';
import { distanceMeters, withinGeofence, type Attendance } from './attendance.ts';
import type { Place } from './places.ts';
import type { ShiftInstance } from './shift-instances.ts';
import { normalizePhone } from './phone.ts';
import { localWallClockToUTC } from '../time/dates.ts';

// normalize only when the value looks like a phone (i.e. is entirely digits); pass
// alphanumeric test IDs like "p1" through unchanged (they'd otherwise collapse to "1").
function njoin(phone: string): string {
  return /^\d+$/.test(phone) ? normalizePhone(phone) : phone;
}

type Range = { from: string; to: string };

// Round to 2 decimals to eliminate floating point noise (e.g., 0.1 + 0.2 → 0.3, not 0.30000000000000004)
const r2 = (n: number) => Math.round(n * 100) / 100;

function inRange(date: string, r: Range): boolean {
  return date >= r.from && date <= r.to;
}

function isClosed(att: Attendance): boolean {
  return att.status === 'closed' || att.status === 'corrected';
}

export function hoursByEmployee(att: Attendance[], range: Range): { employeePhone: string; hours: number }[] {
  const map = new Map<string, number>();
  for (const a of att) {
    if (!isClosed(a) || !inRange(a.date, range)) continue;
    map.set(a.employeePhone, (map.get(a.employeePhone) ?? 0) + (Number(a.hours) || 0));
  }
  return [...map.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([employeePhone, hours]) => ({ employeePhone, hours }));
}

export function hoursByLocation(
  att: Attendance[],
  instLocById: Map<string, string>,
  range: Range,
): { location: string; hours: number }[] {
  const map = new Map<string, number>();
  for (const a of att) {
    if (!isClosed(a) || !inRange(a.date, range)) continue;
    const location = instLocById.get(a.instanceId) ?? '—';
    map.set(location, (map.get(location) ?? 0) + (Number(a.hours) || 0));
  }
  return [...map.entries()].map(([location, hours]) => ({ location, hours }));
}

/**
 * Was this check-in/out recorded outside the place's zone? The saved flag is also "no" when there was nothing to
 * measure (a manager typed the record, or the place had no coordinates), so the recorded position has to confirm it.
 */
function outsideZone(inGeofence: boolean, lat: string, lng: string, place: Place | undefined): boolean {
  if (inGeofence || !lat || !lng || !place?.lat || !place.lng) return false;
  const distance = distanceMeters(Number(lat), Number(lng), Number(place.lat), Number(place.lng));
  return Number.isFinite(distance) && !withinGeofence(distance, Number(place.geofenceRadiusM) || 100);
}

/** Closed visits that need a look: checked in or out outside the zone, or more than 15 minutes late (company time, `tz`). */
export function attendanceExceptions(
  att: Attendance[],
  instById: Map<string, ShiftInstance>,
  places: Place[],
  range: Range,
  tz: string,
): { employeePhone: string; date: string; location: string; kind: 'late' | 'out_of_zone' }[] {
  const results: { employeePhone: string; date: string; location: string; kind: 'late' | 'out_of_zone' }[] = [];
  const placeByName = new Map(places.map((p) => [p.name, p]));
  for (const a of att) {
    if (!isClosed(a) || !inRange(a.date, range)) continue;
    const inst = instById.get(a.instanceId);
    const location = inst?.location ?? '—';
    const place = placeByName.get(location);
    if (outsideZone(a.checkInInGeofence, a.checkInLat, a.checkInLng, place) || outsideZone(a.checkOutInGeofence, a.checkOutLat, a.checkOutLng, place)) {
      results.push({ employeePhone: a.employeePhone, date: a.date, location, kind: 'out_of_zone' });
    }
    if (inst && Date.parse(a.checkInAt) > Date.parse(localWallClockToUTC(inst.date, inst.start, tz)) + 15 * 60000) {
      results.push({ employeePhone: a.employeePhone, date: a.date, location, kind: 'late' });
    }
  }
  return results;
}

function matchesAny(value: string, f?: string | string[]): boolean {
  if (f === undefined) return true;
  const arr = Array.isArray(f) ? f : [f];
  if (arr.length === 0) return true;
  return arr.includes(value);
}

export function filterAttendanceForReport(
  att: Attendance[],
  instLocById: Map<string, string>,
  f: { location?: string | string[]; employeePhone?: string | string[] },
): Attendance[] {
  const empSet = f.employeePhone === undefined
    ? undefined
    : (Array.isArray(f.employeePhone) ? f.employeePhone : [f.employeePhone]).map(njoin);
  return att.filter((a) =>
    matchesAny(instLocById.get(a.instanceId) ?? '', f.location) &&
    (empSet === undefined || empSet.length === 0 || empSet.includes(njoin(a.employeePhone))));
}

export type ReportRange = { from: string; to: string };
export type ReportSheet = { name: string; title: string; header: string[]; rows: string[][] };

const OBJECT_HEADER = ['Date', 'Name', 'Start time', 'End time', 'Total'];
const PERSON_HEADER = ['Date', 'Place', 'Start time', 'End time', 'Total'];

// blank the date cell on all but the first row of each date (rows must be date-sorted first)
function blankRepeatDates(rows: string[][]): string[][] {
  let prev = '';
  return rows.map((r) => {
    const out = r[0] === prev ? ['', ...r.slice(1)] : r;
    prev = r[0];
    return out;
  });
}

export function reportByObject(
  att: Attendance[], instById: Map<string, ShiftInstance>, nameByPhone: Map<string, string>, range: ReportRange,
): ReportSheet[] {
  const byLoc = new Map<string, { rows: string[][]; totals: Map<string, number>; grand: number }>();
  for (const a of att) {
    if (!isClosed(a) || !inRange(a.date, range)) continue;
    const inst = instById.get(a.instanceId);
    const location = inst?.location ?? '—';
    const name = nameByPhone.get(njoin(a.employeePhone)) ?? a.employeePhone;
    const hours = Number(a.hours) || 0;
    if (!byLoc.has(location)) byLoc.set(location, { rows: [], totals: new Map(), grand: 0 });
    const g = byLoc.get(location)!;
    g.rows.push([a.date, name, inst?.start ?? '', inst?.end ?? '', String(hours)]);
    g.totals.set(name, (g.totals.get(name) ?? 0) + hours);
    g.grand += hours;
  }
  return [...byLoc.entries()].map(([location, g]) => {
    const body = blankRepeatDates(g.rows.sort((x, y) => x[0].localeCompare(y[0])));
    const totalsBlock = [...g.totals.entries()].map(([name, hours]) => [name, String(r2(hours)), '', '', '']);
    return {
      name: location, title: location, header: OBJECT_HEADER,
      rows: [...body, ...totalsBlock, ['Total', String(r2(g.grand)), '', '', '']],
    };
  });
}

export function reportByPerson(
  att: Attendance[], instById: Map<string, ShiftInstance>, nameByPhone: Map<string, string>, range: ReportRange,
): ReportSheet[] {
  const byPhone = new Map<string, { rows: string[][]; totals: Map<string, number>; grand: number }>();
  for (const a of att) {
    if (!isClosed(a) || !inRange(a.date, range)) continue;
    const inst = instById.get(a.instanceId);
    const location = inst?.location ?? '—';
    const hours = Number(a.hours) || 0;
    const nphone = njoin(a.employeePhone);
    if (!byPhone.has(nphone)) byPhone.set(nphone, { rows: [], totals: new Map(), grand: 0 });
    const g = byPhone.get(nphone)!;
    g.rows.push([a.date, location, inst?.start ?? '', inst?.end ?? '', String(hours)]);
    g.totals.set(location, (g.totals.get(location) ?? 0) + hours);
    g.grand += hours;
  }
  return [...byPhone.entries()].map(([phone, g]) => {
    const name = nameByPhone.get(phone) ?? phone;
    const body = blankRepeatDates(g.rows.sort((x, y) => x[0].localeCompare(y[0])));
    const totalsBlock = [...g.totals.entries()].map(([loc, hours]) => [loc, String(r2(hours)), '', '', '']);
    return {
      name, title: name, header: PERSON_HEADER,
      rows: [...body, ...totalsBlock, ['Total', String(r2(g.grand)), '', '', '']],
    };
  });
}

/**
 * Saves a table to its tab and returns the name of the tab. A tab saved with other columns is left alone, because its
 * rows would end up under the wrong headings: the table goes to "<tab> (2)" and so on.
 */
export async function writeReportTab(
  gateway: SheetsGateway,
  tab: string,
  header: string[],
  rows: string[][],
): Promise<string> {
  let name = tab;
  for (let n = 2; ; n++) {
    const saved = (await gateway.readTab(name))[0];
    if (!saved?.length || saved.join('\t') === header.join('\t')) break;
    name = `${tab} (${n})`;
  }
  await gateway.writeHeaderRow(name, header);
  for (const r of rows) await gateway.appendRow(name, r);
  return name;
}
