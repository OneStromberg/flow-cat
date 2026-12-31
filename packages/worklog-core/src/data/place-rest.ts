import { localWallClockToUTC, todayISO } from '../time/dates.ts';

/**
 * Premium-pay hours of one place: the weekly rest (Shabbat) and any single days (a holiday that is not on the
 * religious calendar, an election day…). Every place has its own setting with a box for each of the two; hours whose
 * box is off are regular hours, and both start off. Stored as JSON in one Places column.
 *
 *   weekly → "Fri 16:00" to "Sun 04:00" (company wall-clock time; repeats every week)
 *   a day  → "2026-12-25 16:00" to "2026-12-26 20:00" (entered by hand)
 * Hours inside a window are paid at the window's coefficient (1.5 = 150%).
 */
export interface RestDay {
  label: string;
  /** "YYYY-MM-DD HH:MM" */
  start: string;
  end: string;
  multiplier: number;
}

export interface PlaceRest {
  /** "Count Shabbat hours": the weekly window. */
  shabbat: boolean;
  /** "Count holiday hours": the days below. */
  holidays: boolean;
  weeklyStart: string;
  weeklyEnd: string;
  /** What workers are paid in the windows (1.5 = 150%). */
  multiplier: number;
  /** What the client is billed in the windows (1 = the client does not pay the premium). Used by the Summary table only. */
  billingMultiplier: number;
  days: RestDay[];
}

export type RestKind = 'weekly' | 'holiday';
export interface Interval { kind: RestKind; start: number; end: number; multiplier: number }

export const MIN_REST_MULTIPLIER = 1.5;
export const MAX_REST_MULTIPLIER = 2;
/** The client's coefficient runs from 100% (the premium is not billed) to 200%. */
export const MIN_BILLING_MULTIPLIER = 1;
export const MAX_BILLING_MULTIPLIER = 2;
export const MAX_REST_DAYS = 100;
const MAX_LABEL = 80;
const MAX_CELL = 45000; // a sheet cell holds 50,000 characters

/** What the form starts from when a box is first ticked: a place's own setting is always entered by an admin. */
export const DEFAULT_REST: PlaceRest = { shabbat: false, holidays: false, weeklyStart: 'Fri 16:00', weeklyEnd: 'Sun 04:00', multiplier: 1.5, billingMultiplier: 1, days: [] };

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function parseWeeklyTime(s: string): { dow: number; hhmm: string } | null {
  const m = /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)\s+([01]?\d|2[0-3]):([0-5]\d)$/.exec((s ?? '').trim());
  if (!m) return null;
  return { dow: WEEKDAYS.indexOf(m[1]), hhmm: `${m[2].padStart(2, '0')}:${m[3]}` };
}

export function parseLocalDateTime(s: string): { date: string; hhmm: string } | null {
  const m = /^(\d{4}-\d{2}-\d{2})[ T]([01]\d|2[0-3]):([0-5]\d)$/.exec((s ?? '').trim());
  if (!m || Number.isNaN(Date.parse(`${m[1]}T00:00:00Z`))) return null;
  return { date: m[1], hhmm: `${m[2]}:${m[3]}` };
}

const normWeekly = (s: string): string | null => {
  const p = parseWeeklyTime(s);
  return p ? `${WEEKDAYS[p.dow]} ${p.hhmm}` : null;
};
const normDateTime = (s: string): string | null => {
  const p = parseLocalDateTime(s);
  return p ? `${p.date} ${p.hhmm}` : null;
};
const validMultiplier = (n: number) => Number.isFinite(n) && n >= MIN_REST_MULTIPLIER - 1e-9 && n <= MAX_REST_MULTIPLIER + 1e-9;
const validBilling = (n: number) => Number.isFinite(n) && n >= MIN_BILLING_MULTIPLIER - 1e-9 && n <= MAX_BILLING_MULTIPLIER + 1e-9;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** The two boxes. A setting saved (or a page opened) while there was one box for both has only `enabled`: it counts for both. */
const boxes = (o: Record<string, unknown>) => {
  const box = (v: unknown) => (typeof v === 'boolean' ? v : o.enabled === true);
  return { shabbat: box(o.shabbat), holidays: box(o.holidays) };
};

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** Reads the stored JSON; anything unreadable counts as "not counted". Invalid parts fall back to the starting values. */
export function parseRest(json: string | undefined | null): PlaceRest {
  if (!json || !json.trim()) return { ...DEFAULT_REST, days: [] };
  try {
    const o = JSON.parse(json) as Record<string, unknown>;
    const mult = Number(o.multiplier);
    const billing = Number(o.billingMultiplier);
    const days: RestDay[] = [];
    if (Array.isArray(o.days)) {
      for (const d of o.days.slice(0, MAX_REST_DAYS)) {
        const x = (d ?? {}) as Record<string, unknown>;
        const start = normDateTime(str(x.start, 20));
        const end = normDateTime(str(x.end, 20));
        const m = Number(x.multiplier);
        if (!start || !end || end <= start || !validMultiplier(m)) continue;
        days.push({ label: str(x.label, MAX_LABEL), start, end, multiplier: r3(m) });
      }
    }
    days.sort((a, b) => a.start.localeCompare(b.start));
    return {
      ...boxes(o),
      weeklyStart: normWeekly(str(o.weeklyStart, 20)) ?? DEFAULT_REST.weeklyStart,
      weeklyEnd: normWeekly(str(o.weeklyEnd, 20)) ?? DEFAULT_REST.weeklyEnd,
      multiplier: validMultiplier(mult) ? r3(mult) : DEFAULT_REST.multiplier,
      // Settings saved before the client's coefficient existed bill the premium at 100%.
      billingMultiplier: o.billingMultiplier !== undefined && validBilling(billing) ? r3(billing) : DEFAULT_REST.billingMultiplier,
      days,
    };
  } catch {
    return { ...DEFAULT_REST, days: [] };
  }
}

/**
 * JSON for the sheet cell; '' while the place has never had a setting. The old single box goes with it, so that the
 * version before the two boxes still counts such a place if the app is ever rolled back.
 */
export function serializeRest(r: PlaceRest): string {
  const untouched = !r.shabbat && !r.holidays && r.days.length === 0 && r.weeklyStart === DEFAULT_REST.weeklyStart
    && r.weeklyEnd === DEFAULT_REST.weeklyEnd && r.multiplier === DEFAULT_REST.multiplier && r.billingMultiplier === DEFAULT_REST.billingMultiplier;
  return untouched ? '' : JSON.stringify({ enabled: r.shabbat || r.holidays, ...r });
}

/** Checks an admin's submission and returns the clean setting, or the field errors. */
export function validateRest(input: unknown): { ok: true; value: PlaceRest } | { ok: false; errors: Record<string, string> } {
  const o = (input ?? {}) as Record<string, unknown>;
  const errors: Record<string, string> = {};
  const range = `Enter a coefficient from ${MIN_REST_MULTIPLIER * 100}% to ${MAX_REST_MULTIPLIER * 100}%`;

  const weeklyStart = normWeekly(str(o.weeklyStart, 20));
  const weeklyEnd = normWeekly(str(o.weeklyEnd, 20));
  if (!weeklyStart) errors.restWeeklyStart = 'Pick a weekday and a time, like Fri 16:00';
  if (!weeklyEnd) errors.restWeeklyEnd = 'Pick a weekday and a time, like Sun 04:00';
  if (weeklyStart && weeklyEnd && weeklyStart === weeklyEnd) errors.restWeeklyEnd = 'The end must differ from the start';

  const multiplier = Number(o.multiplier);
  if (!validMultiplier(multiplier)) errors.restMultiplier = range;
  // Left out = the client does not pay the premium (100%).
  const billingMultiplier = o.billingMultiplier === undefined ? DEFAULT_REST.billingMultiplier : Number(o.billingMultiplier);
  if (!validBilling(billingMultiplier)) errors.restBillingMultiplier = `Enter a coefficient from ${MIN_BILLING_MULTIPLIER * 100}% to ${MAX_BILLING_MULTIPLIER * 100}%`;

  const rawDays = Array.isArray(o.days) ? o.days : [];
  if (rawDays.length > MAX_REST_DAYS) errors.restDays = `At most ${MAX_REST_DAYS} special days`;
  const days: RestDay[] = [];
  rawDays.slice(0, MAX_REST_DAYS).forEach((d, i) => {
    const x = (d ?? {}) as Record<string, unknown>;
    const n = i + 1;
    const start = normDateTime(str(x.start, 20));
    const end = normDateTime(str(x.end, 20));
    const m = Number(x.multiplier);
    if (!start || !end) errors.restDays = `Special day ${n}: enter the start and the end (date and time)`;
    else if (end <= start) errors.restDays = `Special day ${n}: the end must be after the start`;
    else if (!validMultiplier(m)) errors.restDays = `Special day ${n}: ${range.charAt(0).toLowerCase()}${range.slice(1)}`;
    else if (typeof x.label === 'string' && x.label.trim().length > MAX_LABEL) errors.restDays = `Special day ${n}: keep the name under ${MAX_LABEL} characters`;
    else days.push({ label: str(x.label, MAX_LABEL), start, end, multiplier: r3(m) });
  });
  days.sort((a, b) => a.start.localeCompare(b.start));

  if (Object.keys(errors).length) return { ok: false, errors };
  const value: PlaceRest = {
    ...boxes(o), weeklyStart: weeklyStart!, weeklyEnd: weeklyEnd!, multiplier: r3(multiplier), billingMultiplier: r3(billingMultiplier), days,
  };
  if (serializeRest(value).length > MAX_CELL) return { ok: false, errors: { restDays: 'The setting is too long' } };
  return { ok: true, value };
}

function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function dowOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** The concrete intervals (epoch ms) of a place's premium hours that touch [fromMs, toMs]: special days and the weekly rest, each while its box is on. */
export function placeRestIntervals(rest: PlaceRest | undefined, fromMs: number, toMs: number, tz: string): Interval[] {
  if (!rest) return [];
  const out: Interval[] = [];

  for (const d of rest.holidays ? rest.days : []) {
    const s = parseLocalDateTime(d.start);
    const e = parseLocalDateTime(d.end);
    if (!s || !e) continue;
    const start = Date.parse(localWallClockToUTC(s.date, s.hhmm, tz));
    const end = Date.parse(localWallClockToUTC(e.date, e.hhmm, tz));
    if (Number.isFinite(start) && Number.isFinite(end) && end > start && end > fromMs && start < toMs) {
      out.push({ kind: 'holiday', start, end, multiplier: d.multiplier });
    }
  }

  const s = parseWeeklyTime(rest.weeklyStart);
  const e = parseWeeklyTime(rest.weeklyEnd);
  if (!rest.shabbat || !s || !e) return out;
  let delta = (e.dow - s.dow + 7) % 7;
  if (delta === 0 && e.hhmm <= s.hhmm) delta = 7;
  // A weekly window that began up to a week before the range may still be running into it.
  const first = addDays(todayISO(tz, new Date(fromMs)), -8);
  const last = addDays(todayISO(tz, new Date(toMs)), 1);
  for (let d = first; d <= last; d = addDays(d, 1)) {
    if (dowOf(d) !== s.dow) continue;
    const start = Date.parse(localWallClockToUTC(d, s.hhmm, tz));
    const end = Date.parse(localWallClockToUTC(addDays(d, delta), e.hhmm, tz));
    if (end > fromMs && start < toMs) out.push({ kind: 'weekly', start, end, multiplier: rest.multiplier });
  }
  return out;
}
