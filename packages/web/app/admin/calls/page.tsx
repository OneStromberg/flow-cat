import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireManagerOrAdmin } from '../../../lib/session';
import { getRequestGateway } from '../../../lib/sheets';
import { listCalls, listWorkers, CALL_REASONS, CALL_REASON_LABEL } from '@scourage/worklog-core';
import { CallItem } from './call-item';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export default async function CallsPage({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const admin = await requireManagerOrAdmin();
  if (!admin) redirect('/');
  const { reason } = await searchParams;

  const gw = getRequestGateway();
  const [calls, workers] = await Promise.all([listCalls(gw), listWorkers(gw)]);
  const nameByPhone = new Map(workers.map((w) => [w.phone, w.name]));
  const shown = reason ? calls.filter((c) => c.reason === reason) : calls.filter((c) => !c.isSpam);

  return (
    <main className="p-5">
      <h1 className="text-xl font-semibold mb-4">Calls</h1>
      <nav className="flex flex-wrap gap-2 mb-5 text-sm">
        <Link href="/admin/calls" className={`rounded-full px-3 py-1 border ${!reason ? 'bg-black text-white' : ''}`}>All</Link>
        {CALL_REASONS.map((r) => (
          <Link key={r} href={`/admin/calls?reason=${r}`} className={`rounded-full px-3 py-1 border ${reason === r ? 'bg-black text-white' : ''}`}>
            {CALL_REASON_LABEL[r]}
          </Link>
        ))}
      </nav>
      {shown.length === 0 && <p className="text-gray-500">No calls yet.</p>}
      <ul className="grid items-start gap-3 lg:grid-cols-2">
        {shown.map((c) => (
          <CallItem key={c.id} c={c} workerName={c.workerPhone ? nameByPhone.get(c.workerPhone) : ''} />
        ))}
      </ul>
    </main>
  );
}
