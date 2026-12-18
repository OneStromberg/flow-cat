import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import type { ReportShift } from '@scourage/worklog-core';
import { siteReportWorkbook, workerReportWorkbook, pivotReportWorkbook, HE } from './report-xlsx';

const shift = (date: string, site: string, phone: string, name: string, start: string, end: string, hours: number, premium = 0): ReportShift => ({
  date, site, workerPhone: phone, workerName: name, start, end, hours, regularHours: Math.round((hours - premium) * 100) / 100, premiumHours: premium,
  shabbatHours: premium, holidayHours: 0, paidHours: hours + premium / 2, hoursExact: hours, premiumHoursExact: premium, paidHoursExact: hours + premium / 2, storedHours: hours,
});

const period = { from: '2026-12-01', to: '2026-12-07' };
const shifts: ReportShift[] = [
  shift('2026-12-02', 'Site A', '1', 'Dana', '15:00', '22:00', 7),
  shift('2026-12-02', 'Site A', '2', 'Moshe', '15:00', '22:00', 7),
  shift('2026-12-02', 'Site B', '1', 'Dana', '06:00', '08:00', 2),
  shift('2026-12-05', 'Site A', '1', 'Dana', '22:00', '06:00', 8, 3),
];

async function roundTrip(wb: ExcelJS.Workbook): Promise<ExcelJS.Workbook> {
  const out = new ExcelJS.Workbook();
  await out.xlsx.load(await wb.xlsx.writeBuffer() as ArrayBuffer);
  return out;
}

/** A time cell reads back as a Date; the file itself holds the fraction of a day. */
const frac = (c: ExcelJS.Cell) => {
  const v = value(c);
  return v instanceof Date ? Math.round(((v.getTime() - Date.UTC(1899, 11, 30)) / 86400000) * 1e6) / 1e6 : v;
};

const value = (c: ExcelJS.Cell) => {
  const v = c.value;
  return v && typeof v === 'object' && 'result' in v ? v.result : v;
};

test('site report: a sheet per site, right-to-left, Hebrew headers, no Replacement column', async () => {
  const wb = await roundTrip(siteReportWorkbook(shifts, period));
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Site A', 'Site B']);
  const ws = wb.getWorksheet('Site A')!;
  assert.equal(ws.views[0].rightToLeft, true);
  assert.equal(value(ws.getCell('A1')), 'Site A');
  assert.deepEqual([1, 2, 3, 4, 5].map((c) => value(ws.getCell(2, c))), [HE.date, HE.worker, HE.start, HE.end, HE.total]);
  assert.equal(ws.getCell(2, 6).value, null, 'five columns only');
});

test('site report: every day has a block as tall as the busiest day, with the date merged over it', async () => {
  const ws = (await roundTrip(siteReportWorkbook(shifts, period))).getWorksheet('Site A')!;
  // Site A: 2 shifts on Dec 2 → every one of the 7 days gets 2 rows → rows 3..16.
  const merges = Object.keys((ws as unknown as { _merges: Record<string, unknown> })._merges).filter((m) => /^A\d+$/.test(m) && m !== 'A1');
  assert.equal(merges.length, 7, 'one merged date cell per day');
  assert.equal(ws.getCell('A3').isMerged, true);
  assert.equal(ws.getCell('A4').master.address, 'A3');
  assert.equal(ws.getCell('A5').master.address, 'A5');
  assert.equal(value(ws.getCell('A3')) instanceof Date, true);
  assert.equal((value(ws.getCell('A3')) as Date).toISOString().slice(0, 10), '2026-12-01');
  // Dec 2 is the second day → rows 5-6 hold its two shifts, Dana then Moshe.
  assert.deepEqual([value(ws.getCell('B5')), value(ws.getCell('B6'))], ['Dana', 'Moshe']);
  assert.equal(frac(ws.getCell('C5')), 0.625);
  assert.equal(value(ws.getCell('E5')), 7);
  assert.equal(value(ws.getCell('B3')), null, 'a day without shifts keeps empty rows');
});

test('site report: Total is a formula that handles a shift through midnight; totals sit under the Total column', async () => {
  const ws = (await roundTrip(siteReportWorkbook(shifts, period))).getWorksheet('Site A')!;
  const f = ws.getCell('E5').value as { formula: string };
  assert.match(f.formula, /^IF\(D5<C5,24-\(C5-D5\)\*24,\(D5-C5\)\*24\)$/);
  // Dec 5 is the 5th day → rows 11-12; the 22:00-06:00 shift is first.
  assert.deepEqual([frac(ws.getCell('C11')), frac(ws.getCell('D11')), value(ws.getCell('E11'))], [Math.round((22 / 24) * 1e6) / 1e6, 0.25, 8]);
  // Totals block: day rows end at 16, row 17 is blank, then per worker, then the grand total.
  assert.deepEqual([value(ws.getCell('B18')), value(ws.getCell('E18'))], ['Dana', 15]);
  assert.deepEqual([value(ws.getCell('B19')), value(ws.getCell('E19'))], ['Moshe', 7]);
  assert.deepEqual([value(ws.getCell('B20')), value(ws.getCell('E20'))], [HE.total, 22]);
});

test('site report: a site chosen but without shifts still gets its (empty) sheet; no data at all gives a notice sheet', async () => {
  const wb = await roundTrip(siteReportWorkbook(shifts, period, ['Site C']));
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Site A', 'Site B', 'Site C']);
  const none = await roundTrip(siteReportWorkbook([], period));
  assert.deepEqual(none.worksheets.map((w) => w.name), [HE.noData]);
});

test('worker report: a sheet per worker named after them, the site in the second column, totals per site', async () => {
  const wb = await roundTrip(workerReportWorkbook(shifts, period));
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Dana', 'Moshe']);
  const ws = wb.getWorksheet('Dana')!;
  assert.deepEqual([1, 2, 3, 4, 5].map((c) => value(ws.getCell(2, c))), [HE.date, HE.site, HE.start, HE.end, HE.total]);
  // Dana has 2 shifts on Dec 2 (two sites) → block height 2.
  assert.deepEqual([value(ws.getCell('B5')), value(ws.getCell('B6'))], ['Site A', 'Site B']);
  assert.deepEqual([value(ws.getCell('B18')), value(ws.getCell('E18'))], ['Site A', 15]);
  assert.deepEqual([value(ws.getCell('B19')), value(ws.getCell('E19'))], ['Site B', 2]);
  assert.deepEqual([value(ws.getCell('B20')), value(ws.getCell('E20'))], [HE.total, 17]);
});

test('worker report: odd sheet names are cleaned and kept unique', async () => {
  const odd: ReportShift[] = [
    shift('2026-12-02', 'Site A', '1', 'A/B [x]', '08:00', '10:00', 2),
    shift('2026-12-02', 'Site A', '2', 'A B  x', '08:00', '10:00', 2),
  ];
  const names = (await roundTrip(workerReportWorkbook(odd, period))).worksheets.map((w) => w.name);
  assert.equal(new Set(names).size, 2);
  assert.ok(names.every((n) => !/[[\]:*?/\\]/.test(n) && n.length <= 31));
});

test('pivot: workers down, sites across with regular and Shabbat/holiday columns, totals row and column', async () => {
  const ws = (await roundTrip(pivotReportWorkbook(shifts, period))).getWorksheet(HE.summary)!;
  assert.equal(ws.views[0].rightToLeft, true);
  // Row 2: site names over two columns each, then the total; row 3: regular / Shabbat-holiday.
  assert.deepEqual([value(ws.getCell('B2')), value(ws.getCell('D2')), value(ws.getCell('F2'))], ['Site A', 'Site B', HE.total]);
  assert.deepEqual([value(ws.getCell('B3')), value(ws.getCell('C3'))], [HE.regular, HE.premium]);
  // Dana: Site A 7 + 5 regular and 3 premium; Site B 2 regular.
  assert.deepEqual([value(ws.getCell('A4')), value(ws.getCell('B4')), value(ws.getCell('C4')), value(ws.getCell('D4')), value(ws.getCell('E4'))], ['Dana', 12, 3, 2, 0]);
  assert.deepEqual([value(ws.getCell('F4')), value(ws.getCell('G4'))], [14, 3]);
  assert.deepEqual([value(ws.getCell('A5')), value(ws.getCell('B5')), value(ws.getCell('F5'))], ['Moshe', 7, 7]);
  assert.deepEqual([value(ws.getCell('A6')), value(ws.getCell('B6')), value(ws.getCell('C6')), value(ws.getCell('F6')), value(ws.getCell('G6'))], [HE.total, 19, 3, 21, 3]);
});

test('tableWorkbook: title, styled header, numbers as numbers, text (even digit-led IDs) as text', async () => {
  const { tableWorkbook } = await import('./report-xlsx');
  const ws = (await roundTrip(tableWorkbook('Hours by Employee', 'Hours by Employee 2026-12-01..2026-12-31', ['Worker', 'Hours', 'Phone'], [['משה כהן', '8.5', '0501234567'], ['Анна', '12', '+97250']]))).getWorksheet('Hours by Employee')!;
  assert.equal(value(ws.getCell('A1')), 'Hours by Employee 2026-12-01..2026-12-31');
  assert.deepEqual([value(ws.getCell('A2')), value(ws.getCell('B2'))], ['Worker', 'Hours']);
  assert.deepEqual([value(ws.getCell('A3')), value(ws.getCell('B3')), value(ws.getCell('C3'))], ['משה כהן', 8.5, '0501234567']);
  assert.deepEqual([value(ws.getCell('B4')), value(ws.getCell('C4'))], [12, '+97250']);
});
