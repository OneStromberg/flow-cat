import ExcelJS from 'exceljs';
import { requireAdmin } from '../../../../lib/session';
import { getGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { siteReportWorkbook, workerReportWorkbook, pivotReportWorkbook, tableWorkbook, addTableRow, type TableMarks } from '../../../../lib/report-xlsx';
import {
  listAttendance,
  listWorkers,
  listInstances,
  listTemplates,
  listPlaces,
  listAdjustments,
  listAssignments,
  listManualEntries,
  attendanceExceptions,
  writeReportTab,
  filterAttendanceForReport,
  summarySheet,
  buildReportShifts,
  hoursByWorkerTable,
  hoursBySiteTable,
  payrollTable,
  shiftReportTable,
  reportPeriodError,
  reportPhoneKey,
  type HoursBasis,
  type HoursContext,
  type ReportSheet,
} from '@scourage/worklog-core';

export const runtime = 'nodejs';

const VALID_TYPES = [
  'hours_shift',
  'hours_employee',
  'hours_location',
  'payroll',
  'exceptions',
  'report_by_object',
  'report_by_person',
  'report_pivot',
  'report_summary',
] as const;
type ReportType = (typeof VALID_TYPES)[number];

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

async function fileResponse(wb: ExcelJS.Workbook, filename: string): Promise<Response> {
  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf, {
    status: 200,
    headers: { 'Content-Type': XLSX_TYPE, 'Content-Disposition': `attachment; filename="${filename}"` },
  });
}

async function workbookResponse(sheets: ReportSheet[], from: string, to: string): Promise<Response> {
  const wb = new ExcelJS.Workbook();
  const used = new Set<string>();
  for (const s of sheets) {
    // Excel sheet names: <=31 chars, no []:*?/\ — sanitize + de-dupe.
    let name = (s.name || 'Sheet').replace(/[[\]:*?/\\]/g, ' ').slice(0, 31).trim() || 'Sheet';
    let n = name, i = 2;
    while (used.has(n)) { const suffix = ` (${i++})`; n = name.slice(0, 31 - suffix.length) + suffix; }
    used.add(n);
    const ws = wb.addWorksheet(n);
    ws.addRow([s.title]);                 // title cell
    ws.addRow(s.header);
    for (const r of s.rows) addTableRow(ws, r);
  }
  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf, {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="report ${from}..${to}.xlsx"`,
    },
  });
}

export async function POST(req: Request) {
  const admin = await requireAdmin();
  if (!admin) return Response.json({ error: 'unauthorized' }, { status: 401 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'bad json' }, { status: 400 });
  }

  const b = (body ?? {}) as Record<string, unknown>;
  const type = b.type as string;
  const from = typeof b.from === 'string' ? b.from : '';
  const to = typeof b.to === 'string' ? b.to : '';
  const location = typeof b.location === 'string' ? b.location : '';
  const employeePhone = typeof b.employeePhone === 'string' ? b.employeePhone : '';
  const locations = Array.isArray(b.locations)
    ? b.locations.filter((x): x is string => typeof x === 'string')
    : (typeof b.location === 'string' && b.location ? [b.location] : []);
  const employeePhones = Array.isArray(b.employeePhones)
    ? b.employeePhones.filter((x): x is string => typeof x === 'string')
    : (typeof b.employeePhone === 'string' && b.employeePhone ? [b.employeePhone] : []);

  if (!(VALID_TYPES as readonly string[]).includes(type)) {
    return Response.json({ error: 'invalid type' }, { status: 400 });
  }
  if (!from || !to) {
    return Response.json({ error: 'from and to are required' }, { status: 400 });
  }
  // The day-by-day spreadsheets list every day of the period, so a period they cannot cover is refused, not cut short.
  if (type === 'report_by_object' || type === 'report_by_person' || type === 'report_pivot') {
    const periodError = reportPeriodError(from, to);
    if (periodError) return Response.json({ error: periodError }, { status: 400 });
  }

  try {
    const gw = getGateway();
    const [att, workers, instances] = await Promise.all([
      listAttendance(gw, { from, to }),
      listWorkers(gw),
      listInstances(gw, { from, to }),
    ]);

    const nameByPhone = new Map(workers.map((w) => [w.phone, w.name]));
    const instLocById = new Map(instances.map((i) => [i.id, i.location]));
    const instById = new Map(instances.map((i) => [i.id, i]));

    const filteredAtt = filterAttendanceForReport(att, instLocById, { location: locations, employeePhone: employeePhones });

    if (type === 'report_by_object' || type === 'report_by_person' || type === 'report_pivot') {
      // The three spreadsheets in the company layout: same effective hours (rounding, Shabbat/holiday split) in each.
      const places = await listPlaces(gw);
      const shifts = buildReportShifts({
        attendance: filteredAtt, instancesById: instById, places, workers, range: { from, to }, tz: COMPANY_TZ,
      });
      const period = { from, to };
      if (type === 'report_by_object') {
        return fileResponse(siteReportWorkbook(shifts, period, locations), `report by-site ${from}..${to}.xlsx`);
      }
      if (type === 'report_by_person') {
        // The same key the shifts use, so a chosen worker with no shifts still gets its (empty) sheet, once.
        const chosenKeys = new Set(employeePhones.map(reportPhoneKey));
        const chosen = workers.filter((w) => chosenKeys.has(reportPhoneKey(w.phone))).map((w) => ({ phone: reportPhoneKey(w.phone), name: w.name }));
        return fileResponse(workerReportWorkbook(shifts, period, chosen), `report by-worker ${from}..${to}.xlsx`);
      }
      return fileResponse(pivotReportWorkbook(shifts, period), `report pivot ${from}..${to}.xlsx`);
    }

    if (type === 'report_summary') {
      // The client table: effective hours (the same calculation as payroll), billed at the client's coefficient.
      const places = await listPlaces(gw);
      const sheet = summarySheet({ attendance: filteredAtt, instancesById: instById, places, workers, range: { from, to }, tz: COMPANY_TZ });
      return workbookResponse([sheet], from, to);
    }

    // What the hours reports are based on, and "Round times": the admin's choice for this report only. By plan there is
    // nothing to round. Payroll and the spreadsheets above still count by check-ins and the rounding of the place.
    const isHours = type === 'hours_shift' || type === 'hours_employee' || type === 'hours_location';
    const basis: HoursBasis = isHours && (b.basis === 'planned' || b.basis === 'both') ? b.basis : 'actual';
    const round = isHours && basis !== 'planned' && b.round === true;
    // In the title, the file name and the tab, so that two versions of a report are never mixed up.
    const label = [type.replace(/_/g, ' '), basis !== 'actual' && basis, round && 'rounded'].filter(Boolean).join(' ');

    let header: string[];
    let rows: string[][];
    let marks: TableMarks | undefined;

    // Every table goes through the one calculation (Shabbat/holiday hours and coefficient of the place). See hours-tables.ts.
    const places = await listPlaces(gw);
    const rounding = !isHours ? undefined : round ? 'half-hour' : 'off';
    const hoursContext: HoursContext = {
      attendance: filteredAtt, instancesById: instById, places, workers, range: { from, to }, tz: COMPANY_TZ, compare: b.compare === true, basis, rounding,
    };

    if (type === 'hours_shift') {
      const [assignments, manual] = basis === 'actual' ? [[], []] : await Promise.all([listAssignments(gw), listManualEntries(gw, { from, to })]);
      const report = shiftReportTable({ ...hoursContext, attendance: att, assignments, manual, sites: locations, phones: employeePhones, now: Date.now() });
      ({ header, rows } = report);
      marks = { rounded: report.rounded, noRecord: report.noRecord, total: true };
    } else if (type === 'hours_employee') {
      ({ header, rows } = hoursByWorkerTable(hoursContext));
    } else if (type === 'hours_location') {
      ({ header, rows } = hoursBySiteTable(hoursContext));
    } else if (type === 'exceptions') {
      header = ['Worker', 'Date', 'Location', 'Issue'];
      rows = attendanceExceptions(filteredAtt, instById, places, { from, to }, COMPANY_TZ).map(
        ({ employeePhone, date, location, kind }) => [
          nameByPhone.get(employeePhone) ?? employeePhone,
          date,
          location,
          kind === 'late' ? 'Late' : 'Out of zone',
        ]
      );
    } else {
      // payroll
      const [templates, assignments, adjustments] = await Promise.all([
        listTemplates(gw),
        listAssignments(gw),
        listAdjustments(gw, { from, to }),
      ]);
      ({ header, rows } = payrollTable({ ...hoursContext, templates, assignments, adjustments, onlyPhone: employeePhone }));
    }

    // The simple table reports can be downloaded as a real spreadsheet (no CSV encoding problems).
    if (b.format === 'xlsx') {
      return fileResponse(tableWorkbook(label, `${label} ${from}..${to}`, header, rows, marks), `report ${label.replace(/ /g, '_')} ${from}..${to}.xlsx`);
    }

    const name = `Report ${label.replace(/ /g, '_')} ${from}..${to}`.slice(0, 90);
    // The shift report is only shown and downloaded: writing it to a tab would take one request per row.
    if (type === 'hours_shift') return Response.json({ ok: true, name, header, rows, marks });
    await writeReportTab(gw, name, header, rows);

    return Response.json({ ok: true, name, tab: name, header, rows });
  } catch (err) {
    console.error('reports route error:', err);
    return Response.json({ error: 'failed to generate report' }, { status: 503 });
  }
}
