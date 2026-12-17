import { redirect } from 'next/navigation';
import Link from 'next/link';
import { requireAdmin } from '../../../lib/session';
import { getGateway } from '../../../lib/sheets';
import { listRestWindows, DEFAULT_WEEKLY } from '@scourage/worklog-core';
import { RestWindowsClient } from './rest-windows-client';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function RestWindowsPage() {
  const admin = await requireAdmin();
  if (!admin) redirect('/');

  const windows = await listRestWindows(getGateway());
  const weekly = windows.find((w) => w.kind === 'weekly') ?? null;
  const holidays = windows
    .filter((w) => w.kind === 'holiday')
    .sort((a, b) => a.start.localeCompare(b.start));

  return (
    <main className="mx-auto max-w-2xl p-5">
      <Link href="/admin/reports" className="text-sm text-gray-500 underline hover:text-gray-900">‹ Back to reports</Link>
      <h1 className="mt-3 text-xl font-semibold">Shabbat &amp; holidays</h1>
      <p className="mt-1 text-sm text-gray-600">
        Hours worked inside these windows are reported apart from regular hours (and can carry a higher pay multiplier).
        Times are company wall-clock time.
      </p>
      <RestWindowsClient weekly={weekly} defaultWeekly={DEFAULT_WEEKLY} holidays={holidays} />
    </main>
  );
}
