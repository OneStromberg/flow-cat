import ExcelJS from 'exceljs';
import type { CountOptions } from './count-options';
import { describeCount } from './count-options';
import { LOOK_NAMES, type DayLook } from './day-look';
import type { PayData } from './pay';
import type { ReportData, ReportRow } from './report';

/** The same colours as on screen (v2.css). */
const DAY: Record<Exclude<DayLook, ''>, string> = { fri: 'FFF3EDFF', sat: 'FFDFD0FB', hol: 'FFC9ECEF', spc: 'FFE8F1BF' };
const FILL = { rounded: 'FFCBD6FF', off: 'FFFFB224', open: 'FFFFD9DE', typed: 'FFFFF0CF', head: 'FFE6EBFF' };
const fill = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
/** Hours are durations, a part of a day shown as [h]:mm, so 48 hours 8 minutes reads 48:08 and still adds up. */
const HOURS = '[h]:mm', MONEY = '#,##0.00';
const duration = (hours: number) => Math.round(hours * 60) / 1440;
const letter = (n: number) => String.fromCharCode(64 + n);

interface Column { name: string; width: number; format?: string }
function sheet(title: string, sub: string, cols: Column[]): { wb: ExcelJS.Workbook; ws: ExcelJS.Worksheet } {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'FlowCat';
  const ws = wb.addWorksheet((title || 'Report').replace(/[[\]:*?/\\]/g, ' ').slice(0, 31).trim() || 'Report', { views: [{ state: 'frozen', ySplit: 3 }] });
  cols.forEach((c, i) => { ws.getColumn(i + 1).width = c.width; });
  ws.addRow([title]).font = { bold: true, size: 14 };
  ws.addRow([sub]);
  ws.addRow(cols.map((c) => c.name)).eachCell((c) => { c.font = { bold: true }; c.fill = fill(FILL.head); });
  return { wb, ws };
}
function add(ws: ExcelJS.Worksheet, cols: Column[], values: ExcelJS.CellValue[]): ExcelJS.Row {
  const row = ws.addRow(values);
  cols.forEach((c, i) => { if (c.format) row.getCell(i + 1).numFmt = c.format; });
  return row;
}
/** A real sum under the columns that add up, so the sheet can be checked and changed. */
function totals(ws: ExcelJS.Worksheet, cols: Column[], first: number, last: number, sums: Record<string, number>): void {
  const row = add(ws, cols, cols.map((c, i): ExcelJS.CellValue => (i === 0 ? 'Total' : c.name in sums ? { formula: `SUM(${letter(i + 1)}${first}:${letter(i + 1)}${last})`, result: sums[c.name] } : '')));
  row.font = { bold: true };
}
const holidayNote = (years: string[]) => (years.length ? [`No official holiday list for ${years.join(', ')}: holidays of that year are not marked or counted by themselves.`] : []);
const startNote = (o: CountOptions) => (o.mode !== 'planned' && !o.early ? ['Hours count from the planned start, also for those who came earlier.'] : []);

/** The report as a spreadsheet, with the same numbers and colours as on screen, and a legend. */
export function reportWorkbook(d: ReportData): ExcelJS.Workbook {
  const o = d.count, actual = o.mode !== 'planned', planned = o.mode !== 'actual', both = o.mode === 'both';
  const cols: Column[] = [
    { name: 'Date', width: 12, format: 'dd.mm.yyyy' }, { name: 'Day', width: 6 }, { name: d.by === 'guard' ? 'Site' : 'Guard', width: 26 },
    ...(planned ? [{ name: 'Planned', width: 14 }] : []), ...(actual ? [{ name: 'Arrived', width: 10 }, { name: 'Left', width: 10 }] : []),
    ...(both ? [{ name: 'Planned hours', width: 14, format: HOURS }] : []), { name: 'Hours', width: 10, format: HOURS }, { name: 'Note', width: 44 },
  ];
  const { wb, ws } = sheet(d.title, `${d.from} – ${d.to}. ${describeCount(o)}`, cols);
  const at = (name: string) => cols.findIndex((c) => c.name === name) + 1;
  const counted = (r: ReportRow, hours: number) => (r.kind === 'open' || r.kind === 'noOut' ? '' : duration(hours));
  for (const r of d.rows) {
    const row = add(ws, cols, [
      utc(r.date), new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' }).format(utc(r.date)), d.by === 'guard' ? r.site : r.name,
      ...(planned ? [r.planned] : []), ...(actual ? [r.in.text, r.out.text] : []), ...(both ? [counted(r, r.plan)] : []), counted(r, r.hours), [r.mark, r.note].filter(Boolean).join('. '),
    ]);
    if (r.look) for (let i = 1; i <= cols.length; i++) row.getCell(i).fill = fill(DAY[r.look]);
    if (r.kind === 'open') for (let i = 3; i <= cols.length; i++) row.getCell(i).fill = fill(FILL.open);
    if (r.kind === 'typed') row.getCell(at('Hours')).fill = fill(FILL.typed);
    if (actual) {
      ([[r.in, 'Arrived'], [r.out, 'Left']] as const).forEach(([t, name]) => {
        if (!t.look) return;
        const c = row.getCell(at(name));
        c.fill = fill(t.look === 'rounded' ? FILL.rounded : FILL.off);
        if (t.look === 'off') c.font = { bold: true };
        if (t.was) c.note = `Recorded ${t.was}`;
      });
    }
  }
  const last = 3 + d.rows.length;
  if (d.rows.length) totals(ws, cols, 4, last, { Hours: duration(d.total), ...(both ? { 'Planned hours': duration(d.plan) } : {}) });
  if (d.uncovered) add(ws, cols, ['Uncovered hours', ...cols.slice(1, -2).map(() => ''), duration(d.uncovered), 'Nobody came. Not in the total.']).getCell(at('Hours')).fill = fill(FILL.open);
  ws.addRow([]);
  const has = (f: (r: ReportRow) => boolean) => d.rows.some(f);
  const legend: Array<[string, string]> = [
    ...LOOK_NAMES.filter(([look]) => has((r) => r.look === look)).map(([look, name]): [string, string] => [DAY[look], name]),
    ...(actual && o.round ? [[FILL.rounded, `Rounded to the plan (up to ${o.round} min)`], [FILL.off, `More than ${o.round} min from the plan, kept as recorded`]] as Array<[string, string]> : []),
    ...(has((r) => r.kind === 'open') ? [[FILL.open, 'Nobody came, not counted'] as [string, string]] : []),
    ...(has((r) => r.kind === 'typed') ? [[FILL.typed, 'Typed by hand, not a check-in'] as [string, string]] : []),
  ];
  for (const [color, text] of legend) ws.addRow(['', text]).getCell(1).fill = fill(color);
  for (const text of [...startNote(o), ...holidayNote(d.noHolidays)]) ws.addRow([text]).font = { italic: true };
  return wb;
}

/** The month's pay: exactly the people and amounts on Approve, with the choices written on it. */
export function payWorkbook(d: PayData): ExcelJS.Workbook {
  const both = d.count.mode === 'both';
  const cols: Column[] = [
    { name: 'Guard', width: 28 }, ...(both ? [{ name: 'Planned hours', width: 14, format: HOURS }] : []), { name: 'Hours', width: 10, format: HOURS },
    { name: 'Shabbat and holiday hours', width: 26, format: HOURS }, { name: 'Typed by hand', width: 15, format: HOURS },
    { name: 'For hours', width: 13, format: MONEY }, { name: 'Bonuses', width: 11, format: MONEY }, { name: 'Penalties', width: 11, format: MONEY }, { name: 'To pay', width: 13, format: MONEY },
    { name: 'State', width: 14 },
  ];
  const { wb, ws } = sheet(`Payroll ${d.month}`, `${d.from} – ${d.until}. ${describeCount(d.count)}`, cols);
  const state = { fix: 'To fix', ready: 'Not approved', approved: 'Approved' };
  for (const p of d.people) {
    const m = p.money!;
    const row = add(ws, cols, [p.name, ...(both ? [duration(p.plan)] : []), duration(p.hours), duration(p.premium), duration(p.typed), m.gross, m.bonus, m.penalty, m.net, state[p.state]]);
    if (p.typed) row.getCell(cols.findIndex((c) => c.name === 'Typed by hand') + 1).fill = fill(FILL.typed);
    if (p.state === 'fix') row.getCell(cols.length).fill = fill(FILL.off);
  }
  const sum = (pick: (p: PayData['people'][number]) => number) => Math.round(d.people.reduce((s, p) => s + pick(p), 0) * 1e6) / 1e6;
  if (d.people.length) totals(ws, cols, 4, 3 + d.people.length, {
    Hours: sum((p) => duration(p.hours)), ...(both ? { 'Planned hours': sum((p) => duration(p.plan)) } : {}), 'Shabbat and holiday hours': sum((p) => duration(p.premium)), 'Typed by hand': sum((p) => duration(p.typed)),
    'For hours': sum((p) => p.money!.gross), Bonuses: sum((p) => p.money!.bonus), Penalties: sum((p) => p.money!.penalty), 'To pay': sum((p) => p.money!.net),
  });
  if (d.uncovered) add(ws, cols, ['Uncovered hours', ...(both ? [''] : []), duration(d.uncovered)]).getCell(1).fill = fill(FILL.open);
  ws.addRow([]);
  for (const text of [
    ...(d.fix.length ? [`${d.fix.length} ${d.fix.length === 1 ? 'record' : 'records'} still to fix: no record, or no check-out. Those hours are not in this file.`] : []),
    ...(d.uncovered ? ['Uncovered hours: planned, but nobody came. Not in the hours or the pay.'] : []),
    ...(d.clashes.length ? [`${d.clashes.length} typed ${d.clashes.length === 1 ? 'entry overlaps' : 'entries overlap'} another record. The same time is counted once.`] : []),
    ...startNote(d.count), ...holidayNote(d.noHolidays),
  ]) ws.addRow([text]).font = { italic: true };
  return wb;
}
