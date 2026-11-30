'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

/** "Approve hours up to <date>": locks the worker's hours (typed-in and check-in) on or before that day. */
export function ApproveHours({ phone, approvedUntil, today }: { phone: string; approvedUntil: string; today: string }) {
  const router = useRouter();
  const [date, setDate] = useState(today);
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle');
  const fmt = (iso: string) => iso.split('-').reverse().join('.');

  async function approve() {
    setState('busy');
    try {
      const res = await fetch(`/api/admin/workers/${phone}/approve-hours`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ date }),
      });
      setState(res.ok ? 'done' : 'failed');
      if (res.ok) router.refresh();
    } catch {
      setState('failed');
    }
  }

  return (
    <section className="mt-6 rounded-lg border border-gray-200 bg-white p-4">
      <h2 className="text-sm font-semibold text-gray-900">Hours approval</h2>
      <p className="mt-1 text-sm text-gray-600">
        {approvedUntil ? <>Approved up to <b>{fmt(approvedUntil)}</b> — the worker can no longer change hours on or before that day.</> : 'No hours approved yet.'}
      </p>
      <div className="mt-3 flex items-center gap-2">
        <input type="date" value={date} max={today} onChange={(e) => { setDate(e.target.value); setState('idle'); }}
          className="rounded-lg border border-gray-300 px-3 py-2 text-base" />
        <button type="button" onClick={approve} disabled={!date || state === 'busy'}
          className="rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
          {state === 'busy' ? 'Saving…' : 'Approve hours up to this date'}
        </button>
      </div>
      {state === 'done' && <p className="mt-2 text-sm text-green-700">Approved ✓</p>}
      {state === 'failed' && <p className="mt-2 text-sm text-red-600">Could not save. Try again.</p>}
      {approvedUntil && date < approvedUntil && <p className="mt-2 text-sm text-amber-700">This moves the approval back and unlocks hours after {fmt(date)}.</p>}
    </section>
  );
}
