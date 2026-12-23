import { getRequestGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { fail, isDate, managerRoute, str } from '../../../../lib/v2/api';
import { loadReport, type ReportMode } from '../../../../lib/v2/report';
import { reportWorkbook } from '../../../../lib/v2/report-xlsx';
import { xlsxFile } from '../../../../lib/v2/xlsx-file';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Admins only, like the current reports. `file=1` gives the spreadsheet. */
export const GET = managerRoute(async (b) => {
  const from = str(b.from), to = str(b.to), phone = str(b.phone), site = str(b.site);
  const mode = (['actual', 'planned', 'both'].includes(str(b.mode)) ? str(b.mode) : 'both') as ReportMode;
  if (!isDate(from) || !isDate(to) || from > to) return fail('Choose two dates');
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 >= 400) return fail('A report covers up to 400 days');
  if (!phone === !site) return fail('Choose a guard or a site');
  const ask = { phone, site, from, to, mode, round: Number(b.round) || 0 };
  const data = await loadReport(getRequestGateway(), ask, COMPANY_TZ);
  return b.file ? xlsxFile(reportWorkbook(data, { ...ask, by: phone ? 'guard' : 'site' }), `hours ${data.title} ${from}..${to}.xlsx`) : data;
}, { admin: true });
