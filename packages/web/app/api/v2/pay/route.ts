import { todayISO } from '@scourage/worklog-core';
import { getGateway, getRequestGateway, COMPANY_TZ } from '../../../../lib/sheets';
import { tableWorkbook } from '../../../../lib/report-xlsx';
import { fail, managerRoute, str, strings } from '../../../../lib/v2/api';
import { approvePay, isMonth, loadPay, payTable, settlePremium } from '../../../../lib/v2/pay';
import { xlsxFile } from '../../../../lib/v2/xlsx-file';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Managers approve hours; what they are worth is for admins only. */
export const GET = managerRoute(async (b, me) => {
  const month = str(b.month) || todayISO(COMPANY_TZ).slice(0, 7), admin = me.role === 'admin';
  if (!isMonth(month)) return fail('Choose a month');
  if (b.file) {
    if (!admin) return fail('Only an admin can do this', 403);
    const t = await payTable(getRequestGateway(), month, COMPANY_TZ);
    if (!t.until) return fail('There are no finished days in this month yet');
    return xlsxFile(tableWorkbook('Payroll', `Payroll ${t.from}..${t.until}`, t.header, t.rows), `payroll ${t.from}..${t.until}.xlsx`);
  }
  const d = await loadPay(getRequestGateway(), month, COMPANY_TZ);
  return admin ? d : { ...d, premium: [], people: d.people.map((p) => ({ ...p, pay: 0, extras: 0 })) };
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
