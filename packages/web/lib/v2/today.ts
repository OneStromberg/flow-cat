import type { SheetsGateway } from '@scourage/sheets-helper';
import {
  listAssignments, listAttendance, listCalls, listCoverRequests, listHelpRequests, listInstances, listLeave, listPlaces, listTemplates, listWorkers,
  localWallClockToUTC, normalizePhone, placeGraceMins, shiftEndMs, todayISO,
  type Attendance, type Call, type CoverRequest, type HelpRequest, type Leave, type Place, type ShiftAssignment, type ShiftInstance, type ShiftTemplate, type Worker,
} from '@scourage/worklog-core';
import { formatHmInTz } from '../format-time';

/** later/coming/late/on: this person covers a place. left/cant: they do not. overdue: never checked out. open: nobody. missed: over, no record. absent: over, they did not work it. */
export type SlotState = 'on' | 'late' | 'later' | 'coming' | 'open' | 'left' | 'cant' | 'overdue' | 'done' | 'missed' | 'absent';
export interface Person { phone: string; name: string }
export interface Slot {
  key: string; instanceId: string; date: string; start: string; end: string; location: string; role: string;
  person: Person | null; state: SlotState;
  /** Check-in or check-out time, for on / left / overdue. */
  time: string;
  /** Minutes late. */
  mins: number;
  /** For an open place: who left it empty, when somebody did. */
  because?: Slot;
}
export type QueueItem =
  | { kind: 'late'; slot: Slot; urgent: boolean; asked: boolean; said: { time: string; text: string; /** On the phone; otherwise minutes late, from the app. */ call: boolean } | null }
  | { kind: 'open'; slot: Slot; urgent: boolean; asked: boolean; because: Slot | null }
  | { kind: 'overdue'; slot: Slot }
  /** Asked for help from the app. `slot` is null for someone at work without a shift. */
  | { kind: 'help'; id: string; person: Person; slot: Slot | null; time: string; why: string; meters: string; problem: string }
  | { kind: 'leave'; id: string; person: Person; from: string; to: string; reason: string; shifts: number };

export interface TodayData {
  today: string;
  clock: string;
  counts: { on: number; late: number; open: number; later: number };
  queue: QueueItem[];
  sites: Array<{ name: string; slots: Slot[] }>;
}

export interface TodayInput {
  now: number; tz: string; instances: ShiftInstance[]; assignments: ShiftAssignment[]; attendance: Attendance[]; workers: Worker[];
  places: Place[]; templates: Pick<ShiftTemplate, 'id' | 'label'>[]; leaves: Leave[]; calls: Call[]; covers: CoverRequest[]; helps?: HelpRequest[];
}

const MIN = 60_000;
/** Same limits the current app uses for "left early" and "no check-out" alerts. */
const EDGE_MINS = 15;
/** Someone who took a shift that already started gets this long to arrive before they count as late. */
const COVER_TRAVEL_MINS = 60;
const URGENT_LATE_MINS = 15;
/** An older call for help is history. */
const HELP_HOURS = 2;

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

type SlotInput = Pick<TodayInput, 'now' | 'tz' | 'assignments' | 'attendance' | 'workers' | 'places' | 'templates' | 'covers'>;

const same = (a: string, b: string) => normalizePhone(a) === normalizePhone(b);

/** For one shift: everyone on it with their state, and an open place for each guard still missing. */
export function slotMaker({ now, tz, assignments, attendance, workers, places, templates, covers }: SlotInput): (i: ShiftInstance) => Slot[] {
  const names = new Map(workers.map((w) => [normalizePhone(w.phone), w.name]));
  const placeByName = new Map(places.map((p) => [p.name, p]));
  const roleOf = new Map(templates.map((x) => [x.id, x.label]));
  const byShift = new Map<string, ShiftAssignment[]>();
  for (const a of assignments) byShift.set(a.instanceId, [...(byShift.get(a.instanceId) ?? []), a]);

  return (i) => {
    const start = Date.parse(localWallClockToUTC(i.date, i.start, tz)), end = shiftEndMs(i.date, i.start, i.end, tz);
    const slot = (key: string, person: Person | null, state: SlotState, more: Partial<Slot> = {}): Slot => ({
      key: `${i.id}|${key}`, instanceId: i.id, date: i.date, start: i.start, end: i.end, location: i.location,
      role: roleOf.get(i.templateId) ?? '', person, state, time: '', mins: 0, ...more,
    });
    const slots = (byShift.get(i.id) ?? []).map((a): Slot => {
      const who = { phone: a.employeePhone, name: names.get(normalizePhone(a.employeePhone)) || a.employeePhone };
      const at = (state: SlotState, more?: Partial<Slot>) => slot(a.employeePhone, who, state, more);
      const mine = attendance.filter((x) => x.instanceId === i.id && same(x.employeePhone, a.employeePhone));
      const record = mine.find((x) => x.status === 'open') ?? mine.sort((x, y) => y.checkInAt.localeCompare(x.checkInAt))[0];
      if (record?.status === 'open') return at(now > end + EDGE_MINS * MIN ? 'overdue' : 'on', { time: formatHmInTz(record.checkInAt, tz) });
      if (record) {
        const early = now < end && Date.parse(record.checkOutAt) < end - EDGE_MINS * MIN;
        return at(early ? 'left' : 'done', { time: record.checkOutAt ? formatHmInTz(record.checkOutAt, tz) : '' });
      }
      if (a.confirmed === 'no') return at(now > end ? 'absent' : 'cant');
      if (now > end) return at('missed');
      if (now <= start + placeGraceMins(placeByName.get(i.location)) * MIN) return at('later');
      const cover = covers.find((c) => c.instanceId === i.id && c.status === 'filled' && same(c.filledBy, a.employeePhone));
      if (cover && now - Date.parse(cover.filledAt) < COVER_TRAVEL_MINS * MIN) return at('coming');
      return at('late', { mins: Math.floor((now - start) / MIN) });
    });
    if (now >= end) return slots;
    const gone = slots.filter((s) => s.state === 'left' || s.state === 'cant');
    const missing = Math.max(0, (Number(i.headcount) || 1) - (slots.length - gone.length));
    for (let n = 0; n < missing; n++) slots.push(slot(`open${n}`, null, 'open', gone[n] ? { because: gone[n] } : {}));
    return slots;
  };
}

/** Who is where right now, and what a manager has to decide. Pure, so every case can be tested. */
export function buildToday(input: TodayInput): TodayData {
  const { now, tz, instances, assignments, workers, leaves, calls, covers } = input;
  const helps = (input.helps ?? []).filter((h) => now - Date.parse(h.at) < HELP_HOURS * 60 * MIN);
  const today = todayISO(tz, new Date(now));
  const tomorrow = addDays(today, 1);
  const names = new Map(workers.map((w) => [normalizePhone(w.phone), w.name]));
  const person = (phone: string): Person => ({ phone, name: names.get(normalizePhone(phone)) || phone });
  const slotsOf = slotMaker(input);

  const counts = { on: 0, late: 0, open: 0, later: 0 };
  const queue: Array<QueueItem & { rank: number }> = [];
  const sites = new Map<string, Slot[]>();
  const asked = (id: string) => covers.some((c) => c.instanceId === id && c.status === 'open');
  const open = instances
    .filter((i) => i.status !== 'cancelled' && i.date <= tomorrow)
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start));

  for (const i of open) {
    const slots = slotsOf(i);
    const end = shiftEndMs(i.date, i.start, i.end, tz);
    // Yesterday matters only while its shift still runs or somebody forgot to check out.
    if (i.date < today && now > end && !slots.some((s) => s.state === 'overdue')) continue;
    const started = now >= Date.parse(localWallClockToUTC(i.date, i.start, tz));
    for (const slot of slots) {
      if (slot.state === 'open') queue.push({ kind: 'open', slot, urgent: started, asked: asked(i.id), because: slot.because ?? null, rank: started ? 0 : 3 });
    }
    for (const slot of slots) {
      // Someone standing at the gate who can't check in comes before everything else.
      const help = ['later', 'late', 'coming'].includes(slot.state) && helps.find((h) => h.kind !== 'late' && h.instanceId === i.id && same(h.phone, slot.person!.phone));
      if (help) {
        queue.push({ kind: 'help', id: help.id, person: slot.person!, slot, time: formatHmInTz(help.at, tz), why: help.kind, meters: help.meters, problem: help.problem, rank: -1 });
        continue;
      }
      if (slot.state === 'late') {
        const said = calls
          .filter((c) => !c.isSpam && c.workerPhone && same(c.workerPhone, slot.person!.phone) && todayISO(tz, new Date(c.createdAt)) === today)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
        const told = helps.find((h) => h.kind === 'late' && h.instanceId === i.id && same(h.phone, slot.person!.phone));
        const word = told && (!said || told.at > said.createdAt) ? { time: formatHmInTz(told.at, tz), text: told.problem, call: false } : said ? { time: formatHmInTz(said.createdAt, tz), text: said.summary, call: true } : null;
        queue.push({
          kind: 'late', slot, urgent: slot.mins > URGENT_LATE_MINS, asked: asked(i.id),
          said: word, rank: 1,
        });
      }
      if (slot.state === 'overdue') queue.push({ kind: 'overdue', slot, rank: 2 });
    }
    if (i.date === tomorrow) continue;

    for (const s of slots) {
      if (s.state === 'on') counts.on++;
      else if (s.state === 'late') counts.late++;
      else if (s.state === 'open') counts.open++;
      else if (s.state === 'later' || s.state === 'coming') counts.later++;
    }
    const shown = slots.filter((s) => !['done', 'missed', 'absent', 'left', 'cant'].includes(s.state));
    if (shown.length) sites.set(i.location, [...(sites.get(i.location) ?? []), ...shown]);
  }

  const working = new Set([...sites.values()].flat().map((s) => s.person && normalizePhone(s.person.phone)));
  for (const h of helps) {
    if (h.kind !== 'noshift' || working.has(h.phone) || helps.find((x) => x.kind === 'noshift' && x.phone === h.phone) !== h) continue;
    queue.push({ kind: 'help', id: h.id, person: person(h.phone), slot: null, time: formatHmInTz(h.at, tz), why: h.kind, meters: '', problem: '', rank: -1 });
  }

  for (const l of [...leaves].sort((a, b) => a.from.localeCompare(b.from))) {
    if (l.status !== 'pending' || l.to < today) continue;
    const mine = new Set(assignments.filter((a) => same(a.employeePhone, l.employeePhone)).map((a) => a.instanceId));
    const shifts = instances.filter((i) => i.status !== 'cancelled' && mine.has(i.id) && i.date >= today && i.date >= l.from && i.date <= l.to).length;
    queue.push({ kind: 'leave', id: l.id, person: person(l.employeePhone), from: l.from, to: l.to, reason: l.reason, shifts, rank: 4 });
  }

  return {
    today, clock: formatHmInTz(new Date(now).toISOString(), tz), counts,
    queue: queue.sort((a, b) => a.rank - b.rank).map(({ rank: _rank, ...q }) => q as QueueItem), // sort() keeps the time order inside a rank
    sites: [...sites].map(([name, slots]) => ({ name, slots })).sort((a, b) => a.name.localeCompare(b.name, 'he')),
  };
}

/** Leave can be asked for far ahead; the shift count only looks this far. */
const LEAVE_DAYS = 60;

export async function loadToday(gw: SheetsGateway, tz: string, now = Date.now()): Promise<TodayData> {
  const today = todayISO(tz, new Date(now));
  const leaves = await listLeave(gw, { status: 'pending' });
  const last = leaves.map((l) => (l.to < addDays(today, LEAVE_DAYS) ? l.to : addDays(today, LEAVE_DAYS))).sort().pop() ?? today;
  const [instances, assignments, attendance, workers, places, templates, calls, covers, helps] = await Promise.all([
    listInstances(gw, { from: addDays(today, -1), to: last > addDays(today, 1) ? last : addDays(today, 1) }),
    listAssignments(gw), listAttendance(gw, { from: addDays(today, -1), to: today }), listWorkers(gw), listPlaces(gw), listTemplates(gw),
    // Calls and covers are extras: a missing table must not take the page down.
    listCalls(gw).catch(() => []), listCoverRequests(gw).catch(() => []), listHelpRequests(gw, now - HELP_HOURS * 60 * MIN),
  ]);
  return buildToday({ now, tz, instances, assignments, attendance, workers, places, templates, leaves, calls, covers, helps });
}
