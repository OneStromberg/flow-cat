import ExcelJS from 'exceljs';
import type { ReportData, ReportMode, TimeCell } from './report';

const FILL = { special: 'FFEFE7FF', rounded: 'FFCBD6FF', off: 'FFFFF0CF', head: 'FFE6EBFF' };
const fill = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** The report as a spreadsheet, with the same colours as on screen and a legend. */
export function reportWorkbook(d: ReportData, ask: { from: string; to: string; mode: ReportMode; round: number; by: 'guard' | 'site' }): ExcelJS.Workbook {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'FlowCat';
  const ws = wb.addWorksheet((d.title || 'Report').replace(/[[\]:*?/\\]/g, ' ').slice(0, 31).trim() || 'Report', { views: [{ state: 'frozen', ySplit: 3 }] });
  const cols: Array<[string, number]> = [['Date', 12], ['Day', 6], [ask.by === 'guard' ? 'Site' : 'Guard', 26]];
  if (ask.mode !== 'actual') cols.push(['Planned', 14]);
  if (ask.mode !== 'planned') cols.push(['Arrived', 10], ['Left', 10]);
  cols.push(['Hours', 9], ['Note', 26]);
  cols.forEach(([, width], i) => { ws.getColumn(i + 1).width = width; });
  ws.addRow([d.title]).font = { bold: true, size: 14 };
  ws.addRow([`${ask.from} – ${ask.to}${ask.round && ask.mode !== 'planned' ? `, rounded to the plan up to ${ask.round} min` : ''}`]);
  const head = ws.addRow(cols.map(([name]) => name));
  head.eachCell((c) => { c.font = { bold: true }; c.fill = fill(FILL.head); });

  for (const r of d.rows) {
    const time = (t: TimeCell) => t.text;
    const values: ExcelJS.CellValue[] = [utc(r.date), new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' }).format(utc(r.date)), ask.by === 'guard' ? r.site : r.name];
    if (ask.mode !== 'actual') values.push(r.planned);
    if (ask.mode !== 'planned') values.push(time(r.in), time(r.out));
    values.push(r.hours, [r.holiday, r.note].filter(Boolean).join('. '));
    const row = ws.addRow(values);
    row.getCell(1).numFmt = 'dd.mm.yyyy';
    if (r.special) for (let i = 1; i <= cols.length; i++) row.getCell(i).fill = fill(FILL.special);
    if (ask.mode !== 'planned') {
      const at = cols.findIndex(([name]) => name === 'Arrived') + 1;
      ([r.in, r.out] as const).forEach((t, k) => {
        if (!t.look) return;
        const c = row.getCell(at + k);
        c.fill = fill(t.look === 'rounded' ? FILL.rounded : FILL.off);
        if (t.was) c.note = `Recorded ${t.was}`;
      });
    }
    row.getCell(cols.length - 1).numFmt = '0.00';
  }
  const total = ws.addRow(['Total', ...cols.slice(1, -2).map(() => ''), d.total]);
  total.font = { bold: true };
  total.getCell(cols.length - 1).numFmt = '0.00';
  ws.addRow([]);
  const legend: Array<[string, string]> = [[FILL.special, 'Friday, Saturday, holiday']];
  if (ask.round && ask.mode !== 'planned') legend.push([FILL.rounded, 'Rounded to the plan'], [FILL.off, `More than ${ask.round} min off, kept as recorded`]);
  for (const [color, text] of legend) { const row = ws.addRow(['', text]); row.getCell(1).fill = fill(color); }
  ws.addRow(['Payroll is not changed by this report.']).font = { italic: true };
  return wb;
}
