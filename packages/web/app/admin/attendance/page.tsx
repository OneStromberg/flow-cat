import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireManagerOrAdmin } from '../../../lib/session';
import { getRequestGateway, COMPANY_TZ } from '../../../lib/sheets';
import { daysInclusive, rangePresets, resolveRange } from '../../../lib/date-range';
import { listAttendance, listWorkers, listInstances, listAssignments, listManualEntries, shiftAttendance, todayISO } from '@scourage/worklog-core';
import { AttendanceClient } from './attendance-client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_DAYS = 400;

export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const admin = await requireManagerOrAdmin();
  if (!admin) redirect('/');

  const params = await searchParams;
  const today = todayISO(COMPANY_TZ);
  // Last 31 days unless the admin picks dates; a very long range is cut to its last MAX_DAYS days.
  const { from, to, shortened } = resolveRange(params.from, params.to, today, { defaultDays: 31, maxDays: MAX_DAYS });
  const presets = rangePresets(today);
  const days = daysInclusive(from, to);

  const gw = getRequestGateway();
  const [attendance, workers, instances, assignments, manual] = await Promise.all([
    listAttendance(gw, { from, to }),
    listWorkers(gw),
    listInstances(gw, { from, to }),
    listAssignments(gw),
    listManualEntries(gw, { from, to }),
  ]);

  // One row per assigned shift (with what was recorded), plus records and hand-typed hours outside the schedule.
  const phoneToName = new Map(workers.map((w) => [w.phone, w.name]));
  const ids = new Set(instances.map((i) => i.id));
  const rows = shiftAttendance({
    instances, assignments: assignments.filter((a) => ids.has(a.instanceId)), attendance, manual, now: Date.now(), tz: COMPANY_TZ,
  }).map((r) => ({ ...r, workerName: phoneToName.get(r.phone) || r.phone }));

  return (
    <main className="mx-auto max-w-6xl p-5">
      <div className="mb-4">
        <h1 className="text-xl font-semibold">Attendance</h1>
        <p className="text-sm text-gray-500">
          {from} → {to} · {days} {days === 1 ? 'day' : 'days'}
        </p>
      </div>

      <form method="GET" className="mb-3 flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm text-gray-600">
          From
          <input type="date" name="from" defaultValue={from} className="rounded border border-gray-300 px-2 py-1 text-sm" />
        </label>
        <label className="flex items-center gap-2 text-sm text-gray-600">
          To
          <input type="date" name="to" defaultValue={to} className="rounded border border-gray-300 px-2 py-1 text-sm" />
        </label>
        <button type="submit" className="rounded bg-gray-800 px-3 py-1 text-sm text-white">
          Apply
        </button>
      </form>

      <nav className="mb-4 flex flex-wrap gap-2 text-sm" aria-label="Quick ranges">
        {presets.map((p) => {
          const active = p.from === from && p.to === to;
          return (
            <Link
              key={p.label}
              href={`/admin/attendance?from=${p.from}&to=${p.to}`}
              aria-current={active ? 'true' : undefined}
              className={active
                ? 'rounded-full bg-gray-900 px-3 py-1 text-white'
                : 'rounded-full border border-gray-300 px-3 py-1 text-gray-700 hover:bg-gray-50'}
            >
              {p.label}
            </Link>
          );
        })}
      </nav>

      {shortened && (
        <p className="mb-4 rounded bg-amber-50 px-3 py-2 text-sm text-amber-800">
          At most {MAX_DAYS} days can be shown at once, so the range was shortened to start on {from}.
        </p>
      )}

      <AttendanceClient rows={rows} />
    </main>
  );
}
