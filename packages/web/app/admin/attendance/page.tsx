import { redirect } from 'next/navigation';
import { requireManagerOrAdmin } from '../../../lib/session';
import { getRequestGateway, COMPANY_TZ } from '../../../lib/sheets';
import { listAttendance, listWorkers, listInstances, listAssignments, listManualEntries, shiftAttendance } from '@scourage/worklog-core';
import { AttendanceClient } from './attendance-client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function formatDate(offset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default async function AttendancePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const admin = await requireManagerOrAdmin();
  if (!admin) redirect('/');

  const params = await searchParams;
  const from = typeof params.from === 'string' ? params.from : formatDate(-14);
  const to = typeof params.to === 'string' ? params.to : formatDate(0);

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
      <div className="mb-6">
        <h1 className="text-xl font-semibold">Attendance</h1>
      </div>

      <AttendanceClient rows={rows} />
    </main>
  );
}
