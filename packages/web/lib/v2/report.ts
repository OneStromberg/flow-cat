import type { SheetsGateway } from '@scourage/sheets-helper';
import { normalizePhone, parseLocalDateTime, todayISO, yearsWithoutHolidays, type Place } from '@scourage/worklog-core';
import { formatHM } from '@scourage/worklog-core/hours-text';
import { countLines, loadCountData, total, uncoveredShifts, type TimeCell } from './count';
import type { CountOptions } from './count-options';
import { dayLook, type DayLook } from './day-look';

export interface ReportRow {
  key: string; date: string; look: DayLook; /** Name of the holiday or special day. */ mark: string; site: string; name: string; planned: string; in: TimeCell; out: TimeCell;
  /** Counted hours, and the planned length of a line that counts. */
  hours: number; plan: number;
  /** open: nobody came, so it is listed without a name and not counted. noOut: not counted until it has an end. typed: typed in by hand. */
  kind: '' | 'open' | 'noOut' | 'typed';
  note: string;
}
export interface ReportData {
  title: string; by: 'guard' | 'site'; from: string; to: string; count: CountOptions; rows: ReportRow[];
  total: number; plan: number; /** Hours of places nobody filled: in no total. */ uncovered: number;
  /** Years in the period without an official holiday list. */
  noHolidays: string[];
}
export interface ReportAsk { phone?: string; site?: string; from: string; to: string; count: CountOptions }

const DASH: TimeCell = { text: '–', look: '', was: '' };

/** A special day typed in at the site itself marks the site's rows on every date it touches. */
function siteDay(p: Place | undefined, date: string): string {
  if (!p?.rest.holidays) return '';
  const d = p.rest.days.find((x) => (parseLocalDateTime(x.start)?.date ?? '9') <= date && (parseLocalDateTime(x.end)?.date ?? '') >= date);
  return d ? d.label || 'Special day' : '';
}

/** Hours of one guard or one site, counted exactly as on Approve with the same choices. */
export async function loadReport(gw: SheetsGateway, ask: ReportAsk, tz: string, now = Date.now()): Promise<ReportData> {
  const { from, count } = ask, today = todayISO(tz, new Date(now)), to = ask.to > today ? today : ask.to;
  const phone = normalizePhone(ask.phone ?? ''), planned = count.mode !== 'actual';
  const d = await loadCountData(gw, { from, to }, tz, now);
  const placeOf = new Map(d.places.map((p) => [p.name, p]));
  const lines = countLines(d, count);
  const day = (date: string, site: string) => {
    const own = d.marks[date]?.kind === 'hol' ? '' : siteDay(placeOf.get(site), date);
    return { look: own ? 'spc' as const : dayLook(date, d.marks), mark: d.marks[date]?.name ?? own };
  };
  const base = (l: { key: string; date: string; site: string; start: string; end: string }) => ({
    key: l.key, date: l.date, ...day(l.date, l.site), site: l.site || '–', planned: l.start ? `${l.start}–${l.end}` : '–', in: DASH, out: DASH, hours: 0, plan: 0,
  });

  const rows: ReportRow[] = lines.filter((l) => (phone ? l.phone === phone : l.site === ask.site)).flatMap((l): ReportRow[] => {
    if (l.state === 'noOut') return [{ ...base(l), name: l.name, in: l.in, kind: 'noOut', note: 'No check-out, not counted' }];
    if (l.state === 'typed') {
      const twice = l.overlap > 0 ? `${formatHM(l.overlap)} overlaps another record, counted once` : l.clash ? 'Overlaps a record without a check-out' : '';
      return [{ ...base(l), name: l.name, in: l.in.text ? l.in : DASH, out: l.out.text ? l.out : DASH, hours: l.hours, plan: l.planned, kind: 'typed', note: ['Typed by hand', twice].filter(Boolean).join('. ') }];
    }
    if (l.state !== 'ok') return [];
    const note = l.byHand && !(count.mode === 'planned' && l.planned) ? 'Hours typed by a manager' : count.mode === 'planned' && !l.planned ? 'Not planned, counted as recorded' : '';
    return [{ ...base(l), name: l.name, in: l.in.text ? l.in : DASH, out: l.out.text ? l.out : DASH, hours: l.hours, plan: l.planned, kind: '', note }];
  });
  // A missed shift stays in the plan, without a name.
  const open = !planned ? [] : phone
    ? lines.filter((l) => l.phone === phone && l.state === 'missing').map((l) => ({ ...l, hours: l.planned }))
    : uncoveredShifts(d, lines, ask.site);
  rows.push(...open.map((u): ReportRow => ({ ...base(u), name: '', kind: 'open', note: `Nobody came, ${formatHM(u.hours)} not counted` })));
  rows.sort((a, b) => (a.date + a.planned).localeCompare(b.date + b.planned) || Number(a.kind === 'open') - Number(b.kind === 'open'));
  return {
    title: phone ? d.workers.find((w) => normalizePhone(w.phone) === phone)?.name || phone : ask.site ?? '', by: phone ? 'guard' : 'site', from, to, count, rows,
    total: total(rows, (r) => r.hours), plan: total(rows, (r) => r.plan), uncovered: total(open, (u) => u.hours), noHolidays: yearsWithoutHolidays(from, to),
  };
}
