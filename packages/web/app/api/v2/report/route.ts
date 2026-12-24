import { getRequestGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { fail, isDate, managerRoute, str } from '../../../../lib/v2/api';
import { countOptions } from '../../../../lib/v2/count-options';
import { loadReport } from '../../../../lib/v2/report';
import { reportWorkbook } from '../../../../lib/v2/report-xlsx';
import { xlsxFile } from '../../../../lib/v2/xlsx-file';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Admins only, like the current reports. `file=1` gives the spreadsheet. */
export const GET = managerRoute(async (b) => {
  const from = str(b.from), to = str(b.to), phone = str(b.phone), site = str(b.site);
  if (!isDate(from) || !isDate(to) || from > to) return fail('Choose two dates');
  if ((Date.parse(to) - Date.parse(from)) / 86_400_000 >= 400) return fail('A report covers up to 400 days');
  if (!phone === !site) return fail('Choose a guard or a site');
  const data = await loadReport(getRequestGateway(), { phone, site, from, to, count: countOptions(b) }, COMPANY_TZ);
  return b.file ? xlsxFile(reportWorkbook(data), `hours ${data.title} ${from}..${to}.xlsx`) : data;
}, { admin: true });
