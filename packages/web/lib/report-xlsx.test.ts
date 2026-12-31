import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import type { ReportLine, ReportShift } from '@scourage/worklog-core';
import { siteReportWorkbook, workerReportWorkbook, pivotReportWorkbook, HE } from './report-xlsx';

const shift = (date: string, site: string, phone: string, name: string, start: string, end: string, hours: number, premium = 0): ReportShift => ({
  date, site, workerPhone: phone, workerName: name, start, end, hours, regularHours: Math.round((hours - premium) * 100) / 100, premiumHours: premium,
  shabbatHours: premium, holidayHours: 0, paidHours: hours + premium / 2, hoursExact: hours, premiumHoursExact: premium, shabbatHoursExact: premium, holidayHoursExact: 0, paidHoursExact: hours + premium / 2, storedHours: hours,
});

const period = { from: '2026-12-01', to: '2026-12-07' };
const shifts: ReportShift[] = [
  shift('2026-12-02', 'Site A', '1', 'Dana', '15:00', '22:00', 7),
  shift('2026-12-02', 'Site A', '2', 'Moshe', '15:00', '22:00', 7),
  shift('2026-12-02', 'Site B', '1', 'Dana', '06:00', '08:00', 2),
  shift('2026-12-05', 'Site A', '1', 'Dana', '22:00', '06:00', 8, 3),
];

/** The same visits as the By site and By worker reports get them, by check-ins. */
const asLines = (list: ReportShift[]): ReportLine[] => list.map((s) => ({
  date: s.date, site: s.site, workerPhone: s.workerPhone, workerName: s.workerName, kind: 'visit', planned: null, actual: { start: s.start, end: s.end, hours: s.hoursExact }, startWas: '', endWas: '',
}));
const lines = asLines(shifts);
const ACTUAL = { basis: 'actual', rounded: false } as const;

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

/** Hours are durations (a fraction of a day shown as [h]:mm): the cell as "H:MM", whatever the reader makes of it. */
const hm = (c: ExcelJS.Cell) => {
  const v = frac(c);
  if (typeof v !== 'number') return v;
  const mins = Math.round(v * 1440);
  return `${Math.floor(mins / 60)}:${String(mins % 60).padStart(2, '0')}`;
};

test('site report: a sheet per site, right-to-left, Hebrew headers, no Replacement column', async () => {
  const wb = await roundTrip(siteReportWorkbook(lines, period, ACTUAL));
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Site A', 'Site B']);
  const ws = wb.getWorksheet('Site A')!;
  assert.equal(ws.views[0].rightToLeft, true);
  assert.equal(value(ws.getCell('A1')), `Site A · ${HE.byActual}`);
  assert.deepEqual([1, 2, 3, 4, 5].map((c) => value(ws.getCell(2, c))), [HE.date, HE.worker, HE.start, HE.end, HE.total]);
  assert.equal(ws.getCell(2, 6).value, null, 'five columns only');
});

test('site report: every day has a block as tall as the busiest day, with the date merged over it', async () => {
  const ws = (await roundTrip(siteReportWorkbook(lines, period, ACTUAL))).getWorksheet('Site A')!;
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
  assert.equal(hm(ws.getCell('E5')), '7:00');
  assert.equal(ws.getCell('E5').numFmt, '[h]:mm');
  assert.equal(value(ws.getCell('B3')), null, 'a day without shifts keeps empty rows');
});

test('site report: Total is a formula that handles a shift through midnight; totals sit under the Total column', async () => {
  const ws = (await roundTrip(siteReportWorkbook(lines, period, ACTUAL))).getWorksheet('Site A')!;
  const f = ws.getCell('E5').value as { formula: string };
  assert.match(f.formula, /^IF\(D5<C5,1-\(C5-D5\),D5-C5\)$/);
  // Dec 5 is the 5th day → rows 11-12; the 22:00-06:00 shift is first.
  assert.deepEqual([frac(ws.getCell('C11')), frac(ws.getCell('D11')), hm(ws.getCell('E11'))], [Math.round((22 / 24) * 1e6) / 1e6, 0.25, '8:00']);
  // Totals block: day rows end at 16, row 17 is blank, then per worker, then the grand total.
  assert.deepEqual([value(ws.getCell('B18')), hm(ws.getCell('E18'))], ['Dana', '15:00']);
  assert.deepEqual([value(ws.getCell('B19')), hm(ws.getCell('E19'))], ['Moshe', '7:00']);
  assert.deepEqual([value(ws.getCell('B20')), hm(ws.getCell('E20'))], [HE.total, '22:00']);
});

test('site report: a site chosen but without shifts still gets its (empty) sheet; no data at all gives a notice sheet', async () => {
  const wb = await roundTrip(siteReportWorkbook(lines, period, ACTUAL, ['Site C']));
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Site A', 'Site B', 'Site C']);
  const none = await roundTrip(siteReportWorkbook([], period, ACTUAL));
  assert.deepEqual(none.worksheets.map((w) => w.name), [HE.noData]);
});

test('worker report: a sheet per worker named after them, the site in the second column, totals per site', async () => {
  const wb = await roundTrip(workerReportWorkbook(lines, period, ACTUAL));
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Dana', 'Moshe']);
  const ws = wb.getWorksheet('Dana')!;
  assert.deepEqual([1, 2, 3, 4, 5].map((c) => value(ws.getCell(2, c))), [HE.date, HE.site, HE.start, HE.end, HE.total]);
  // Dana has 2 shifts on Dec 2 (two sites) → block height 2.
  assert.deepEqual([value(ws.getCell('B5')), value(ws.getCell('B6'))], ['Site A', 'Site B']);
  assert.deepEqual([value(ws.getCell('B18')), hm(ws.getCell('E18'))], ['Site A', '15:00']);
  assert.deepEqual([value(ws.getCell('B19')), hm(ws.getCell('E19'))], ['Site B', '2:00']);
  assert.deepEqual([value(ws.getCell('B20')), hm(ws.getCell('E20'))], [HE.total, '17:00']);
});

test('worker report: odd sheet names are cleaned and kept unique', async () => {
  const odd: ReportShift[] = [
    shift('2026-12-02', 'Site A', '1', 'A/B [x]', '08:00', '10:00', 2),
    shift('2026-12-02', 'Site A', '2', 'A B  x', '08:00', '10:00', 2),
  ];
  const names = (await roundTrip(workerReportWorkbook(asLines(odd), period, ACTUAL))).worksheets.map((w) => w.name);
  assert.equal(new Set(names).size, 2);
  assert.ok(names.every((n) => !/[[\]:*?/\\]/.test(n) && n.length <= 31));
});

test('pivot: workers down, sites across with regular, Shabbat and holiday columns, totals row and column', async () => {
  const holiday = { ...shift('2026-12-03', 'Site B', '1', 'Dana', '06:00', '10:00', 4), regularHours: 1, premiumHours: 3, holidayHours: 3, premiumHoursExact: 3, holidayHoursExact: 3 };
  const ws = (await roundTrip(pivotReportWorkbook([...shifts, holiday], period))).getWorksheet(HE.summary)!;
  assert.equal(ws.views[0].rightToLeft, true);
  // Row 2: site names over three columns each, then the total; row 3: regular, Shabbat, holiday.
  assert.deepEqual([value(ws.getCell('B2')), value(ws.getCell('E2')), value(ws.getCell('H2'))], ['Site A', 'Site B', HE.total]);
  assert.deepEqual(['B3', 'C3', 'D3', 'H3', 'I3', 'J3'].map((c) => value(ws.getCell(c))), [HE.regular, HE.shabbatShort, HE.holidayShort, HE.regular, HE.shabbatShort, HE.holidayShort]);
  const row = (r: number) => ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J'].map((c) => hm(ws.getCell(`${c}${r}`)));
  assert.deepEqual([value(ws.getCell('A4')), ...row(4)], ['Dana', '12:00', '3:00', '0:00', '3:00', '0:00', '3:00', '15:00', '3:00', '3:00']);
  assert.deepEqual([value(ws.getCell('A5')), ...row(5)], ['Moshe', '7:00', '0:00', '0:00', '0:00', '0:00', '0:00', '7:00', '0:00', '0:00']);
  assert.deepEqual([value(ws.getCell('A6')), ...row(6)], [HE.total, '19:00', '3:00', '0:00', '3:00', '0:00', '3:00', '22:00', '3:00', '3:00']);
});

test('tableWorkbook: title, styled header, numbers as numbers, text (even digit-led IDs) as text', async () => {
  const { tableWorkbook } = await import('./report-xlsx');
  const ws = (await roundTrip(tableWorkbook('Hours by Employee', 'Hours by Employee 2026-12-01..2026-12-31', ['Worker', 'Hours', 'Phone'], [['משה כהן', '8.5', '0501234567'], ['Анна', '12', '+97250']]))).getWorksheet('Hours by Employee')!;
  assert.equal(value(ws.getCell('A1')), 'Hours by Employee 2026-12-01..2026-12-31');
  assert.deepEqual([value(ws.getCell('A2')), value(ws.getCell('B2'))], ['Worker', 'Hours']);
  assert.deepEqual([value(ws.getCell('A3')), value(ws.getCell('B3')), value(ws.getCell('C3'))], ['משה כהן', 8.5, '0501234567']);
  assert.deepEqual([value(ws.getCell('B4')), value(ws.getCell('C4'))], [12, '+97250']);
});

test('hours that are not whole: minutes are exact in the day rows, the totals and the pivot', async () => {
  // 3 × 7h07m = 21h21m. Adding up hours cut to two decimals (7.12) would give 21:22.
  const list = ['2026-12-01', '2026-12-02', '2026-12-03'].map((d) => ({ ...shift(d, 'Site A', '1', 'Dana', '09:00', '16:07', 7.12), hoursExact: 427 / 60 }));
  const ws = (await roundTrip(siteReportWorkbook(asLines(list), period, ACTUAL))).getWorksheet('Site A')!;
  assert.equal(hm(ws.getCell('E3')), '7:07');
  // 7 day rows (3..9), a blank one, Dana, the grand total.
  assert.deepEqual([hm(ws.getCell('E11')), hm(ws.getCell('E12'))], ['21:21', '21:21']);
  const pivot = (await roundTrip(pivotReportWorkbook(list, period))).getWorksheet(HE.summary)!;
  assert.deepEqual([hm(pivot.getCell('B4')), hm(pivot.getCell('E4')), hm(pivot.getCell('B5'))], ['21:21', '21:21', '21:21']);
});

test('a visit with hours but no times (typed by hand on a correction) shows its hours as a duration too', async () => {
  const ws = (await roundTrip(siteReportWorkbook(asLines([shift('2026-12-01', 'Site A', '1', 'Dana', '', '', 6.5)]), period, ACTUAL))).getWorksheet('Site A')!;
  assert.equal(hm(ws.getCell('E3')), '6:30');
  assert.equal(hm(ws.getCell('E12')), '6:30');
});

test('tableWorkbook: H:MM becomes a duration Excel can add up; a negative one stays text, because Excel shows it as ####', async () => {
  const { tableWorkbook } = await import('./report-xlsx');
  const ws = (await roundTrip(tableWorkbook('T', 'T', ['Worker', 'Hours', 'Difference'], [['Dana', '48:08', '-0:08'], ['Moshe', '0:00', '1:05']]))).getWorksheet('T')!;
  assert.equal(hm(ws.getCell('B3')), '48:08');
  assert.equal(ws.getCell('B3').numFmt, '[h]:mm');
  assert.equal(value(ws.getCell('C3')), '-0:08');
  assert.equal(ws.getCell('C3').alignment.horizontal, 'right');
  assert.deepEqual([hm(ws.getCell('B4')), hm(ws.getCell('C4'))], ['0:00', '1:05']);
  const big = (await roundTrip(tableWorkbook('T', 'T', ['Location', 'Hours'], [['Site A', '1440:05']]))).getWorksheet('T')!;
  assert.equal(big.getCell('B3').numFmt, '[h]:mm', 'a site guarded round the clock passes 1000 hours a month');
  assert.equal(hm(big.getCell('B3')), '1440:05');
});

test('tableWorkbook: a difference with a plus is a duration too', async () => {
  const { tableWorkbook } = await import('./report-xlsx');
  const ws = (await roundTrip(tableWorkbook('T', 'T', ['Worker', 'Difference'], [['Dana', '+0:30']]))).worksheets[0];
  assert.equal(ws.getCell('B3').numFmt, '"+"[h]:mm');
  assert.equal(hm(ws.getCell('B3')), '0:30');
});

// ── By plan, or plan and check-ins side by side ──────────────────────────────

const t = (start: string, end: string, hours: number | null) => ({ start, end, hours });
const line = (date: string, worker: string, extra: Partial<ReportLine> = {}): ReportLine => ({
  date, site: 'Site A', workerPhone: worker, workerName: worker, kind: 'visit', planned: t('15:00', '23:00', 8), actual: null, startWas: '', endWas: '', ...extra,
});
/** Dana as in Roman's example, rounded; Moshe left early; Dana missed a shift, is on one now, and came to one without a plan. */
const week: ReportLine[] = [
  line('2026-12-01', 'Dana', { actual: t('15:00', '23:30', 8.5), startWas: '15:03', endWas: '23:27' }),
  line('2026-12-01', 'Moshe', { actual: t('15:00', '21:30', 6.5) }),
  line('2026-12-02', 'Dana', { kind: 'no-record', planned: t('15:00', '23:00', null) }),
  line('2026-12-03', 'Dana', { actual: t('15:30', '', null), startWas: '15:20', open: 'no-checkout' }),
  line('2026-12-04', 'Dana', { planned: null, actual: t('08:00', '10:00', 2) }),
  line('2026-12-05', 'Moshe', { kind: 'typed', planned: t('22:00', '06:00', null) }),
];
const row = (ws: ExcelJS.Worksheet, r: number, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => {
  const c = ws.getCell(r, from + i);
  return c.numFmt === 'hh:mm' || c.numFmt === '[h]:mm' ? hm(c) : value(c);
});
const argb = (c: ExcelJS.Cell) => (c.fill as { fgColor?: { argb?: string } } | undefined)?.fgColor?.argb;
const rowOf = (ws: ExcelJS.Worksheet, text: string, col = 2) => { for (let r = 1; r <= ws.rowCount; r++) if (value(ws.getCell(r, col)) === text) return r; throw new Error(`no row ${text}`); };

test('both: plan, check-ins and the difference in one row, with totals per worker and for the site', async () => {
  const ws = (await roundTrip(siteReportWorkbook(week, period, { basis: 'both', rounded: true }))).getWorksheet('Site A')!;
  assert.equal(value(ws.getCell('A1')), `Site A · ${HE.byBoth} · ${HE.rounded}`);
  assert.equal(value(ws.getCell('B2')), HE.roundedLegend);
  assert.deepEqual(row(ws, 3, 1, 10), [HE.date, HE.worker, HE.plannedStart, HE.plannedEnd, HE.plannedHours, HE.actualStart, HE.actualEnd, HE.actualHours, HE.difference, HE.beforeRounding]);
  // Two rows a day from row 4.
  assert.deepEqual(row(ws, 4, 2, 10), ['Dana', '15:00', '23:00', '8:00', '15:00', '23:30', '8:30', '+0:30', `${HE.checkIn} 15:03, ${HE.checkOut} 23:27`]);
  assert.deepEqual(row(ws, 5, 2, 10), ['Moshe', '15:00', '23:00', '8:00', '15:00', '21:30', '6:30', '-1:30', null]);
  assert.deepEqual([6, 7].map((c) => argb(ws.getCell(4, c))), [argb(ws.getCell('A2')), argb(ws.getCell('A2'))], 'rounded times have the colour of the legend');
  assert.equal(argb(ws.getCell(5, 6)), undefined);
  assert.deepEqual(row(ws, 8, 2, 9), ['Dana', '15:00', '23:00', '8:00', '15:30', HE.noCheckout, null, null], 'no check-out: no hours, nothing to compare');
  assert.deepEqual(row(ws, 10, 2, 9), ['Dana', null, null, null, '8:00', '10:00', '2:00', null], 'no planned shift');
  const dana = rowOf(ws, HE.total) - 2;
  assert.deepEqual(row(ws, dana, 2, 9), ['Dana', null, null, '16:00', null, null, '10:30', '+0:30'], 'the difference is over the shifts that have both');
  assert.deepEqual(row(ws, dana + 1, 2, 9), ['Moshe', null, null, '8:00', null, null, '6:30', '-1:30']);
  assert.deepEqual(row(ws, dana + 2, 2, 9), [HE.total, null, null, '24:00', null, null, '17:00', '-1:00']);
  assert.match(String(value(ws.getCell(dana + 3, 2))), /^No record: 1 /);
  assert.match(String(value(ws.getCell(dana + 4, 2))), / 2 /, 'two visits are not in the difference');
});

test('a missed shift: "No record" for the name in the site report, for the hours in the worker report', async () => {
  const plan = { basis: 'planned', rounded: false } as const;
  const site = (await roundTrip(siteReportWorkbook(week, period, plan))).getWorksheet('Site A')!;
  assert.equal(value(site.getCell('A1')), `Site A · ${HE.byPlan}`);
  assert.deepEqual(row(site, 2, 1, 6), [HE.date, HE.worker, HE.start, HE.end, HE.total, null], 'one side keeps the five columns');
  assert.deepEqual(row(site, 5, 2, 5), ['No record', '15:00', '23:00', null]);
  assert.ok(site.getCell('B5').font?.color?.argb);
  assert.deepEqual(row(site, 11, 2, 5), ['Moshe', '22:00', '6:00', HE.typed]);

  const wb = await roundTrip(workerReportWorkbook(week, period, plan));
  assert.deepEqual(row(wb.getWorksheet('Dana')!, 4, 2, 5), ['Site A', '15:00', '23:00', 'No record']);
  const both = (await roundTrip(workerReportWorkbook(week, period, { basis: 'both', rounded: false }))).getWorksheet('Dana')!;
  assert.deepEqual(row(both, 4, 2, 9), ['Site A', '15:00', '23:00', null, null, null, 'No record', null]);
  const onlyMissed = await roundTrip(workerReportWorkbook([week[2]], period, plan));
  assert.deepEqual(onlyMissed.worksheets.map((w) => w.name), ['Dana'], 'a worker who only missed shifts gets a sheet too');
});

test('hours the clock does not show are written as they are, not as end minus start', async () => {
  const odd = [
    line('2026-12-01', 'Dana', { planned: null, actual: t('22:00', '06:00', 7) }), // the night the clocks go forward
    line('2026-12-02', 'Dana', { planned: null, actual: t('08:00', '10:00', 26) }), // a check-out a day late
    line('2026-12-03', 'Dana', { planned: null, actual: t('08:00', '10:00', 2) }),
  ];
  const ws = siteReportWorkbook(odd, period, ACTUAL).getWorksheet('Site A')!;
  assert.deepEqual([3, 4, 5].map((r) => typeof ws.getCell(r, 5).value), ['number', 'number', 'object']);
  assert.deepEqual([3, 4, 5].map((r) => hm(ws.getCell(r, 5))), ['7:00', '26:00', '2:00']);
});

test('every Friday and Saturday has a coloured date, in both reports and with or without shifts', async () => {
  const fortnight = { from: '2026-12-01', to: '2026-12-14' }; // the 4th and the 11th are Fridays
  for (const wb of [siteReportWorkbook(lines, fortnight, ACTUAL), workerReportWorkbook(week, fortnight, { basis: 'both', rounded: true })]) {
    const ws = (await roundTrip(wb)).worksheets[0];
    const colours = new Map<string, Set<string | undefined>>();
    ws.eachRow((r) => {
      const date = value(r.getCell(1));
      if (!(date instanceof Date)) return;
      const day = date.toISOString().slice(8, 10);
      colours.set(day, (colours.get(day) ?? new Set()).add(argb(r.getCell(1))));
      assert.notEqual(argb(r.getCell(2)), 'FFBDD6EE', 'only the date is coloured');
    });
    assert.equal(colours.size, 14);
    for (const [day, fills] of colours) {
      const want = ['04', '11'].includes(day) ? 'FFBDD6EE' : ['05', '12'].includes(day) ? 'FF9CC2E5' : undefined;
      assert.deepEqual([...fills], [want], `${ws.name}, December ${day}`);
    }
  }
});

/** 23:00–07:00 counted as a night shift: by plan 8 hours, 1 of them overtime; by check-ins 8:30 and 1:30. Then a short night and a day shift. */
const nights: ReportLine[] = [
  { ...lines[0], date: '2026-12-01', planned: { start: '23:00', end: '07:00', hours: 8, overtime: 1 }, actual: { start: '23:00', end: '07:30', hours: 8.5, overtime: 1.5 } },
  { ...lines[0], date: '2026-12-02', planned: { start: '23:00', end: '07:00', hours: 8, overtime: 1 }, actual: { start: '23:00', end: '05:00', hours: 6, overtime: 0 } },
  { ...lines[0], date: '2026-12-03', planned: { start: '07:00', end: '15:00', hours: 8 }, actual: { start: '07:00', end: '15:00', hours: 8 } },
];

test('night shifts: overtime has its own column next to the hours, with totals and an explanation', async () => {
  const side = (basis: 'actual' | 'planned') => nights.map((l) => ({ ...l, planned: basis === 'planned' ? l.planned : null, actual: basis === 'actual' ? l.actual : null }));
  for (const [basis, want, total] of [['actual', ['1:30', '0:00', null], '1:30'], ['planned', ['1:00', '1:00', null], '2:00']] as const) {
    const ws = (await roundTrip(siteReportWorkbook(side(basis), period, { basis, rounded: false }))).worksheets[0];
    assert.deepEqual([1, 2, 3, 4, 5, 6].map((c) => value(ws.getCell(2, c))), [HE.date, HE.worker, HE.start, HE.end, HE.total, HE.overtime]);
    assert.deepEqual([3, 4, 5].map((r) => hm(ws.getCell(r, 6))), want, 'a day shift has none');
    assert.deepEqual([11, 12].map((r) => hm(ws.getCell(r, 6))), [total, total], 'per worker and for the place');
    assert.equal(value(ws.getCell(13, 2)), HE.nightNote);
  }
  const ws = (await roundTrip(workerReportWorkbook(nights, period, { basis: 'both', rounded: true }))).worksheets[0];
  assert.deepEqual(Array.from({ length: 12 }, (_, i) => value(ws.getCell(3, i + 1))), [
    HE.date, HE.site, HE.plannedStart, HE.plannedEnd, HE.plannedHours, HE.plannedOvertime, HE.actualStart, HE.actualEnd, HE.actualHours, HE.actualOvertime, HE.difference, HE.beforeRounding,
  ]);
  assert.deepEqual([5, 6, 9, 10, 11].map((c) => hm(ws.getCell(4, c))), ['8:00', '1:00', '8:30', '1:30', '+0:30']);
});

test('a sheet without counted night shifts has no overtime column, even next to one that has it', async () => {
  const wb = await roundTrip(siteReportWorkbook([...nights.map((l) => ({ ...l, planned: null })), ...asLines([shift('2026-12-02', 'Site B', '1', 'Dana', '06:00', '08:00', 2)])], period, ACTUAL));
  assert.equal(value(wb.getWorksheet('Site A')!.getCell(2, 6)), HE.overtime);
  assert.equal(wb.getWorksheet('Site B')!.getCell(2, 6).value, null);
});

/** Friday 14:00–22:00: 6 hours of Shabbat by plan, 5:30 by check-ins. A night into a special day: 1 hour of overtime, 8 holiday hours. */
const special: ReportLine[] = [
  { ...lines[0], date: '2026-12-04', planned: { start: '14:00', end: '22:00', hours: 8, shabbat: 6 }, actual: { start: '14:00', end: '21:30', hours: 7.5, shabbat: 5.5 } },
  { ...lines[0], date: '2026-12-06', planned: { start: '23:00', end: '07:00', hours: 8, overtime: 1, holiday: 8 }, actual: { start: '23:00', end: '07:00', hours: 8, overtime: 1, holiday: 8 } },
];

test('Shabbat and holiday hours have a column each next to the hours, with totals and a note, only on a sheet that has them', async () => {
  const actual = (list: ReportLine[]) => list.map((l) => ({ ...l, planned: null }));
  const header = (ws: ExcelJS.Worksheet, row = 2) => (ws.getRow(row).values as unknown[]).slice(1);
  const ws = (await roundTrip(siteReportWorkbook(actual([special[0], nights[2]]), period, ACTUAL))).worksheets[0];
  assert.deepEqual(header(ws), [HE.date, HE.worker, HE.start, HE.end, HE.total, HE.shabbat], 'no holiday hours, no column for them');
  assert.deepEqual([5, 6].map((r) => hm(ws.getCell(r, 6))), [null, '5:30'], 'a regular day stays empty');
  assert.deepEqual([11, 12].map((r) => hm(ws.getCell(r, 6))), ['5:30', '5:30'], 'per worker and for the place');
  assert.equal(value(ws.getCell(13, 2)), HE.premiumNote);

  const both = (await roundTrip(workerReportWorkbook(special, period, { basis: 'both', rounded: false }))).worksheets[0];
  assert.deepEqual(header(both), [
    HE.date, HE.site, HE.plannedStart, HE.plannedEnd, HE.plannedHours, HE.plannedOvertime, HE.plannedShabbat, HE.plannedHoliday,
    HE.actualStart, HE.actualEnd, HE.actualHours, HE.actualOvertime, HE.actualShabbat, HE.actualHoliday, HE.difference,
  ]);
  assert.deepEqual([5, 6, 7, 8, 11, 12, 13, 14, 15].map((c) => hm(both.getCell(12, c))), ['16:00', '1:00', '6:00', '8:00', '15:30', '1:00', '5:30', '8:00', '-0:30'], 'the grand total');
  const plain = (await roundTrip(siteReportWorkbook(lines, period, ACTUAL))).worksheets[0];
  assert.equal(header(plain).length, 5);
});

/** Works out the formulas used in the sheets the way Excel does, to compare them with the values saved next to them. */
function recalculate(ws: ExcelJS.Worksheet, formula: string): unknown {
  const cell = (ref: string) => value(ws.getCell(ref));
  const range = (a: string, b: string) => {
    const [, col, first] = /^([A-Z]+)(\d+)$/.exec(a)!;
    return Array.from({ length: Number(/\d+$/.exec(b)![0]) - Number(first) + 1 }, (_, i) => cell(`${col}${Number(first) + i}`));
  };
  const num = (v: unknown) => (typeof v === 'number' ? v : 0);
  const fits = (v: unknown, want: unknown) => (want === '>=0' ? typeof v === 'number' && v >= 0 : v === want);
  const fn = {
    IF: (c: boolean, a: unknown, b: unknown) => (c ? a : b), MAX: Math.max, TIME: (h: number) => h / 24, ROUND: (v: number) => Math.round(v), INT: Math.floor, ABS: Math.abs, MOD: (a: number, b: number) => a % b, RIGHT: (v: string, n: number) => v.slice(-n),
    SUM: (r: unknown[]) => r.reduce((a: number, v) => a + num(v), 0),
    SUMIF: (r: unknown[], want: unknown, sum: unknown[]) => sum.reduce((a: number, v, i) => a + (fits(r[i], want) ? num(v) : 0), 0),
    SUMIFS: (sum: unknown[], ...w: unknown[]) => sum.reduce((a: number, v, i) => a + (w.every((r, k) => k % 2 || fits((r as unknown[])[i], w[k + 1])) ? num(v) : 0), 0),
  };
  const js = formula.replace(/\$/g, '').replace(/&/g, '+""+').replace(/([A-Z]+\d+):([A-Z]+\d+)|\b([A-Z]+\d+)\b/g, (_, a, b, one) => (one ? `cell("${one}")` : `range("${a}","${b}")`));
  return new Function('cell', 'range', ...Object.keys(fn), `return ${js}`)(cell, range, ...Object.values(fn));
}

test('every formula gives the value saved next to it', () => {
  let formulas = 0;
  for (const basis of ['actual', 'planned', 'both'] as const) {
    for (const rounded of [false, true]) {
      for (const wb of [siteReportWorkbook([...week, ...lines, ...nights, ...special], period, { basis, rounded }), workerReportWorkbook([...week, ...lines, ...nights, ...special], period, { basis, rounded })]) {
        for (const ws of wb.worksheets) ws.eachRow((r) => r.eachCell((c) => {
          const v = c.value as { formula?: string; result?: unknown } | null;
          if (!v || typeof v !== 'object' || !v.formula) return;
          const got = recalculate(ws, v.formula);
          const saved = v.result ?? 0; // ExcelJS leaves out a zero result when a cell is read back
          const same = typeof got === 'number' && typeof saved === 'number' ? Math.abs(got - saved) < 1e-9 : got === saved;
          assert.ok(same, `${ws.name} ${c.address} ${basis}: ${v.formula} = ${got}, saved ${saved}`);
          formulas++;
        }));
      }
    }
  }
  assert.ok(formulas > 100, `${formulas} formulas`);
});
