'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { RestWindow } from '@scourage/worklog-core';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const INPUT = 'mt-1 w-full rounded-lg border border-gray-300 px-3 py-2 text-sm';

function splitWeekly(s: string): { day: string; time: string } {
  const [day, time] = s.split(' ');
  return { day: DAYS.includes(day) ? day : 'Fri', time: time ?? '16:00' };
}

async function send(method: 'POST' | 'DELETE', body: unknown): Promise<{ ok: boolean; errors: Record<string, string>; error?: string }> {
  try {
    const res = await fetch('/api/admin/rest-windows', { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json();
    if (res.ok && data.ok) return { ok: true, errors: {} };
    return { ok: false, errors: (data.errors as Record<string, string> | undefined) ?? {}, error: data.error as string | undefined };
  } catch {
    return { ok: false, errors: {}, error: 'Network error. Please try again.' };
  }
}

export function RestWindowsClient({ weekly, defaultWeekly, holidays }: { weekly: RestWindow | null; defaultWeekly: RestWindow; holidays: RestWindow[] }) {
  const router = useRouter();
  const shown = weekly ?? defaultWeekly;
  const s0 = splitWeekly(shown.start);
  const e0 = splitWeekly(shown.end);
  const [wk, setWk] = useState({ startDay: s0.day, startTime: s0.time, endDay: e0.day, endTime: e0.time, multiplier: String(shown.multiplier), active: shown.active });
  const [wkErr, setWkErr] = useState<Record<string, string>>({});
  const [wkMsg, setWkMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [hol, setHol] = useState({ label: '', start: '', end: '', multiplier: '1.5' });
  const [holErr, setHolErr] = useState<Record<string, string>>({});
  const [holMsg, setHolMsg] = useState<string | null>(null);

  async function saveWeekly() {
    setBusy(true); setWkErr({}); setWkMsg(null);
    const r = await send('POST', {
      kind: 'weekly', label: '', start: `${wk.startDay} ${wk.startTime}`, end: `${wk.endDay} ${wk.endTime}`, multiplier: wk.multiplier, active: wk.active,
    });
    setBusy(false);
    if (r.ok) { setWkMsg('Saved ✓'); router.refresh(); } else { setWkErr(r.errors); setWkMsg(r.error ?? null); }
  }

  async function addHoliday() {
    setBusy(true); setHolErr({}); setHolMsg(null);
    const r = await send('POST', { kind: 'holiday', label: hol.label, start: hol.start.replace('T', ' '), end: hol.end.replace('T', ' '), multiplier: hol.multiplier, active: true });
    setBusy(false);
    if (r.ok) { setHol({ label: '', start: '', end: '', multiplier: hol.multiplier }); router.refresh(); } else { setHolErr(r.errors); setHolMsg(r.error ?? null); }
  }

  async function toggleHoliday(w: RestWindow) {
    setBusy(true);
    await send('POST', { id: w.id, kind: 'holiday', label: w.label, start: w.start, end: w.end, multiplier: String(w.multiplier), active: !w.active });
    setBusy(false);
    router.refresh();
  }

  async function removeHoliday(w: RestWindow) {
    if (!window.confirm(`Remove "${w.label}"?`)) return;
    setBusy(true);
    await send('DELETE', { id: w.id });
    setBusy(false);
    router.refresh();
  }

  return (
    <div className="mt-6 space-y-8">
      <section className="rounded-xl border border-gray-200 p-4">
        <h2 className="text-base font-semibold text-gray-800">Weekly rest (Shabbat)</h2>
        {!weekly && (
          <p className="mt-1 text-sm text-amber-700">
            Not saved yet: the default applies (Fri 16:00 – Sun 04:00, the 36-hour weekly rest of the security sector). Save to confirm or change it.
          </p>
        )}
        <label className="mt-3 flex items-center gap-2 text-sm font-medium text-gray-700">
          <input type="checkbox" checked={wk.active} onChange={(e) => setWk({ ...wk, active: e.target.checked })} />
          Count Shabbat hours separately
        </label>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <div>
            <label className="block text-sm font-medium text-gray-700">Starts on</label>
            <select className={INPUT} value={wk.startDay} onChange={(e) => setWk({ ...wk, startDay: e.target.value })}>
              {DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <input type="time" className={INPUT} value={wk.startTime} onChange={(e) => setWk({ ...wk, startTime: e.target.value })} />
            {wkErr.start && <p className="mt-1 text-sm text-red-600">{wkErr.start}</p>}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Ends on</label>
            <select className={INPUT} value={wk.endDay} onChange={(e) => setWk({ ...wk, endDay: e.target.value })}>
              {DAYS.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
            <input type="time" className={INPUT} value={wk.endTime} onChange={(e) => setWk({ ...wk, endTime: e.target.value })} />
            {wkErr.end && <p className="mt-1 text-sm text-red-600">{wkErr.end}</p>}
          </div>
        </div>
        <div className="mt-3 max-w-[10rem]">
          <label className="block text-sm font-medium text-gray-700">Pay multiplier</label>
          <input type="number" step="0.05" min="1" max="5" className={INPUT} value={wk.multiplier} onChange={(e) => setWk({ ...wk, multiplier: e.target.value })} />
          {wkErr.multiplier && <p className="mt-1 text-sm text-red-600">{wkErr.multiplier}</p>}
        </div>
        <button onClick={saveWeekly} disabled={busy} className="mt-4 rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">Save weekly rest</button>
        {wkMsg && <span className={`ml-3 text-sm ${wkMsg.startsWith('Saved') ? 'text-green-700' : 'text-red-600'}`}>{wkMsg}</span>}
      </section>

      <section className="rounded-xl border border-gray-200 p-4">
        <h2 className="text-base font-semibold text-gray-800">Holidays</h2>
        <p className="mt-1 text-sm text-gray-600">Add each holiday by hand: when it starts (usually the evening before) and when it ends.</p>

        {holidays.length === 0 ? (
          <p className="mt-3 text-sm text-gray-500">No holidays added yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm">
            {holidays.map((w) => (
              <li key={w.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <div className={w.active ? '' : 'opacity-50'}>
                  <div className="font-medium text-gray-900">{w.label} <span className="font-normal text-gray-500">×{w.multiplier}</span></div>
                  <div className="text-gray-600">{w.start} → {w.end}</div>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => toggleHoliday(w)} disabled={busy} className="rounded border border-gray-300 px-2 py-1 text-xs">{w.active ? 'Switch off' : 'Switch on'}</button>
                  <button onClick={() => removeHoliday(w)} disabled={busy} className="rounded border border-red-200 px-2 py-1 text-xs text-red-700">Remove</button>
                </div>
              </li>
            ))}
          </ul>
        )}

        <h3 className="mt-5 text-sm font-semibold text-gray-800">Add a holiday</h3>
        <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-gray-700">Name</label>
            <input type="text" className={INPUT} placeholder="e.g. Rosh Hashanah" value={hol.label} onChange={(e) => setHol({ ...hol, label: e.target.value })} />
            {holErr.label && <p className="mt-1 text-sm text-red-600">{holErr.label}</p>}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Starts</label>
            <input type="datetime-local" className={INPUT} value={hol.start} onChange={(e) => setHol({ ...hol, start: e.target.value })} />
            {holErr.start && <p className="mt-1 text-sm text-red-600">{holErr.start}</p>}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Ends</label>
            <input type="datetime-local" className={INPUT} value={hol.end} onChange={(e) => setHol({ ...hol, end: e.target.value })} />
            {holErr.end && <p className="mt-1 text-sm text-red-600">{holErr.end}</p>}
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700">Pay multiplier</label>
            <input type="number" step="0.05" min="1" max="5" className={INPUT} value={hol.multiplier} onChange={(e) => setHol({ ...hol, multiplier: e.target.value })} />
            {holErr.multiplier && <p className="mt-1 text-sm text-red-600">{holErr.multiplier}</p>}
          </div>
        </div>
        <button onClick={addHoliday} disabled={busy} className="mt-4 rounded-lg bg-gray-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-50">Add holiday</button>
        {holMsg && <span className="ml-3 text-sm text-red-600">{holMsg}</span>}
      </section>
    </div>
  );
}
