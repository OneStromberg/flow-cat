import type { CheckinData, InstanceWithAttendance, UpcomingShift } from '../data/worker-checkin';

/** What the phone knows about where it is. `ask` = not allowed or refused yet: wait for a tap. */
export type Loc =
  | { kind: 'ask' | 'checking' | 'denied' | 'nosignal' }
  | { kind: 'fix'; lat: number; lng: number; at: number };

export type Where = 'here' | 'far' | 'ask' | 'checking' | 'denied' | 'nosignal';

/** The one thing the guard's Shift screen is about right now. */
export type GuardView =
  | { kind: 'off'; next: UpcomingShift | null }
  | { kind: 'todo'; item: InstanceWithAttendance; where: Where; meters: number | null; startsInMins: number; soon: boolean }
  | { kind: 'on'; item: InstanceWithAttendance; leftMins: number; progress: number }
  | { kind: 'done' | 'missed' | 'cancelled'; item: InstanceWithAttendance; next: UpcomingShift | null };

const MIN = 60_000;
/** Without a rule of its own, a site expects people this long before the start. */
const ARRIVE_MINS = 15;

/** Straight-line distance in metres. The server makes the real zone decision. */
export function metersBetween(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = Math.PI / 180;
  const a = Math.sin(((lat2 - lat1) * rad) / 2) ** 2
    + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(((lng2 - lng1) * rad) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.sqrt(a));
}

/** `data.items` comes sorted: the open shift first, then the one to do, finished ones last. */
export function guardView(data: CheckinData, now: number, loc: Loc): GuardView {
  const next = data.upcoming[0] ?? null;
  const item = data.items[0];
  if (!item) return { kind: 'off', next };

  const start = Date.parse(item.startAt);
  const end = Date.parse(item.endAt);
  if (item.attendance?.status === 'open') {
    const from = Math.max(now, start);
    return {
      kind: 'on', item,
      leftMins: Math.round((end - from) / MIN),
      progress: Math.min(1, Math.max(0, (now - start) / (end - start))),
    };
  }
  if (item.attendance) return { kind: 'done', item, next };
  if (item.instance.status === 'cancelled') return { kind: 'cancelled', item, next };
  if (now > end) return { kind: 'missed', item, next };

  const meters = loc.kind === 'fix' && item.site ? metersBetween(loc.lat, loc.lng, item.site.lat, item.site.lng) : null;
  const where: Where = loc.kind !== 'fix' ? loc.kind : meters === null || meters <= item.site!.radiusM ? 'here' : 'far';
  return {
    kind: 'todo', item, where, meters,
    startsInMins: Math.ceil((start - now) / MIN),
    soon: now >= start - Math.max(item.arriveEarlyMins, ARRIVE_MINS) * MIN,
  };
}
