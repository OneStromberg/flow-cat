import Link from 'next/link';
import { CALL_REASON_LABEL, type Call, type CallReason } from '@scourage/worklog-core';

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

/** One call card; shared by /admin/calls and the worker page. */
export function CallItem({ c, workerName }: { c: Call; workerName?: string }) {
  const details = Object.entries(c.reasonDetails).filter(([, v]) => v !== null && v !== '' && !(Array.isArray(v) && !v.length));
  return (
    <li className="rounded-xl border p-4">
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
}
