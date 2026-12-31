import ExcelJS from 'exceljs';
import { dayBlockHeight, monthDays, NIGHT_NORM_HOURS, NO_RECORD, type HoursBasis, type ReportLine, type ReportShift } from '@scourage/worklog-core';

/**
 * The three report spreadsheets in the company's own format (Hebrew, right-to-left):
 *  - by site:   one sheet per site, a block of rows for every day, who worked and when
 *  - by worker: one sheet per worker, the same, with the site instead of the worker
 *    (both by check-ins, by planned shifts, or by both side by side with the difference)
 *  - pivot:     workers × sites, regular, Shabbat and holiday hours
 * Dates, times and hours are real cells, so they sort, sum and format in Excel and Google Sheets.
 * Hours are durations: a fraction of a day shown as [h]:mm, so 48 hours 8 minutes reads 48:08.
 */

export const HE = {
  date: 'תאריך',
  worker: 'שם העובד',
  site: 'אתר',
  start: 'שעת התחלה',
  end: 'שעת סיום',
  total: 'סה"כ',
  regular: 'רגיל',
  shabbat: 'שעות שבת',
  holiday: 'שעות חג',
  shabbatShort: 'שבת',
  holidayShort: 'חג',
  summary: 'סיכום',
  noData: 'אין נתונים',
  plannedStart: 'התחלה מתוכננת',
  plannedEnd: 'סיום מתוכנן',
  plannedHours: 'שעות מתוכננות',
  actualStart: 'התחלה בפועל',
  actualEnd: 'סיום בפועל',
  actualHours: 'שעות בפועל',
  difference: 'הפרש',
  overtime: 'שעות נוספות',
  plannedOvertime: 'נוספות מתוכננות',
  actualOvertime: 'נוספות בפועל',
  plannedShabbat: 'שבת מתוכננות',
  actualShabbat: 'שבת בפועל',
  plannedHoliday: 'חג מתוכננות',
  actualHoliday: 'חג בפועל',
  premiumNote: 'שעות שבת וחג כלולות בסה"כ השעות; שעה שהיא גם שבת וגם חג נספרת כחג',
  nightNote: 'משמרת לילה (לפחות שעתיים בין 22:00 ל-06:00): 7 שעות רגילות, והשאר שעות נוספות',
  beforeRounding: 'לפני עיגול',
  checkIn: 'כניסה',
  checkOut: 'יציאה',
  byActual: 'לפי נוכחות',
  byPlan: 'לפי תכנון',
  byBoth: 'תכנון מול ביצוע',
  rounded: 'שעות מעוגלות',
  roundedLegend: 'שעה שעוגלה; השעה המקורית בעמודה "לפני עיגול"',
  onShift: 'במשמרת',
  noCheckout: 'אין יציאה',
  typed: 'הוזן ידנית',
} as const;

const HEADER_FILL = 'FFD9E1F2';
const TITLE_FILL = 'FFB4C6E7';
const TOTAL_FILL = 'FFF2F2F2';
const ROUNDED_FILL = 'FFFFEB9C';
const NO_RECORD_FONT = 'FFB91C1C';
/** Weekday (0 = Sunday) → colour of the date: Friday, and Saturday a shade darker, as in the company's own sheets. */
const WEEKEND_FILL: Record<number, string> = { 5: 'FFBDD6EE', 6: 'FF9CC2E5' };
const THIN: Partial<ExcelJS.Borders> = {
  top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' },
};

export interface ReportPeriod { from: string; to: string }

const fill = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const HOURS_FMT = '[h]:mm';
/** Hours as a duration cell, to the whole minute. */
const duration = (hours: number) => Math.round(hours * 60) / 1440;

function utcDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function dayFraction(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm);
  return m ? (Number(m[1]) * 60 + Number(m[2])) / 1440 : null;
}

/** Excel sheet names: ≤31 chars, none of []:*?/\ , unique within the workbook. */
function uniqueSheetName(raw: string, used: Set<string>): string {
  const base = (raw || 'Sheet').replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 31) || 'Sheet';
  let name = base;
  for (let i = 2; used.has(name); i++) {
    const suffix = ` (${i})`;
    name = base.slice(0, 31 - suffix.length) + suffix;
  }
  used.add(name);
  return name;
}

function newWorkbook(): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'FlowCat';
  return wb;
}

function styleCell(c: ExcelJS.Cell, opts: { bold?: boolean; fillArgb?: string; align?: 'center' | 'right' | 'left'; numFmt?: string } = {}) {
  c.border = THIN;
  c.alignment = { vertical: 'middle', horizontal: opts.align ?? 'center' };
  if (opts.bold) c.font = { bold: true };
  if (opts.fillArgb) c.fill = fill(opts.fillArgb);
  if (opts.numFmt) c.numFmt = opts.numFmt;
}

/** What the hours of the By site and By worker spreadsheets are based on, and whether recorded times are rounded. */
export interface ReportOptions { basis: HoursBasis; rounded: boolean }

interface DayBlockSheet extends ReportOptions {
  sheetName: string;
  title: string;
  /** Header of the second column: the worker (site report) or the site (worker report). */
  secondHeader: string;
  /** Value of the second column; the totals block has one row per distinct value. */
  second: (l: ReportLine) => string;
  /** The sheet is about one worker, so "No record" cannot stand in place of the name: it stands in place of the hours. */
  ofWorker: boolean;
  lines: ReportLine[];
  period: ReportPeriod;
}

const BASIS_TITLE: Record<HoursBasis, string> = { actual: HE.byActual, planned: HE.byPlan, both: HE.byBoth };
const minutesOf = (hours: number) => Math.round(hours * 60);
/** 30 → "+0:30", -90 → "-1:30". Text, because Excel shows a negative time as ####. */
const signedText = (mins: number) => `${mins < 0 ? '-' : mins > 0 ? '+' : ''}${Math.floor(Math.abs(mins) / 60)}:${String(Math.abs(mins) % 60).padStart(2, '0')}`;
/** The same as an Excel formula over a difference of two durations. No TEXT(): its codes depend on the language of Excel. */
const signedFormula = (difference: string) => {
  const mins = `ROUND((${difference})*1440,0)`;
  return `IF(${mins}<0,"-",IF(${mins}>0,"+",""))&INT(ABS(${mins})/60)&":"&RIGHT("0"&MOD(ABS(${mins}),60),2)`;
};

/** Hours that are part of the hours of a line and have a column of their own. */
type HoursPart = 'overtime' | 'shabbat' | 'holiday';
const SIDE_HEADERS: Record<'one' | 'planned' | 'actual', Record<'start' | 'end' | 'hours' | HoursPart, string>> = {
  one: { start: HE.start, end: HE.end, hours: HE.total, overtime: HE.overtime, shabbat: HE.shabbat, holiday: HE.holiday },
  planned: { start: HE.plannedStart, end: HE.plannedEnd, hours: HE.plannedHours, overtime: HE.plannedOvertime, shabbat: HE.plannedShabbat, holiday: HE.plannedHoliday },
  actual: { start: HE.actualStart, end: HE.actualEnd, hours: HE.actualHours, overtime: HE.actualOvertime, shabbat: HE.actualShabbat, holiday: HE.actualHoliday },
};

/** One sheet: title, header, a same-height block of rows for every day of the period, then the totals. */
function addDayBlockSheet(wb: ExcelJS.Workbook, used: Set<string>, o: DayBlockSheet): void {
  // Date, worker or site, then start, end and hours for each side, with the overtime, Shabbat and holiday hours among them
  // on a sheet that has such hours; then the difference and the times before rounding.
  const both = o.basis === 'both';
  const has = (part: HoursPart) => o.lines.some((l) => (o.basis !== 'actual' && l.planned?.[part] !== undefined) || (o.basis !== 'planned' && l.actual?.[part] !== undefined));
  const parts = (['overtime', 'shabbat', 'holiday'] as const).filter(has);
  const width = 3 + parts.length;
  const sides = ([...(o.basis !== 'actual' ? ['planned' as const] : []), ...(o.basis !== 'planned' ? ['actual' as const] : [])]).map((of, i) => {
    const h = SIDE_HEADERS[both ? of : 'one'];
    const start = 3 + i * width;
    return { of, headers: [h.start, h.end, h.hours, ...parts.map((p) => h[p])], start, end: start + 1, hours: start + 2, parts: parts.map((part, k) => ({ part, col: start + 3 + k })) };
  });
  const rounded = o.rounded && o.basis !== 'planned';
  const lastSideCol = 2 + sides.length * width;
  const differenceCol = both ? lastSideCol + 1 : 0;
  const roundedCol = rounded ? (differenceCol || lastSideCol) + 1 : 0;
  const lastCol = roundedCol || differenceCol || lastSideCol;
  const headerRow = rounded ? 3 : 2;
  const firstRow = headerRow + 1;

  const ws = wb.addWorksheet(uniqueSheetName(o.sheetName, used), { views: [{ rightToLeft: true, state: 'frozen', ySplit: headerRow }] });
  const headers = [HE.date, o.secondHeader, ...sides.flatMap((side) => side.headers), ...(both ? [HE.difference] : []), ...(rounded ? [HE.beforeRounding] : [])];
  ws.columns = headers.map((h) => ({ width: h === o.secondHeader ? 26 : h === HE.beforeRounding ? 27 : h === HE.date ? 13 : h === HE.total || h === HE.difference ? 11 : both ? 15 : 14 }));

  ws.mergeCells(1, 1, 1, lastCol);
  ws.getCell('A1').value = [o.title, BASIS_TITLE[o.basis], ...(rounded ? [HE.rounded] : [])].join(' · ');
  for (let c = 1; c <= lastCol; c++) styleCell(ws.getCell(1, c), { bold: true, fillArgb: TITLE_FILL });
  if (rounded) {
    ws.getCell(2, 1).fill = fill(ROUNDED_FILL);
    ws.getCell(2, 2).value = HE.roundedLegend;
  }
  headers.forEach((h, i) => {
    const cell = ws.getCell(headerRow, i + 1);
    cell.value = h;
    styleCell(cell, { bold: true, fillArgb: HEADER_FILL });
  });

  const height = dayBlockHeight(o.lines);
  const byDay = new Map<string, ReportLine[]>();
  for (const l of o.lines) byDay.set(l.date, [...(byDay.get(l.date) ?? []), l]);

  let row = firstRow;
  const writeLine = (l: ReportLine) => {
    ws.getCell(row, 2).value = l.kind === 'no-record' && !o.ofWorker ? NO_RECORD : o.second(l);
    for (const side of sides) {
      const times = l[side.of];
      if (!times) continue;
      const st = dayFraction(times.start);
      const en = dayFraction(times.end);
      if (st !== null) { ws.getCell(row, side.start).value = st; ws.getCell(row, side.start).numFmt = 'hh:mm'; }
      if (en !== null) { ws.getCell(row, side.end).value = en; ws.getCell(row, side.end).numFmt = 'hh:mm'; }
      if (times.hours === null) continue;
      const total = ws.getCell(row, side.hours);
      const [s, e] = [`${colLetter(side.start)}${row}`, `${colLetter(side.end)}${row}`];
      // A shift that ends before it starts runs through midnight. When the clock does not give the hours that count (the
      // night the clocks change, a visit longer than a day, hours set by hand) the hours themselves are written.
      const byClock = st !== null && en !== null ? Math.round((en < st ? 1 - (st - en) : en - st) * 1440) : null;
      total.value = byClock === minutesOf(times.hours) ? { formula: `IF(${e}<${s},1-(${s}-${e}),${e}-${s})`, result: duration(times.hours) } : duration(times.hours);
      total.numFmt = HOURS_FMT;
      total.font = { bold: true };
      for (const { part, col } of side.parts) {
        const hours = times[part];
        if (hours === undefined) continue;
        const cell = ws.getCell(row, col);
        cell.value = part === 'overtime' ? { formula: `MAX(0,${colLetter(side.hours)}${row}-TIME(${NIGHT_NORM_HOURS},0,0))`, result: duration(hours) } : duration(hours);
        cell.numFmt = HOURS_FMT;
      }
    }
    if (both && typeof l.planned?.hours === 'number' && typeof l.actual?.hours === 'number') {
      ws.getCell(row, differenceCol).value = {
        formula: signedFormula(`${colLetter(sides[1].hours)}${row}-${colLetter(sides[0].hours)}${row}`), result: signedText(minutesOf(l.actual.hours) - minutesOf(l.planned.hours)),
      };
    }
    const last = sides[sides.length - 1];
    if (l.open && last.of === 'actual') ws.getCell(row, last.end).value = l.open === 'on-shift' ? HE.onShift : HE.noCheckout;
    if (l.kind === 'typed') ws.getCell(row, last.hours).value = HE.typed;
    if (l.kind === 'no-record') {
      if (o.ofWorker) ws.getCell(row, last.hours).value = NO_RECORD;
      for (let c = 2; c <= lastCol; c++) ws.getCell(row, c).font = { color: { argb: NO_RECORD_FONT } };
    }
    if (rounded) {
      ws.getCell(row, roundedCol).value = [l.startWas && `${HE.checkIn} ${l.startWas}`, l.endWas && `${HE.checkOut} ${l.endWas}`].filter(Boolean).join(', ') || null;
      if (l.startWas) ws.getCell(row, last.start).fill = fill(ROUNDED_FILL);
      if (l.endWas) ws.getCell(row, last.end).fill = fill(ROUNDED_FILL);
    }
  };
  for (const day of monthDays(o.period.from, o.period.to)) {
    const first = row;
    const lines = byDay.get(day) ?? [];
    for (let i = 0; i < height; i++, row++) {
      for (let c = 1; c <= lastCol; c++) styleCell(ws.getCell(row, c));
      if (lines[i]) writeLine(lines[i]);
    }
    const dateCell = ws.getCell(first, 1);
    dateCell.value = utcDate(day);
    dateCell.numFmt = 'dd/mm/yyyy';
    if (height > 1) ws.mergeCells(first, 1, first + height - 1, 1);
    dateCell.alignment = { vertical: 'middle', horizontal: 'center' };
    const weekend = WEEKEND_FILL[utcDate(day).getUTCDay()];
    if (weekend) dateCell.fill = fill(weekend);
  }
  const lastDataRow = row - 1;
  const column = (c: number) => `$${colLetter(c)}$${firstRow}:$${colLetter(c)}$${lastDataRow}`;

  // Totals: hours per worker (site report) / per site (worker report), then the grand total.
  row += 1;
  const visits = o.lines.filter((l) => l.kind === 'visit');
  const comparable = (l: ReportLine) => typeof l.planned?.hours === 'number' && typeof l.actual?.hours === 'number';
  /** The totals of one row; `name` narrows them to the lines with that value in the second column. */
  const writeTotals = (lines: ReportLine[], name: boolean, style: { bold: true; fillArgb?: string }) => {
    for (const side of sides) for (const { part, col } of [{ part: 'hours' as const, col: side.hours }, ...side.parts]) {
      const cell = ws.getCell(row, col);
      const letter = colLetter(col);
      cell.value = {
        formula: name ? `SUMIF(${column(2)},B${row},${column(col)})` : `SUM(${letter}${firstRow}:${letter}${lastDataRow})`,
        result: lines.reduce((t, l) => t + duration(l[side.of]?.[part] ?? 0), 0),
      };
      styleCell(cell, { ...style, numFmt: HOURS_FMT });
    }
    if (!both) return;
    // Only the rows with both hours: ">=0" leaves out empty cells and text.
    const [planned, actual] = sides.map((side) => column(side.hours));
    const where = name ? `${column(2)},B${row},` : '';
    const cell = ws.getCell(row, differenceCol);
    cell.value = {
      formula: signedFormula(`SUMIFS(${actual},${where}${planned},">=0")-SUMIFS(${planned},${where}${actual},">=0")`),
      result: signedText(lines.filter(comparable).reduce((t, l) => t + minutesOf(l.actual!.hours!) - minutesOf(l.planned!.hours!), 0)),
    };
    styleCell(cell, style);
  };
  const groups = new Map<string, ReportLine[]>();
  for (const l of visits) groups.set(o.second(l), [...(groups.get(o.second(l)) ?? []), l]);
  for (const [name, lines] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const label = ws.getCell(row, 2);
    label.value = name;
    styleCell(label, { align: 'right' });
    writeTotals(lines, true, { bold: true });
    row++;
  }
  const grand = ws.getCell(row, 2);
  grand.value = HE.total;
  styleCell(grand, { bold: true, fillArgb: TOTAL_FILL });
  writeTotals(visits, false, { bold: true, fillArgb: TOTAL_FILL });

  // What the columns next to the hours show, and what the totals leave out.
  const missed = o.lines.filter((l) => l.kind === 'no-record').length;
  const oneSided = both ? visits.filter((l) => !comparable(l)).length : 0;
  for (const note of [
    parts.includes('overtime') && HE.nightNote,
    missed > 0 && `${NO_RECORD}: ${missed} (לא נכלל בשעות)`,
    oneSided > 0 && `ההפרש לא כולל ${oneSided} משמרות שאין בהן גם שעות מתוכננות וגם שעות בפועל`,
    (parts.includes('shabbat') || parts.includes('holiday')) && HE.premiumNote,
  ]) {
    if (!note) continue;
    row++;
    ws.getCell(row, 2).value = note;
  }
}

function addNoDataSheet(wb: ExcelJS.Workbook): void {
  const ws = wb.addWorksheet(HE.noData, { views: [{ rightToLeft: true }] });
  ws.getCell('A1').value = HE.noData;
}

/** One sheet per site: who worked on each day, from when to when, and how many hours. */
export function siteReportWorkbook(lines: ReportLine[], period: ReportPeriod, options: ReportOptions, sites: string[] = []): ExcelJS.Workbook {
  const wb = newWorkbook();
  const used = new Set<string>();
  const names = [...new Set([...lines.map((l) => l.site), ...sites])].sort((a, b) => a.localeCompare(b));
  for (const site of names) {
    addDayBlockSheet(wb, used, {
      ...options, sheetName: site, title: site, secondHeader: HE.worker, second: (l) => l.workerName, ofWorker: false,
      lines: lines.filter((l) => l.site === site), period,
    });
  }
  if (names.length === 0) addNoDataSheet(wb);
  return wb;
}

/** One sheet per worker: where they worked on each day, from when to when, and how many hours. */
export function workerReportWorkbook(lines: ReportLine[], period: ReportPeriod, options: ReportOptions, workers: Array<{ phone: string; name: string }> = []): ExcelJS.Workbook {
  const wb = newWorkbook();
  const used = new Set<string>();
  const people = new Map<string, string>();
  for (const l of lines) people.set(l.workerPhone, l.workerName);
  for (const w of workers) people.set(w.phone, w.name);
  const ordered = [...people.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  for (const [phone, name] of ordered) {
    addDayBlockSheet(wb, used, {
      ...options, sheetName: name, title: name, secondHeader: HE.site, second: (l) => l.site, ofWorker: true,
      lines: lines.filter((l) => l.workerPhone === phone), period,
    });
  }
  if (ordered.length === 0) addNoDataSheet(wb);
  return wb;
}

function colLetter(n: number): string {
  let s = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}

/** Workers down, sites across; per site a regular, a Shabbat and a holiday column, then the totals. */
export function pivotReportWorkbook(shifts: ReportShift[], period: ReportPeriod): ExcelJS.Workbook {
  const wb = newWorkbook();
  if (shifts.length === 0) {
    addNoDataSheet(wb);
    return wb;
  }
  const ws = wb.addWorksheet(HE.summary, { views: [{ rightToLeft: true, state: 'frozen', xSplit: 1, ySplit: 3 }] });
  const sites = [...new Set(shifts.map((s) => s.site))].sort((a, b) => a.localeCompare(b));
  const workers = new Map<string, string>();
  for (const s of shifts) workers.set(s.workerPhone, s.workerName);
  const people = [...workers.entries()].sort((a, b) => a[1].localeCompare(b[1]));

  const COLUMNS: Array<{ label: string; of: (s: ReportShift) => number }> = [
    { label: HE.regular, of: (s) => s.hoursExact - s.premiumHoursExact },
    { label: HE.shabbatShort, of: (s) => s.shabbatHoursExact },
    { label: HE.holidayShort, of: (s) => s.holidayHoursExact },
  ];
  const width = COLUMNS.length;
  const cells = new Map<string, number[]>();
  for (const s of shifts) {
    const k = `${s.workerPhone}|${s.site}`;
    const cur = cells.get(k) ?? COLUMNS.map(() => 0);
    cells.set(k, COLUMNS.map((column, i) => cur[i] + duration(column.of(s))));
  }

  const lastCol = 1 + (sites.length + 1) * width;
  ws.getColumn(1).width = 26;
  for (let c = 2; c <= lastCol; c++) ws.getColumn(c).width = 10;

  ws.mergeCells(1, 1, 1, lastCol);
  ws.getCell(1, 1).value = `${HE.summary} ${period.from} – ${period.to}`;
  for (let c = 1; c <= lastCol; c++) styleCell(ws.getCell(1, c), { bold: true, fillArgb: TITLE_FILL });

  ws.mergeCells(2, 1, 3, 1);
  ws.getCell(2, 1).value = HE.worker;
  styleCell(ws.getCell(2, 1), { bold: true, fillArgb: HEADER_FILL });
  ws.getCell(3, 1).border = THIN;
  [...sites, HE.total].forEach((label, i) => {
    const first = 2 + i * width;
    ws.mergeCells(2, first, 2, first + width - 1);
    ws.getCell(2, first).value = label;
    COLUMNS.forEach((column, k) => {
      styleCell(ws.getCell(2, first + k), { bold: true, fillArgb: HEADER_FILL });
      ws.getCell(3, first + k).value = column.label;
      styleCell(ws.getCell(3, first + k), { bold: true, fillArgb: HEADER_FILL });
    });
  });

  // A site the worker did not work at stays blank.
  const PIVOT_FMT = `${HOURS_FMT};;`;
  let row = 4;
  const firstRow = row;
  for (const [phone, name] of people) {
    const nameCell = ws.getCell(row, 1);
    nameCell.value = name;
    styleCell(nameCell, { align: 'right' });
    COLUMNS.forEach((_, k) => {
      const at = (i: number) => 2 + i * width + k;
      const values = sites.map((site) => cells.get(`${phone}|${site}`)?.[k] ?? 0);
      values.forEach((v, i) => {
        ws.getCell(row, at(i)).value = v;
        styleCell(ws.getCell(row, at(i)), { numFmt: PIVOT_FMT });
      });
      const total = ws.getCell(row, at(sites.length));
      total.value = { formula: `SUM(${values.map((_v, i) => `${colLetter(at(i))}${row}`).join(',')})`, result: values.reduce((t, v) => t + v, 0) };
      styleCell(total, { bold: true, fillArgb: TOTAL_FILL, numFmt: PIVOT_FMT });
    });
    row++;
  }
  const lastRow = row - 1;

  const totalLabel = ws.getCell(row, 1);
  totalLabel.value = HE.total;
  styleCell(totalLabel, { bold: true, fillArgb: TOTAL_FILL });
  for (let c = 2; c <= lastCol; c++) {
    const col = colLetter(c);
    let sum = 0;
    for (let r = firstRow; r <= lastRow; r++) {
      const v = ws.getCell(r, c).value;
      sum += typeof v === 'number' ? v : (v && typeof v === 'object' && 'result' in v && typeof v.result === 'number' ? v.result : 0);
    }
    ws.getCell(row, c).value = { formula: `SUM(${col}${firstRow}:${col}${lastRow})`, result: sum };
    styleCell(ws.getCell(row, c), { bold: true, fillArgb: TOTAL_FILL, numFmt: PIVOT_FMT });
  }
  return wb;
}

const NUMERIC = /^-?(0|[1-9]\d*)(\.\d+)?$/;
const HOURS = /^([-+]?)(\d+):([0-5]\d)$/;

/**
 * A table row with real cells: numbers as numbers and H:MM as durations (+H:MM keeps its plus). A negative duration
 * stays text, because Excel shows a negative time as ####.
 */
export function addTableRow(ws: ExcelJS.Worksheet, values: string[]): ExcelJS.Row {
  const row = ws.addRow(values.map((v) => (NUMERIC.test(v) ? Number(v) : v)));
  values.forEach((v, i) => {
    const m = HOURS.exec(v);
    if (!m) return;
    const cell = row.getCell(i + 1);
    if (m[1] === '-') cell.alignment = { horizontal: 'right' };
    else {
      cell.value = duration(Number(m[2]) + Number(m[3]) / 60);
      cell.numFmt = m[1] ? `"+"${HOURS_FMT}` : HOURS_FMT;
    }
  });
  return row;
}

/** A plain one-sheet workbook for the simple table reports; numbers are written as numbers. */
export function tableWorkbook(sheetName: string, title: string, header: string[], rows: string[][]): ExcelJS.Workbook {
  const wb = newWorkbook();
  const ws = wb.addWorksheet(uniqueSheetName(sheetName, new Set()), { views: [{ state: 'frozen', ySplit: 2 }] });
  ws.addRow([title]).font = { bold: true, size: 13 };
  const head = ws.addRow(header);
  head.eachCell((c) => styleCell(c, { bold: true, fillArgb: HEADER_FILL }));
  for (const r of rows) {
    addTableRow(ws, r).eachCell((c) => { c.border = THIN; });
  }
  header.forEach((h, i) => {
    const longest = Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length));
    ws.getColumn(i + 1).width = Math.min(40, Math.max(10, longest + 2));
  });
  return wb;
}
