import Link from 'next/link';
import { redirect } from 'next/navigation';
import { requireManagerOrAdmin } from '../../../lib/session';
import { getRequestGateway } from '../../../lib/sheets';
import { listCalls, listWorkers, CALL_REASONS, CALL_REASON_LABEL, type CallReason } from '@scourage/worklog-core';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const BADGE: Record<CallReason, string> = {
  running_late: 'bg-orange-100 text-orange-800',
  cant_reach_location: 'bg-red-100 text-red-800',
  day_off_request: 'bg-blue-100 text-blue-800',
  new_caller: 'bg-green-100 text-green-800',
  other: 'bg-gray-100 text-gray-800',
  spam: 'bg-gray-50 text-gray-400',
};

const DETAIL_LABEL: Record<string, string> = {
  eta: 'ETA', destination: 'Heading to', blocking_issue: 'Blocked by', requested_dates: 'Dates',
  day_off_reason: 'Reason', referral_source: 'Referred by', role_or_inquiry: 'Role / inquiry',
  availability: 'Availability', message: 'Message',
};

function when(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString('ru-RU', { timeZone: process.env.COMPANY_TIMEZONE ?? 'Asia/Jerusalem', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

export default async function CallsPage({ searchParams }: { searchParams: Promise<{ reason?: string }> }) {
  const admin = await requireManagerOrAdmin();
  if (!admin) redirect('/');
  const { reason } = await searchParams;

  const gw = getRequestGateway();
  const [calls, workers] = await Promise.all([listCalls(gw), listWorkers(gw)]);
  const nameByPhone = new Map(workers.map((w) => [w.phone, w.name]));
  const shown = reason ? calls.filter((c) => c.reason === reason) : calls.filter((c) => !c.isSpam);

  return (
    <main className="mx-auto max-w-2xl p-5">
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
      <ul className="space-y-3">
        {shown.map((c) => {
          const workerName = c.workerPhone ? nameByPhone.get(c.workerPhone) : '';
          const details = Object.entries(c.reasonDetails).filter(([, v]) => v !== null && v !== '' && !(Array.isArray(v) && !v.length));
          return (
            <li key={c.id} className="rounded-xl border p-4">
              <div className="flex items-center justify-between gap-2 mb-1">
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${BADGE[c.reason]}`}>{CALL_REASON_LABEL[c.reason]}</span>
                <span className="text-xs text-gray-500">{when(c.startedAt || c.createdAt)}</span>
              </div>
              <div className="font-medium">
                {workerName ? <Link href={`/admin/workers/${encodeURIComponent(c.workerPhone)}`} className="underline">{workerName}</Link> : c.callerName || 'Unknown caller'}
                {c.currentLocation && <span className="text-gray-600 font-normal"> — {c.currentLocation}</span>}
              </div>
              {c.summary && <p className="text-sm mt-1">{c.summary}</p>}
              {details.length > 0 && (
                <dl className="text-sm mt-2 grid grid-cols-[auto_1fr] gap-x-3">
                  {details.map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-gray-500">{DETAIL_LABEL[k] ?? k}</dt>
                      <dd>{Array.isArray(v) ? v.join(', ') : String(v)}</dd>
                    </div>
                  ))}
                </dl>
              )}
              <div className="flex flex-wrap gap-3 mt-2 text-sm">
                {c.callerId && <a href={`tel:${c.callerId}`} className="underline">📞 {c.callerId}</a>}
                {c.callbackNumber && c.callbackNumber.replace(/\D/g, '').slice(-9) !== c.callerId.replace(/\D/g, '').slice(-9) && (
                  <a href={`tel:${c.callbackNumber}`} className="underline">↩️ {c.callbackNumber}</a>
                )}
                {c.reason === 'day_off_request' && <Link href="/admin/leave" className="underline">🏖 Leave</Link>}
                {c.recordingUrl && <a href={c.recordingUrl} target="_blank" rel="noreferrer" className="underline">🎧 Recording</a>}
              </div>
              {c.transcript && (
                <details className="mt-2 text-sm">
                  <summary className="cursor-pointer text-gray-500">Transcript</summary>
                  <pre className="whitespace-pre-wrap mt-2 text-xs">{c.transcript}</pre>
                </details>
              )}
            </li>
          );
        })}
      </ul>
    </main>
  );
}
