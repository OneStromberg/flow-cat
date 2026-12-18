import ExcelJS from 'exceljs';
import { requireAdmin } from '../../../../lib/session';
import { getGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { siteReportWorkbook, workerReportWorkbook, pivotReportWorkbook, tableWorkbook } from '../../../../lib/report-xlsx';
import {
  listAttendance,
  listWorkers,
  listInstances,
  listTemplates,
  listPlaces,
  listAdjustments,
  listAssignments,
  computePay,
  resolveAssignmentRate,
  attendanceExceptions,
  writeReportTab,
  filterAttendanceForReport,
  reportSummary,
  buildReportShifts,
  createShiftCalculator,
  reportPeriodError,
  reportPhoneKey,
  type ReportShift,
  type WorkedItem,
  type ReportSheet,
} from '@scourage/worklog-core';

const r2 = (n: number) => Math.round(n * 100) / 100;

export const runtime = 'nodejs';

const VALID_TYPES = [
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
    for (const r of s.rows) ws.addRow(r);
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
      const places = await listPlaces(gw);
      const rateByLocation = new Map(places.map((p) => [p.name, p.baseRate]));
      return workbookResponse([reportSummary(filteredAtt, instById, rateByLocation, { from, to })], from, to);
    }

    let header: string[];
    let rows: string[][];

    // The hours tables and the payroll count hours exactly like the spreadsheets: each visit through the one
    // calculation (the place's rounding, its Shabbat/holiday hours and coefficient).
    const needsHours = type === 'hours_employee' || type === 'hours_location' || type === 'payroll';
    const places = needsHours ? await listPlaces(gw) : [];
    const calcShift = createShiftCalculator({ instancesById: instById, places, workers, range: { from, to }, tz: COMPANY_TZ });
    const sum = (list: ReportShift[], pick: (s: ReportShift) => number) => r2(list.reduce((t, s) => t + pick(s), 0));

    if (type === 'hours_employee') {
      header = ['Worker', 'Hours', 'Shabbat/holiday hours'];
      const byWorker = new Map<string, ReportShift[]>();
      for (const a of filteredAtt) {
        const s = calcShift(a);
        if (s) byWorker.set(s.workerPhone, [...(byWorker.get(s.workerPhone) ?? []), s]);
      }
      rows = [...byWorker.entries()]
        .sort((x, y) => x[0].localeCompare(y[0]))
        .map(([, list]) => [list[0].workerName, String(sum(list, (s) => s.hours)), String(sum(list, (s) => s.premiumHours))]);
    } else if (type === 'hours_location') {
      header = ['Location', 'Hours', 'Shabbat/holiday hours'];
      const bySite = new Map<string, ReportShift[]>();
      for (const a of filteredAtt) {
        const s = calcShift(a);
        if (s) bySite.set(s.site, [...(bySite.get(s.site) ?? []), s]);
      }
      rows = [...bySite.entries()].map(([site, list]) => [site, String(sum(list, (s) => s.hours)), String(sum(list, (s) => s.premiumHours))]);
    } else if (type === 'exceptions') {
      header = ['Worker', 'Date', 'Location', 'Issue'];
      rows = attendanceExceptions(filteredAtt, instById, { from, to }).map(
        ({ employeePhone, date, location, kind }) => [
          nameByPhone.get(employeePhone) ?? employeePhone,
          date,
          location,
          kind === 'late' ? 'Late' : 'Out of zone',
        ]
      );
    } else {
      // payroll
      header = ['Worker', 'Structure', 'Hours', 'Shabbat/holiday hours', 'Gross', 'Bonuses', 'Penalties', 'Net'];
      const [templates, assignments] = await Promise.all([
        listTemplates(gw),
        listAssignments(gw),
      ]);

      const instanceMap = new Map(
        instances.map((inst) => [
          inst.id,
          { templateId: inst.templateId, location: inst.location },
        ])
      );

      const assignmentRateByKey = new Map(
        assignments.map((a) => [`${a.instanceId}|${a.employeePhone}`, a.rate])
      );

      const activeWorkers = workers.filter((w) => w.active && (!employeePhone || w.phone === employeePhone));
      rows = await Promise.all(
        activeWorkers.map(async (w) => {
          const adjustments = await listAdjustments(gw, { employeePhone: w.phone, from, to });

          const workerAtt = filteredAtt.filter(
            (a) =>
              a.employeePhone === w.phone &&
              (a.status === 'closed' || a.status === 'corrected')
          );

          const worked: ReportShift[] = [];
          const items: WorkedItem[] = [];
          for (const a of workerAtt) {
            const shift = calcShift(a);
            if (!shift) continue;
            worked.push(shift);
            const inst = instanceMap.get(a.instanceId);
            const tmpl = inst ? templates.find((t) => t.id === inst.templateId) : undefined;
            const place = inst ? places.find((p) => p.name === inst.location) : undefined;
            const assignmentRate = assignmentRateByKey.get(`${a.instanceId}|${w.phone}`) ?? '';
            const rate = resolveAssignmentRate(
              assignmentRate,
              w.payRate ?? '',
              tmpl?.rate ?? '',
              place?.baseRate ?? ''
            );
            // Pay counts the hours at their coefficient: a Shabbat hour at 150% is 1.5 paid hours.
            items.push({ date: a.date, hours: shift.paidHours, rate });
          }

          const breakdown = computePay(
            'hourly',
            Number(w.payRate) || 0,
            items,
            adjustments
          );

          return [
            w.name,
            'hourly',
            String(sum(worked, (s) => s.hours)),
            String(sum(worked, (s) => s.premiumHours)),
            String(breakdown.gross),
            String(breakdown.bonuses),
            String(breakdown.penalties),
            String(breakdown.net),
          ];
        })
      );
    }

    // The simple table reports can be downloaded as a real spreadsheet (no CSV encoding problems).
    if (b.format === 'xlsx') {
      const title = `${type.replace(/_/g, ' ')} ${from}..${to}`;
      return fileResponse(tableWorkbook(type.replace(/_/g, ' '), title, header, rows), `report ${type} ${from}..${to}.xlsx`);
    }

    const tab = `Report ${type} ${from}..${to}`.slice(0, 90);
    await writeReportTab(gw, tab, header, rows);

    return Response.json({ ok: true, tab, header, rows });
  } catch (err) {
    console.error('reports route error:', err);
    return Response.json({ error: 'failed to generate report' }, { status: 503 });
  }
}
