import { redirect } from 'next/navigation';
import { requireAdmin } from '../../../lib/session';
import { getRequestGateway, COMPANY_TZ } from '../../../lib/sheets';
import { resolveRange } from '../../../lib/date-range';
import {
  listWorkers,
  listTemplates,
  listPlaces,
  listInstances,
  listAttendance,
  listAdjustments,
  listAssignments,
  payrollRows,
  todayISO,
} from '@scourage/worklog-core';
import { PayrollClient } from './payroll-client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** The longest period shown at once, as on the Attendance page. */
const MAX_DAYS = 400;

function currentMonthRange(): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth(); // 0-based
  const first = new Date(y, m, 1);
  const last = new Date(y, m + 1, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return { from: fmt(first), to: fmt(last) };
}

export default async function PayrollPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const admin = await requireAdmin();
  if (!admin) redirect('/');

  const params = await searchParams;
  const defaults = currentMonthRange();
  // The current month unless the admin picks dates. A cleared or mistyped date must not reach the calculation:
  // it works out the Shabbat windows for every day of the period.
  const { from, to, shortened } = resolveRange(params.from ?? defaults.from, params.to ?? defaults.to, todayISO(COMPANY_TZ), { maxDays: MAX_DAYS });

  const gw = getRequestGateway();
  const [workers, templates, places, instances, assignments, attendance, adjustments] = await Promise.all([
    listWorkers(gw),
    listTemplates(gw),
    listPlaces(gw),
    listInstances(gw, { from, to }),
    listAssignments(gw),
    listAttendance(gw, { from, to }),
    listAdjustments(gw, { from, to }),
  ]);

  // The same calculation as the Payroll report (rounding, Shabbat/holiday coefficients), so the two always agree.
  const rows = payrollRows({
    attendance, instancesById: new Map(instances.map((i) => [i.id, i])), places, workers, templates, assignments, adjustments,
    range: { from, to }, tz: COMPANY_TZ,
  }).map(({ shifts: _shifts, storedGross: _storedGross, ...row }) => row);
  const activeWorkers = workers.filter((w) => w.active);

  return (
    <main className="p-5">
      <div className="mb-6">
        <h1 className="text-xl font-semibold">Payroll</h1>
      </div>
      {shortened && (
        <p className="mb-4 rounded bg-amber-50 px-3 py-2 text-sm text-amber-800">
          At most {MAX_DAYS} days can be shown at once, so the range was shortened to start on {from}.
        </p>
      )}
      <PayrollClient rows={rows} workers={activeWorkers} from={from} to={to} />
    </main>
  );
}
