import { objectToRow, rowsToObjects, type SheetsGateway } from '@scourage/sheets-helper';
import { localWallClockToUTC, todayISO } from '../time/dates.ts';

/**
 * Premium-pay windows: the weekly rest (Shabbat) and holidays. Hours worked inside them are reported apart
 * from regular hours and can carry a higher pay multiplier.
 *
 * Stored in the `RestWindows` tab, one row per window:
 *   weekly  → start "Fri 16:00", end "Sun 04:00" (company wall-clock time; repeats every week)
 *   holiday → start "2026-12-25 16:00", end "2026-12-26 20:00" (entered by hand)
 */
export type RestWindowKind = 'weekly' | 'holiday';

export interface RestWindow {
  id: string;
  kind: RestWindowKind;
  label: string;
  start: string;
  end: string;
  multiplier: number;
  active: boolean;
}

export interface RestWindowInput {
  id?: string;
  kind: string;
  label: string;
  start: string;
  end: string;
  multiplier?: string;
  active?: boolean;
}

export interface Interval { kind: RestWindowKind; start: number; end: number }

const TAB = 'RestWindows';
const COLUMNS = ['id', 'kind', 'label', 'start', 'end', 'multiplier', 'active'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WEEKLY_ID = 'weekly';

/** Security-sector weekly rest (36 h): Friday 16:00 to Sunday 04:00. Used until a weekly window is saved. */
export const DEFAULT_WEEKLY: RestWindow = {
  id: WEEKLY_ID, kind: 'weekly', label: 'Weekly rest (Shabbat)', start: 'Fri 16:00', end: 'Sun 04:00', multiplier: 1.5, active: true,
};

export function parseWeeklyTime(s: string): { dow: number; hhmm: string } | null {
  const m = /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)\s+([01]?\d|2[0-3]):([0-5]\d)$/.exec(s.trim());
  if (!m) return null;
  return { dow: DAYS.indexOf(m[1]), hhmm: `${m[2].padStart(2, '0')}:${m[3]}` };
}

export function parseLocalDateTime(s: string): { date: string; hhmm: string } | null {
  const m = /^(\d{4}-\d{2}-\d{2})[ T]([01]\d|2[0-3]):([0-5]\d)$/.exec(s.trim());
  if (!m || Number.isNaN(Date.parse(`${m[1]}T00:00:00Z`))) return null;
  return { date: m[1], hhmm: `${m[2]}:${m[3]}` };
}

function toWindow(o: Record<string, string>): RestWindow | null {
  const kind = (o.kind ?? '').trim();
  const active = (o.active ?? '').trim().toLowerCase();
  if ((kind !== 'weekly' && kind !== 'holiday') || active === 'deleted') return null;
  const start = (o.start ?? '').trim();
  const end = (o.end ?? '').trim();
  const valid = kind === 'weekly' ? parseWeeklyTime(start) && parseWeeklyTime(end) : parseLocalDateTime(start) && parseLocalDateTime(end);
  if (!valid) return null;
  const multiplier = Number((o.multiplier ?? '').trim());
  return {
    id: (o.id ?? '').trim(),
    kind,
    label: (o.label ?? '').trim(),
    start,
    end,
    multiplier: Number.isFinite(multiplier) && multiplier >= 1 ? multiplier : 1.5,
    active: active !== 'no',
  };
}

/** Saved windows (switched-off ones included, removed ones not). */
export async function listRestWindows(gateway: SheetsGateway): Promise<RestWindow[]> {
  return rowsToObjects(await gateway.readTab(TAB))
    .map(toWindow)
    .filter((w): w is RestWindow => w !== null && w.id !== '');
}

/** What the calculation uses: switched-on windows, plus the default weekly rest while none was ever saved. */
export function effectiveRestWindows(saved: RestWindow[]): RestWindow[] {
  const all = saved.some((w) => w.kind === 'weekly') ? saved : [DEFAULT_WEEKLY, ...saved];
  return all.filter((w) => w.active);
}

export async function saveRestWindow(
  gateway: SheetsGateway,
  input: RestWindowInput,
): Promise<{ ok: true; id: string } | { ok: false; errors: Record<string, string> }> {
  const errors: Record<string, string> = {};
  const kind = input.kind;
  if (kind !== 'weekly' && kind !== 'holiday') return { ok: false, errors: { kind: 'Invalid' } };
  const start = input.start.trim();
  const end = input.end.trim();
  if (kind === 'weekly') {
    if (!parseWeeklyTime(start)) errors.start = 'Use a weekday and a time, like Fri 16:00';
    if (!parseWeeklyTime(end)) errors.end = 'Use a weekday and a time, like Sun 04:00';
    if (!errors.start && !errors.end && start === end) errors.end = 'The end must differ from the start';
  } else {
    if (!input.label.trim()) errors.label = 'Required';
    if (!parseLocalDateTime(start)) errors.start = 'Enter the start date and time';
    if (!parseLocalDateTime(end)) errors.end = 'Enter the end date and time';
    const s = parseLocalDateTime(start);
    const e = parseLocalDateTime(end);
    if (s && e && `${e.date} ${e.hhmm}` <= `${s.date} ${s.hhmm}`) errors.end = 'The end must be after the start';
  }
  if (kind === 'holiday' && input.id?.trim() === WEEKLY_ID) return { ok: false, errors: { id: 'Invalid' } };
  const mult = (input.multiplier ?? '1.5').trim() || '1.5';
  if (!Number.isFinite(Number(mult)) || Number(mult) < 1 || Number(mult) > 5) errors.multiplier = 'Enter a number from 1 to 5';
  if (Object.keys(errors).length) return { ok: false, errors };

  const normStart = kind === 'weekly' ? `${DAYS[parseWeeklyTime(start)!.dow]} ${parseWeeklyTime(start)!.hhmm}` : `${parseLocalDateTime(start)!.date} ${parseLocalDateTime(start)!.hhmm}`;
  const normEnd = kind === 'weekly' ? `${DAYS[parseWeeklyTime(end)!.dow]} ${parseWeeklyTime(end)!.hhmm}` : `${parseLocalDateTime(end)!.date} ${parseLocalDateTime(end)!.hhmm}`;
  const id = kind === 'weekly' ? WEEKLY_ID : (input.id?.trim() || `rw_${crypto.randomUUID().slice(0, 8)}`);
  const record: Record<string, string> = {
    id, kind, label: input.label.trim() || (kind === 'weekly' ? DEFAULT_WEEKLY.label : ''),
    start: normStart, end: normEnd, multiplier: mult, active: input.active === false ? 'no' : 'yes',
  };

  const rows = await gateway.readTab(TAB);
  const existing = rows[0] && rows[0].length ? rows[0].map((h) => h.trim()) : [];
  const header = [...existing];
  for (const col of COLUMNS) if (!header.includes(col)) header.push(col);
  if (existing.length === 0 || header.length !== existing.length) await gateway.writeHeaderRow(TAB, header);
  const idIdx = header.indexOf('id');
  const i = rows.findIndex((r, idx) => idx > 0 && (r[idIdx] ?? '').trim() === id);
  if (i > 0) await gateway.updateRow(TAB, i + 1, objectToRow(record, header));
  else await gateway.appendRow(TAB, objectToRow(record, header));
  return { ok: true, id };
}

/** Removes a window (the row stays in the sheet, marked deleted). */
export async function deleteRestWindow(gateway: SheetsGateway, id: string): Promise<boolean> {
  const rows = await gateway.readTab(TAB);
  if (rows.length === 0) return false;
  const header = rows[0].map((h) => h.trim());
  const idIdx = header.indexOf('id');
  const activeIdx = header.indexOf('active');
  const i = rows.findIndex((r, idx) => idx > 0 && (r[idIdx] ?? '').trim() === id);
  if (i < 0 || activeIdx < 0) return false;
  const row = [...rows[i]];
  row[activeIdx] = 'deleted';
  await gateway.updateRow(TAB, i + 1, row);
  return true;
}

function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function dowOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay();
}

/** The concrete time intervals (epoch ms) of the given windows that touch [fromMs, toMs]. */
export function expandRestWindows(windows: RestWindow[], fromMs: number, toMs: number, tz: string): Interval[] {
  const out: Interval[] = [];
  for (const w of windows) {
    if (!w.active) continue;
    if (w.kind === 'holiday') {
      const s = parseLocalDateTime(w.start);
      const e = parseLocalDateTime(w.end);
      if (!s || !e) continue;
      const start = Date.parse(localWallClockToUTC(s.date, s.hhmm, tz));
      const end = Date.parse(localWallClockToUTC(e.date, e.hhmm, tz));
      if (Number.isFinite(start) && Number.isFinite(end) && end > fromMs && start < toMs) out.push({ kind: 'holiday', start, end });
      continue;
    }
    const s = parseWeeklyTime(w.start);
    const e = parseWeeklyTime(w.end);
    if (!s || !e) continue;
    let delta = (e.dow - s.dow + 7) % 7;
    if (delta === 0 && e.hhmm <= s.hhmm) delta = 7;
    // A weekly window that began up to a week before the range may still be running into it.
    const first = addDays(todayISO(tz, new Date(fromMs)), -8);
    const last = addDays(todayISO(tz, new Date(toMs)), 1);
    for (let d = first; d <= last; d = addDays(d, 1)) {
      if (dowOf(d) !== s.dow) continue;
      const start = Date.parse(localWallClockToUTC(d, s.hhmm, tz));
      const end = Date.parse(localWallClockToUTC(addDays(d, delta), e.hhmm, tz));
      if (end > fromMs && start < toMs) out.push({ kind: 'weekly', start, end });
    }
  }
  return out;
}
