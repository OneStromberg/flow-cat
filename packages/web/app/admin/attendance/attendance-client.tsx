'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { ShiftRow } from '@scourage/worklog-core';

type Row = ShiftRow & { workerName: string };

const SOURCE: Record<ShiftRow['source'], { label: string; cls: string }> = {
  app: { label: '📱 App', cls: 'bg-green-50 text-green-800' },
  manager: { label: '🛠 Manager', cls: 'bg-blue-50 text-blue-800' },
  manual: { label: '✍️ Manual', cls: 'bg-amber-50 text-amber-800' },
  extra: { label: '✍️ Off-schedule', cls: 'bg-amber-50 text-amber-800' },
  missing: { label: '❌ No record', cls: 'bg-red-50 text-red-800' },
};

// mirror the TZ hardcoded for display formatting — admin always types Jerusalem wall-clock
const COMPANY_TZ = 'Asia/Jerusalem';

// Duplicated (not imported) from @scourage/worklog-core's time/dates.ts:
// value-importing ANY runtime export from the package barrel (index.ts) transitively pulls in
// @google-cloud/firestore -> grpc-js, which needs Node's `tls`/`net` and breaks this 'use client'
// component's browser bundle (`next build` fails: "Module not found: Can't resolve 'tls'/'net'").
// Every other 'use client' component in this app only ever `import type` from this package for
// the same reason — keep this copy byte-identical to the source of truth in worklog-core.
function wallClockISO(d: Date, tz: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const g = (k: string) => parts.find((p) => p.type === k)?.value ?? '';
  const hour = g('hour') === '24' ? '00' : g('hour');
  return `${g('year')}-${g('month')}-${g('day')}T${hour}:${g('minute')}:${g('second')}`;
}

// ponytail: ignores the once-a-year DST transition hour; not worth a tz lib for shift logic.
function localWallClockToUTC(date: string, hhmm: string, tz: string): string {
  const asUTC = Date.parse(`${date}T${hhmm}:00Z`);
  if (Number.isNaN(asUTC)) return '';
  const probe = new Date(asUTC);
  const offset = Date.parse(wallClockISO(probe, tz) + 'Z') - Date.parse(wallClockISO(probe, 'UTC') + 'Z');
  return new Date(asUTC - offset).toISOString();
}

function toLocalInput(iso: string): string {
  if (!iso) return '';
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: COMPANY_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(t));
  const g = (k: string) => parts.find((p) => p.type === k)?.value ?? '';
  return `${g('year')}-${g('month')}-${g('day')}T${g('hour')}:${g('minute')}`;
}

function localToUtcIso(local: string): string {
  const [date, hm] = local.split('T');
  if (!date || !hm) return '';
  return localWallClockToUTC(date, hm, COMPANY_TZ);
}

export function AttendanceClient({ rows }: { rows: Row[] }) {
  const router = useRouter();
  const [saving, setSaving] = useState<string | null>(null);
  const [editedHours, setEditedHours] = useState<Record<string, string>>({});
  const [editedIn, setEditedIn] = useState<Record<string, string>>({});
  const [editedOut, setEditedOut] = useState<Record<string, string>>({});

  async function recordPerSchedule(row: Row) {
    setSaving(row.key);
    try {
      const res = await fetch('/api/admin/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'record', instanceId: row.instanceId, phone: row.phone }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        alert('Error: ' + (data.error || 'Failed to save'));
        return;
      }
      router.refresh();
    } catch (err) {
      console.error('record failed:', err);
      alert('Network error');
    } finally {
      setSaving(null);
    }
  }

  async function saveRow(attendanceId: string) {
    const wasEditedIn = attendanceId in editedIn;
    const wasEditedOut = attendanceId in editedOut;
    const wasEditedHours = attendanceId in editedHours;
    if (!wasEditedIn && !wasEditedOut && !wasEditedHours) return;

    const payload: Record<string, string> = { attendanceId };

    if (wasEditedIn) {
      const checkInAt = localToUtcIso(editedIn[attendanceId]);
      if (!checkInAt) {
        alert('Invalid check-in time');
        return;
      }
      payload.checkInAt = checkInAt;
    }
    if (wasEditedOut) {
      const checkOutAt = localToUtcIso(editedOut[attendanceId]);
      if (!checkOutAt) {
        alert('Invalid check-out time');
        return;
      }
      payload.checkOutAt = checkOutAt;
    }
    if (wasEditedHours) {
      const hours = editedHours[attendanceId];
      if (!hours) {
        alert('Invalid hours');
        return;
      }
      payload.hours = hours;
    }

    setSaving(attendanceId);
    try {
      const res = await fetch('/api/admin/attendance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const data = await res.json();
        alert('Error: ' + (data.error || 'Failed to save'));
        return;
      }

      setEditedHours((prev) => {
        const next = { ...prev };
        delete next[attendanceId];
        return next;
      });
      setEditedIn((prev) => {
        const next = { ...prev };
        delete next[attendanceId];
        return next;
      });
      setEditedOut((prev) => {
        const next = { ...prev };
        delete next[attendanceId];
        return next;
      });
      router.refresh();
    } catch (err) {
      console.error('save failed:', err);
      alert('Network error');
    } finally {
      setSaving(null);
    }
  }

  const missing = rows.filter((r) => r.source === 'missing').length;

  return (
    <div className="overflow-x-auto">
      <p className="mb-2 text-xs text-gray-500">
        One row per assigned shift. {missing > 0 && <span className="font-medium text-red-700">❌ No record: {missing}. </span>}⚠ = outside allowed zone (in / out)
      </p>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b text-left text-gray-500">
            <th className="py-2">Date</th>
            <th>Worker</th>
            <th>Location</th>
            <th>Shift</th>
            <th>Recorded</th>
            <th>Check-in Time</th>
            <th>Check-out Time</th>
            <th>Hours</th>
            <th>In-Geofence</th>
            <th>Photos</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const src = SOURCE[row.source];
            const lead = (
              <>
                <td className="py-2">{row.date}</td>
                <td>{row.workerName}</td>
                <td>{row.location || '—'}</td>
                <td className="whitespace-nowrap">{row.instanceId ? `${row.start}–${row.end}` : '—'}</td>
                <td><span className={`whitespace-nowrap rounded px-1.5 py-0.5 text-xs ${src.cls}`}>{src.label}</span></td>
              </>
            );
            if (!row.attendance) {
              return (
                <tr key={row.key} className={`border-b ${row.source === 'missing' ? 'bg-red-50/40' : ''}`}>
                  {lead}
                  {row.manual ? (
                    <>
                      <td>{row.manual.date} {row.manual.start || '—'}</td>
                      <td>{row.manual.end || '—'}</td>
                      <td>{row.manual.hours || '—'}</td>
                      <td>—</td>
                      <td>—</td>
                    </>
                  ) : (
                    <td colSpan={5}>
                      {row.ended ? (
                        <button
                          onClick={() => recordPerSchedule(row)}
                          disabled={saving === row.key}
                          className="rounded bg-gray-900 px-2 py-1 text-xs text-white disabled:opacity-50"
                        >
                          {saving === row.key ? 'Saving…' : `Record per schedule (${row.start}–${row.end})`}
                        </button>
                      ) : (
                        <span className="text-gray-500">⏳ In progress, not checked in</span>
                      )}
                    </td>
                  )}
                </tr>
              );
            }
            const att = row.attendance;
            const id = att.id;
            const isEditing = id in editedHours || id in editedIn || id in editedOut;
            const displayHours = id in editedHours ? editedHours[id] : att.hours;
            const isLoading = saving === id;

            return (
              <tr key={row.key} className="border-b">
                {lead}
                <td>
                  <input
                    type="datetime-local"
                    value={id in editedIn ? editedIn[id] : toLocalInput(att.checkInAt)}
                    onChange={(e) => setEditedIn((prev) => ({ ...prev, [id]: e.target.value }))}
                    className="rounded border border-gray-300 px-2 py-1 text-sm"
                    disabled={isLoading}
                  />
                </td>
                <td>
                  <input
                    type="datetime-local"
                    value={id in editedOut ? editedOut[id] : toLocalInput(att.checkOutAt)}
                    onChange={(e) => setEditedOut((prev) => ({ ...prev, [id]: e.target.value }))}
                    className="rounded border border-gray-300 px-2 py-1 text-sm"
                    disabled={isLoading}
                  />
                </td>
                <td>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      step="0.01"
                      value={displayHours}
                      onChange={(e) => setEditedHours((prev) => ({ ...prev, [id]: e.target.value }))}
                      className="w-16 rounded border border-gray-300 px-2 py-1 text-sm"
                      disabled={isLoading}
                    />
                    {isEditing && (
                      <button
                        onClick={() => saveRow(id)}
                        disabled={isLoading}
                        className="rounded bg-blue-600 px-2 py-1 text-xs text-white disabled:opacity-50"
                      >
                        {isLoading ? 'Saving…' : 'Save'}
                      </button>
                    )}
                  </div>
                </td>
                <td>
                  {row.source === 'app' ? (
                    <span className="flex gap-1">
                      <span title={att.checkInInGeofence ? 'Check-in inside the allowed zone' : 'Check-in outside the allowed zone'}>{att.checkInInGeofence ? '✓' : '⚠'}</span>
                      <span title={att.checkOutInGeofence ? 'Check-out inside the allowed zone' : 'Check-out outside the allowed zone'}>{att.checkOutInGeofence ? '✓' : '⚠'}</span>
                    </span>
                  ) : '—'}
                </td>
                <td className="flex gap-2 text-blue-600">
                  {att.checkInPhoto && (
                    <a href={`/api/admin/photo?name=${encodeURIComponent(att.checkInPhoto)}`} target="_blank" rel="noopener noreferrer" className="underline">
                      In
                    </a>
                  )}
                  {att.checkOutPhoto && (
                    <a href={`/api/admin/photo?name=${encodeURIComponent(att.checkOutPhoto)}`} target="_blank" rel="noopener noreferrer" className="underline">
                      Out
                    </a>
                  )}
                  {!att.checkInPhoto && !att.checkOutPhoto && '—'}
                </td>
              </tr>
            );
          })}
          {rows.length === 0 && (
            <tr>
              <td colSpan={10} className="py-4 text-center text-gray-500">
                No shifts in this period.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
