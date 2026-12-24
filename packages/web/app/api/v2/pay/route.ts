import { todayISO } from '@scourage/worklog-core';
import { getGateway, getRequestGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { fail, managerRoute, str, strings } from '../../../../lib/v2/api';
import { countOptions } from '../../../../lib/v2/count-options';
import { approvePay, isMonth, loadPay, settlePremium } from '../../../../lib/v2/pay';
import { payWorkbook } from '../../../../lib/v2/report-xlsx';
import { xlsxFile } from '../../../../lib/v2/xlsx-file';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Managers approve hours; what they are worth is for admins only. */
export const GET = managerRoute(async (b, me) => {
  const month = str(b.month) || todayISO(COMPANY_TZ).slice(0, 7), admin = me.role === 'admin';
  if (!isMonth(month)) return fail('Choose a month');
  if (b.file && !admin) return fail('Only an admin can do this', 403);
  const d = await loadPay(getRequestGateway(), month, COMPANY_TZ, countOptions(b));
  if (b.file) return d.until ? xlsxFile(payWorkbook(d), `payroll ${d.from}..${d.until}.xlsx`) : fail('There are no finished days in this month yet');
  return admin ? d : { ...d, premium: [], people: d.people.map((p) => ({ ...p, money: null })) };
});

export const POST = managerRoute(async (b, me) => {
  const month = str(b.month);
  if (!isMonth(month)) return fail('Choose a month');
  if (b.action === 'approve') return approvePay(getGateway(), month, strings(b.phones), COMPANY_TZ);
  if (b.action === 'normalRate') {
    if (me.role !== 'admin') return fail('Only an admin can do this', 403);
    return { shifts: await settlePremium(getGateway(), month, str(b.site), COMPANY_TZ) };
  }
  return fail('Unknown action');
});
