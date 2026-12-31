import ExcelJS from 'exceljs';
import { dayBlockHeight, monthDays, type ReportShift } from '@scourage/worklog-core';

/**
 * The three report spreadsheets in the company's own format (Hebrew, right-to-left):
 *  - by site:   one sheet per site, a block of rows for every day, who worked and when
 *  - by worker: one sheet per worker, the same, with the site instead of the worker
 *  - pivot:     workers × sites, regular and Shabbat/holiday hours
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
  premium: 'חג\\שבת',
  summary: 'סיכום',
  noData: 'אין נתונים',
} as const;

const HEADER_FILL = 'FFD9E1F2';
const TITLE_FILL = 'FFB4C6E7';
const TOTAL_FILL = 'FFF2F2F2';
const ROUNDED_FILL = 'FFFFEB9C';
const NO_RECORD_FONT = 'FFB91C1C';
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

interface DayBlockSheet {
  sheetName: string;
  title: string;
  /** Header of the second column: the worker (site report) or the site (worker report). */
  secondHeader: string;
  /** Value of the second column for a shift. */
  second: (s: ReportShift) => string;
  /** Rows of the totals block: one per distinct value of this key. */
  groupBy: (s: ReportShift) => string;
  shifts: ReportShift[];
  period: ReportPeriod;
}

/** One sheet: title, header, a same-height block of rows for every day of the period, then the totals. */
function addDayBlockSheet(wb: ExcelJS.Workbook, used: Set<string>, o: DayBlockSheet): void {
  const ws = wb.addWorksheet(uniqueSheetName(o.sheetName, used), { views: [{ rightToLeft: true, state: 'frozen', ySplit: 2 }] });
  ws.columns = [{ width: 13 }, { width: 26 }, { width: 14 }, { width: 14 }, { width: 11 }];

  ws.mergeCells('A1:E1');
  ws.getCell('A1').value = o.title;
  for (let c = 1; c <= 5; c++) styleCell(ws.getCell(1, c), { bold: true, fillArgb: TITLE_FILL });
  [HE.date, o.secondHeader, HE.start, HE.end, HE.total].forEach((h, i) => {
    const cell = ws.getCell(2, i + 1);
    cell.value = h;
    styleCell(cell, { bold: true, fillArgb: HEADER_FILL });
  });

  const height = dayBlockHeight(o.shifts);
  const byDay = new Map<string, ReportShift[]>();
  for (const s of o.shifts) byDay.set(s.date, [...(byDay.get(s.date) ?? []), s]);

  let row = 3;
  for (const day of monthDays(o.period.from, o.period.to)) {
    const first = row;
    const shifts = byDay.get(day) ?? [];
    for (let i = 0; i < height; i++, row++) {
      const s = shifts[i];
      const cells = [1, 2, 3, 4, 5].map((c) => ws.getCell(row, c));
      cells.forEach((c) => styleCell(c));
      if (!s) continue;
      cells[1].value = o.second(s);
      const st = dayFraction(s.start);
      const en = dayFraction(s.end);
      if (st !== null && en !== null) {
        cells[2].value = st;
        cells[2].numFmt = 'hh:mm';
        cells[3].value = en;
        cells[3].numFmt = 'hh:mm';
        // A shift that ends before it starts runs through midnight.
        cells[4].value = { formula: `IF(D${row}<C${row},1-(C${row}-D${row}),D${row}-C${row})`, result: duration(s.hoursExact) };
      } else {
        cells[4].value = duration(s.hoursExact);
      }
      cells[4].numFmt = HOURS_FMT;
      cells[4].font = { bold: true };
    }
    const dateCell = ws.getCell(first, 1);
    dateCell.value = utcDate(day);
    dateCell.numFmt = 'dd/mm/yyyy';
    if (height > 1) ws.mergeCells(first, 1, first + height - 1, 1);
    dateCell.alignment = { vertical: 'middle', horizontal: 'center' };
  }
  const lastDataRow = row - 1;

  // Totals: hours per worker (site report) / per site (worker report), then the grand total.
  row += 1;
  const groups = new Map<string, number>();
  for (const s of o.shifts) groups.set(o.groupBy(s), (groups.get(o.groupBy(s)) ?? 0) + duration(s.hoursExact));
  for (const [name, hours] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const label = ws.getCell(row, 2);
    label.value = name;
    styleCell(label, { align: 'right' });
    const total = ws.getCell(row, 5);
    total.value = { formula: `SUMIF($B$3:$B$${lastDataRow},B${row},$E$3:$E$${lastDataRow})`, result: hours };
    styleCell(total, { bold: true, numFmt: HOURS_FMT });
    row++;
  }
  const grand = ws.getCell(row, 2);
  grand.value = HE.total;
  styleCell(grand, { bold: true, fillArgb: TOTAL_FILL });
  const grandTotal = ws.getCell(row, 5);
  grandTotal.value = { formula: `SUM(E3:E${lastDataRow})`, result: o.shifts.reduce((t, s) => t + duration(s.hoursExact), 0) };
  styleCell(grandTotal, { bold: true, fillArgb: TOTAL_FILL, numFmt: HOURS_FMT });
}

function addNoDataSheet(wb: ExcelJS.Workbook): void {
  const ws = wb.addWorksheet(HE.noData, { views: [{ rightToLeft: true }] });
  ws.getCell('A1').value = HE.noData;
}

/** One sheet per site: who worked on each day, from when to when, and how many hours. */
export function siteReportWorkbook(shifts: ReportShift[], period: ReportPeriod, sites: string[] = []): ExcelJS.Workbook {
  const wb = newWorkbook();
  const used = new Set<string>();
  const names = [...new Set([...shifts.map((s) => s.site), ...sites])].sort((a, b) => a.localeCompare(b));
  for (const site of names) {
    addDayBlockSheet(wb, used, {
      sheetName: site, title: site, secondHeader: HE.worker, second: (s) => s.workerName, groupBy: (s) => s.workerName,
      shifts: shifts.filter((s) => s.site === site), period,
    });
  }
  if (names.length === 0) addNoDataSheet(wb);
  return wb;
}

/** One sheet per worker: where they worked on each day, from when to when, and how many hours. */
export function workerReportWorkbook(shifts: ReportShift[], period: ReportPeriod, workers: Array<{ phone: string; name: string }> = []): ExcelJS.Workbook {
  const wb = newWorkbook();
  const used = new Set<string>();
  const people = new Map<string, string>();
  for (const s of shifts) people.set(s.workerPhone, s.workerName);
  for (const w of workers) people.set(w.phone, w.name);
  const ordered = [...people.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  for (const [phone, name] of ordered) {
    addDayBlockSheet(wb, used, {
      sheetName: name, title: name, secondHeader: HE.site, second: (s) => s.site, groupBy: (s) => s.site,
      shifts: shifts.filter((s) => s.workerPhone === phone), period,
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

/** Workers down, sites across; per site a "regular" and a "Shabbat / holiday" column, then the totals. */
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

  const cells = new Map<string, { regular: number; premium: number }>();
  for (const s of shifts) {
    const k = `${s.workerPhone}|${s.site}`;
    const cur = cells.get(k) ?? { regular: 0, premium: 0 };
    cur.regular += duration(s.hoursExact - s.premiumHoursExact);
    cur.premium += duration(s.premiumHoursExact);
    cells.set(k, cur);
  }

  const lastCol = 1 + (sites.length + 1) * 2;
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
    const c = 2 + i * 2;
    ws.mergeCells(2, c, 2, c + 1);
    ws.getCell(2, c).value = label;
    styleCell(ws.getCell(2, c), { bold: true, fillArgb: HEADER_FILL });
    styleCell(ws.getCell(2, c + 1), { bold: true, fillArgb: HEADER_FILL });
    ws.getCell(3, c).value = HE.regular;
    ws.getCell(3, c + 1).value = HE.premium;
    styleCell(ws.getCell(3, c), { bold: true, fillArgb: HEADER_FILL });
    styleCell(ws.getCell(3, c + 1), { bold: true, fillArgb: HEADER_FILL });
  });

  // A site the worker did not work at stays blank.
  const PIVOT_FMT = `${HOURS_FMT};;`;
  let row = 4;
  const firstRow = row;
  for (const [phone, name] of people) {
    const nameCell = ws.getCell(row, 1);
    nameCell.value = name;
    styleCell(nameCell, { align: 'right' });
    let regTotal = 0;
    let premTotal = 0;
    sites.forEach((site, i) => {
      const v = cells.get(`${phone}|${site}`) ?? { regular: 0, premium: 0 };
      const c = 2 + i * 2;
      ws.getCell(row, c).value = v.regular;
      ws.getCell(row, c + 1).value = v.premium;
      styleCell(ws.getCell(row, c), { numFmt: PIVOT_FMT });
      styleCell(ws.getCell(row, c + 1), { numFmt: PIVOT_FMT });
      regTotal += v.regular;
      premTotal += v.premium;
    });
    const tc = 2 + sites.length * 2;
    const regRefs = sites.map((_, i) => `${colLetter(2 + i * 2)}${row}`).join(',');
    const premRefs = sites.map((_, i) => `${colLetter(3 + i * 2)}${row}`).join(',');
    ws.getCell(row, tc).value = { formula: `SUM(${regRefs})`, result: regTotal };
    ws.getCell(row, tc + 1).value = { formula: `SUM(${premRefs})`, result: premTotal };
    styleCell(ws.getCell(row, tc), { bold: true, fillArgb: TOTAL_FILL, numFmt: PIVOT_FMT });
    styleCell(ws.getCell(row, tc + 1), { bold: true, fillArgb: TOTAL_FILL, numFmt: PIVOT_FMT });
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

export interface TableMarks {
  /** [row, column] of the times changed by rounding. */
  rounded: ReadonlyArray<readonly [number, number]>;
  /** Rows of planned shifts nobody checked in to. */
  noRecord: readonly number[];
  /** The last row adds up the ones above. */
  total: boolean;
}
export const ROUNDED_LEGEND = 'Time changed by rounding; the recorded time is in “Rounded from”';

/** A plain one-sheet workbook for the simple table reports; numbers are written as numbers. */
export function tableWorkbook(sheetName: string, title: string, header: string[], rows: string[][], marks?: TableMarks): ExcelJS.Workbook {
  const wb = newWorkbook();
  const legend = !!marks && marks.rounded.length > 0;
  const top = legend ? 3 : 2;
  const ws = wb.addWorksheet(uniqueSheetName(sheetName, new Set()), { views: [{ state: 'frozen', ySplit: top }] });
  ws.addRow([title]).font = { bold: true, size: 13 };
  if (legend) ws.addRow(['', ROUNDED_LEGEND]).getCell(1).fill = fill(ROUNDED_FILL);
  const head = ws.addRow(header);
  head.eachCell((c) => styleCell(c, { bold: true, fillArgb: HEADER_FILL }));
  for (const r of rows) {
    addTableRow(ws, r).eachCell((c) => { c.border = THIN; });
  }
  for (const [r, c] of marks?.rounded ?? []) ws.getCell(top + 1 + r, c + 1).fill = fill(ROUNDED_FILL);
  for (const r of marks?.noRecord ?? []) ws.getRow(top + 1 + r).eachCell((c) => { c.font = { color: { argb: NO_RECORD_FONT } }; });
  if (marks?.total && rows.length > 0) ws.getRow(top + rows.length).eachCell((c) => { c.font = { bold: true }; c.fill = fill(TOTAL_FILL); });
  header.forEach((h, i) => {
    const longest = Math.max(h.length, ...rows.map((r) => (r[i] ?? '').length));
    ws.getColumn(i + 1).width = Math.min(40, Math.max(10, longest + 2));
  });
  return wb;
}
